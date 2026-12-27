# Domain Pitfalls & Risks

**Project:** Math Playground  
**Domain:** Local-first infinite reactive math whiteboard (Svelte 5 + Vite 8 + Tauri 2 + iPadOS WebKit + LAN HTTP sync + plugin ecosystem)  
**Researched:** 2026-12-27  
**Baseline commit:** `9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf` (`v0.1.0-beta.3`)  
**Overall confidence:** HIGH (all repo traps verified directly against source files; platform constraints cross-checked against Tauri 2 / WiX / WebKit docs)

---

## Critical Pitfalls

Mistakes that cause permanent data loss, security breaches, broken builds, or blank canvases in production.

### 1. LAN Sync Duplicate-Board Feedback Loop
**Domain:** LAN Sync (Data Loss / Corruption)  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/sync.ts` (`pullFromDesktopDisk` lines 129–141, `syncNow` lines 144–179)
- `src/lib/board/library.ts` (`importBoards` lines 142–169, `store` lines 172–177)
- `tests/unit/board/sync.test.ts` (only tests pure `planSyncDiff()`; never exercises `syncNow()` or `importBoards()`)

**What goes wrong:** Pulling a remote board creates a brand-new duplicate board with a fresh ID on every sync cycle instead of updating the existing local board in place. On the next 5-second poll, the peer pushes that duplicate back as a "new" local board, causing exponential or continuous board proliferation.

**Why it happens:** `sync.ts` reuses the user-facing `importBoards()` function from `library.ts`. Inside `importBoards()`, line 154 sets `const cards = several ? await listBoards() : [];`, completely disabling deduplication for single-board `.board.json` blobs. Line 175 in `store()` unconditionally executes `const id = newId()`, discarding the source board's ID, and line 161 overwrites `changed: Date.now()` on single-board imports — guaranteeing the duplicate looks "newer" than the remote original.

**Consequences:** Unbounded duplicate boards across desktop and iPad, polluted `Documents/Math Playground/` auto-save folder, wasted RAM/IndexedDB quota, and silent loss of which copy is canonical.

**Warning Signs:**
- Board count increases after editing one board on iPad or PC and waiting 5–10 seconds.
- Same board title appears multiple times with different `[id]` suffixes in `Documents/Math Playground/`.
- `pullFromDesktopDisk()` runs on every `sync-updated` event even when the desktop itself wrote the file.

**Prevention Strategy:**
- Do **not** call `importBoards()` from `sync.ts` or `autosave.ts`. Add a dedicated ID-preserving `upsertSyncedBoard(whole, id)` API in `src/lib/board/library.ts` that preserves `id`, `made`, and `changed`, checks revision/mark guards, and replaces existing records in place.
- Pass the modified board `id` from `sync-updated` (`src-tauri/src/sync_server.rs:256`) and add a single-board `autosave_read_one(dir, id)` IPC command instead of re-reading the entire folder on every event (`sync.ts:131`).
- Add integration tests exercising full `syncNow()` → `PUT`/`GET` → `upsertSyncedBoard()` round-trips against a fake HTTP peer and `MemoryVault`.

---

### 2. Resurrected Deletions Across LAN Sync Peers
**Domain:** LAN Sync (Data Loss / UX)  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/sync.ts` (`planSyncDiff` lines 16–35)
- `src-tauri/src/sync_server.rs` (`DELETE /api/sync/board/:id` lines 263–268)
- `src/lib/board/library.ts` (`deleteBoard` lines 74–95)

**What goes wrong:** Deleting a board on desktop or iPad succeeds locally, only for the board to reappear ~5 seconds later on the next `syncNow()` poll. Additionally, issuing `DELETE /api/sync/board/:id` removes the file on disk without emitting `sync-updated` to the desktop Tauri shell.

**Why it happens:** `planSyncDiff()` has only two states (present locally / present remotely) and zero tombstones. Any board absent on peer A but present on peer B is unconditionally scheduled in `pull` (line 28: `if (!l || r.changed > l.changed + 100) pull.push(r.id)`). Meanwhile, `sync_server.rs:263–268` omits `app.emit("sync-updated", ...)`.

**Consequences:** Users cannot reliably delete boards while sync is enabled; stale/private boards resurrect unexpectedly.

**Warning Signs:**
- Deleted boards reappear in the Library dialog after toggling Wi-Fi or waiting for the 5 s poll interval.
- Desktop IndexedDB still lists a board whose `.board.json` file was deleted via HTTP `DELETE`.

**Prevention Strategy:**
- Persist deletion tombstones (`{ id, deletedAt }`) in both IndexedDB and a lightweight sync index file (e.g., `.sync-tombstones.json`) on disk, pruning tombstones only after a generous retention window (e.g., 30 days) or explicit peer ack.
- Update `planSyncDiff()` to compare `deletedAt` vs `changed` and return an explicit `removeLocal` / `removeRemote` list (never resurrecting a board older than its tombstone).
- Emit `sync-updated` (with `{ kind: 'delete', id }` payload) inside `sync_server.rs` on `DELETE`.

---

### 3. Wildcard CORS, Missing Auth & Plain HTTP CSRF on Localhost/LAN
**Domain:** LAN Sync (Security)  
**Confidence:** HIGH  
**Repo evidence:**
- `src-tauri/src/sync_server.rs` (`respond` line 89, `handle` lines 196–273, `start` lines 305–311)
- `src/lib/board/sync.ts` (`initLanSync` lines 202–228)

**What goes wrong:** Any malicious website open in a browser on the same PC or same Wi-Fi LAN can silently read, overwrite, or wipe every synced board via cross-origin `fetch('http://127.0.0.1:5180/api/sync/boards')` (or the host's LAN IP). Any device on shared university, cafe, or office Wi-Fi can also access the server directly with zero authentication over unencrypted HTTP.

**Why it happens:**
- Server binds to `0.0.0.0` (ports `5180–5195`) over plain HTTP.
- Every response sends `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, PUT, DELETE, OPTIONS`, and `Access-Control-Allow-Headers: Content-Type` (line 89).
- Zero pairing token or session auth exists; `PUT /api/sync/board/:id` only checks `json["format"] == "math-playground/board"` (line 240) without schema validation or conflict checks.

**Consequences:** Remote board exfiltration, silent vandalism/deletion of study notes, and unauthenticated LAN tampering on shared networks.

**Warning Signs:**
- `curl http://<lan-ip>:5180/api/sync/boards` succeeds from any unauthenticated device on the subnet.
- Browser DevTools on an unrelated origin receives `200 OK` with `Access-Control-Allow-Origin: *`.
- `PUT` requests containing malformed board objects return `200 OK` and overwrite `.board.json`.

**Prevention Strategy:**
- Remove `Access-Control-Allow-Origin: *` completely — same-origin requests from the iPad web app served by the same port require no CORS header. Reject cross-origin `Origin` headers on `/api/sync/*` and require a custom header (e.g., `X-MP-Token`) so browsers enforce preflight.
- Generate a random cryptographic per-session pairing token (or user-resettable token stored in Rust state), embed it in the QR URL fragment (`#token=...` so it stays out of server logs/referers), exchange it for an `HttpOnly; SameSite=Strict` cookie or `Authorization: Bearer` header, and verify with constant-time comparison.
- Keep `OPTIONS` CORS closed; validate incoming board JSON shape before persisting; add `If-Match` / `changed` optimistic concurrency returning `409 Conflict`.
- Optionally add a "This device only / Local network" warning in Settings when enabled on non-home Wi-Fi.

---

### 4. Tauri Desktop `csp: null` Combined with Unrestricted `dir` IPC
**Domain:** Tauri 2 Packaging & Security  
**Confidence:** HIGH  
**Repo evidence:**
- `src-tauri/tauri.conf.json` (line 23: `"security": { "csp": null }`)
- `src-tauri/src/lib.rs` (`autosave_write` lines 45–72, `autosave_delete` lines 75–90, `autosave_read_all` lines 93–115, `autosave_open_folder` lines 118–140, `sync_server_start` lines 143–150)
- `src-tauri/capabilities/default.json` (grants `core:default`, `dialog:default`)
- `src/lib/math/eval/code.ts` (line 184: `new Function('P', whole)`)

**What goes wrong:** Any script injection inside the desktop WebView (via a compromised plugin, future `{@html}` bug, or XSS) immediately gains full Tauri IPC privileges to read, overwrite, or delete `.board.json` files in **any** directory writable by the OS user, launch `explorer`/`open`/`xdg-open` on arbitrary paths, and start an HTTP server exposing any chosen folder over the LAN.

**Why it happens:** `"csp": null` disables Tauri's Content Security Policy entirely. Furthermore, every Rust FS command accepts a raw `dir: String` from the frontend instead of reading a Rust-managed approved path. When hardening CSP, enabling a strict `script-src 'self'` without accounting for `src/lib/math/eval/code.ts:184` (`new Function('P', whole)`) will throw `EvalError` and break compiled fast math evaluation unless handled explicitly.

**Consequences:** Escalation from any frontend XSS/plugin bug to local filesystem manipulation or LAN data exposure; OR, conversely, a hasty CSP fix silently breaks all live formula evaluation in desktop builds.

**Warning Signs:**
- WebView DevTools shows no `Content-Security-Policy` header or blocks `new Function` with `Refused to evaluate a string as JavaScript because 'unsafe-eval' is not an allowed source of script`.
- Frontend commands accept arbitrary paths like `C:\Users\...\other` without Rust rejecting them.

**Prevention Strategy:**
- Move the active auto-save directory into Rust-managed Tauri state (`Mutex<Option<PathBuf>>`), updated only via a Rust-side dialog/picker command (never accepting arbitrary `dir` strings on every `autosave_*` or `sync_server_start` IPC call).
- Define an explicit CSP in `src-tauri/tauri.conf.json` (`default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' http://127.0.0.1:* http://localhost:*; object-src 'none'; frame-src 'none'`).
- For `src/lib/math/eval/code.ts:184`, either scope `'unsafe-eval'` strictly to the desktop build while keeping a test verifying no user text reaches `Writer.make()`, **or** keep `speed.on = false` (plain tree evaluator) as an automatic fallback when `new Function` is blocked by CSP (`try { ... } catch { speed.on = false; }`).

---

### 5. Regex `sanitizeSvg()` Bypasses & Same-Realm Plugin / `{@html}` Exposure
**Domain:** Plugin API & SVG/HTML Security  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/ui/diagram-import.ts` (`sanitizeSvg` lines 352–357, `extractSvg` lines 408–431, `svgToPngBlob` lines 494–518, `renderMermaidToSvg` line 529)
- `tests/unit/ui/diagram-import.test.ts` (only tests basic `<script>`, `onload=`, `onclick=`, quoted `javascript:`)
- `src/lib/plugins/registry.ts` (lines 100–109: `window.MathPlayground`)
- `src/lib/ui/Settings.svelte:737` (`{@html qrSvg}`), plus 24+ other `{@html}` / `innerHTML` sites (`MathLine.svelte:594`, `ReadingView.svelte`, `SweepView.svelte`, `Palette.svelte:185`, `Examples.svelte:139`, etc.)

**What goes wrong:** `sanitizeSvg()` is exported as a public helper and uses regex stripping instead of a DOM allowlist parser. It allows `<foreignObject>`, `<iframe>`, `<embed>`, `<object>`, `<animate>`, `<set>`, `<feImage>`, `<image>`, `<use>`, `<style>` (`@import` / external tracking fetches), slash-separated event handlers (`<svg/onload=alert(1)>`), `vbscript:`, `data:text/html`, and HTML-entity-encoded URIs (`&#106;avascript:`). `extractSvg()` also calls `atob()`/`decodeURIComponent()` on unbounded `data:image/svg+xml` payloads (memory exhaustion DoS). Built-in importers currently avoid script execution only because they rasterize via `<img src="data:image/svg+xml...">` onto a `<canvas>` — but any plugin or future AI feature piping `sanitizeSvg()` output into `{@html}` opens instant XSS (and full Tauri IPC takeover under `csp: null`).

**Why it happens:** Regex cannot faithfully parse XML/SVG/HTML grammar, namespaces, entities, or nested tags. Plugins on `window.MathPlayground` also execute in the exact same JS realm with zero sandbox (`DOM`, `IndexedDB`, `localStorage`, network, and `__TAURI_INTERNALS__`).

**Consequences:** XSS/SSRF/DoS from pasted AI-generated or malicious SVGs; full compromise of local boards and desktop FS if a malicious/buggy plugin or AI output hits `{@html}`.

**Warning Signs:**
- Any new feature or plugin renders SVG/HTML directly into the DOM with `{@html}` instead of rasterizing to PNG.
- Pasting a huge `data:image/svg+xml;base64,...` string freezes the tab during `atob()`.
- Security tests using `<svg/onload=...>`, `<foreignObject>`, or `&#106;avascript:` pass through `sanitizeSvg()` unchanged.

**Prevention Strategy:**
- Replace regex stripping in `sanitizeSvg()` with a `DOMParser` (`image/svg+xml`) explicit element/attribute allowlist (or DOMPurify configured for SVG), stripping `<foreignObject>`, `<script>`, `<style>` (or stripping `@import`/`url(...)`), `<use>`, `<image>`, `<feImage>`, `<animate>`, `<set>`, all `on*` attributes, and any non-local `href`/`xlink:href`.
- Enforce a strict decoded byte cap (e.g., 2–5 MiB) before `atob()`/`decodeURIComponent()` in `extractSvg()`.
- Add adversarial bypass test cases to `tests/unit/ui/diagram-import.test.ts`.
- Keep `{@html}` strictly bound to trusted deterministic renderers (`markup()` and `QRCode.toString()`), never raw board text, plugin strings, or AI output.

---

### 6. Silent Body Truncation > 30 MiB & Mismatched Size Caps
**Domain:** LAN Sync (Data Loss)  
**Confidence:** HIGH  
**Repo evidence:**
- `src-tauri/src/sync_server.rs` (`MAX_BODY_BYTES = 30 * 1024 * 1024` line 12, `read_request` line 131: `.min(MAX_BODY_BYTES)`)
- `src-tauri/src/lib.rs` (`MAX_BOARD_BYTES = 50 * 1024 * 1024` line 8)
- `src/lib/board/library.ts` (`HEAVIEST = 300 * 1024 * 1024` line 8)
- `src/lib/board/pictures.ts` (`HEAVIEST = 60 * 1024 * 1024` line 9)
- `src/lib/board/exchange.ts` (lines 42–46: base64-encodes every picture into `.board.json`, inflating size by ~33%)

**What goes wrong:** Uploading a board larger than 30 MiB via `PUT /api/sync/board/:id` does **not** return HTTP `413 Payload Too Large`. Instead, `read_request` silently clamps `content_length` with `.min(MAX_BODY_BYTES)`, reads the first 30 MiB, truncates the JSON mid-string, and returns a misleading `400 invalid json`. Meanwhile, the same board saves fine locally (up to 300 MiB in browser, 50 MiB in desktop auto-save), creating silent sync divergence.

**Why it happens:** Four different modules hardcode four incompatible size limits (30 / 50 / 60 / 300 MiB), and embedded base64 images inflate `.board.json` by ~33% (plus 3–4× peak RAM on desktop while `sync_server.rs` holds `Vec<u8>` + `String` + `serde_json::Value` simultaneously).

**Consequences:** Picture-heavy study boards silently stop syncing between PC and iPad with cryptic errors; concurrent large uploads can spike desktop RAM by hundreds of megabytes.

**Warning Signs:**
- Sync fails with `400 invalid json` only on boards containing multiple high-res photos/PDF page images.
- `exportBoard()` succeeds in browser/Tauri, yet the remote peer never receives updates.
- Desktop `sync_server` memory spikes sharply during simultaneous large `PUT`s.

**Prevention Strategy:**
- Return `413 Payload Too Large` immediately whenever `content_length > MAX_BODY_BYTES` (never `.min()` truncate request bodies).
- Also reject invalid/malformed `Content-Length` headers with `400` instead of silently treating them as `0`.
- Align size limits across `sync_server.rs`, `lib.rs`, `library.ts`, and `pictures.ts`, and surface a clear toast in `sync.ts` on `413`.
- Long-term: extract binary images out of monolithic `.board.json` into content-addressed endpoints (`/api/sync/picture/<hash>`) to eliminate the ~33% base64 bloat and 3–4× JSON parse amplification.

---

### 7. iPadOS WebKit Canvas Memory Caps & Unrecoverable WebGL Context Loss
**Domain:** iPadOS WebKit / WKWebView Runtime  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/Canvas.svelte` (`MOST = 8e6` line 25, `LONGEST = 8000` line 26, line 68: `const most = Math.sqrt((1.6 * MOST) / (wide * high))`)
- `src/lib/objects/space/card/painter.ts` (`MOST = 7e6` line 28, `PATIENCE = 6000` line 30, lines 112–116: `webglcontextlost`, lines 169–180: `#makeRoom`)
- `src/lib/objects/space/stage.svelte.ts` (line 19: singleton `new Painter(...)`)

**What goes wrong:**
1. **Canvas RGBA exhaustion:** `Canvas.svelte:68` multiplies `MOST` by `1.6`, allowing a single 2D canvas up to `12.8M` pixels (~51.2 MB RGBA). Multiple large `plane`, `table`, or `image` cards plus the tiled `InkLayer` push iPadOS WebKit past its strict aggregate canvas memory limit, causing canvases to silently turn blank or reload the entire tab (Jetsam crash).
2. **Independent max-dimension growth in 3D `Painter`:** `painter.ts:171–173` sets the shared WebGL backing store to `Math.max(width, canvas.width) × Math.max(height, canvas.height)`. One wide card (`4000×1000`) followed by one tall card (`1000×4000`) expands the backing store to `4000×4000 = 16M` pixels (~64 MB RGBA + depth/MSAA buffers), blowing right past `MOST = 7e6`. Line 179 then shrinks to a square `side × side`.
3. **Permanent blank 3D cards after context loss:** `painter.ts:112` registers `canvas.addEventListener('webglcontextlost', () => (this.isLost = true));` **without calling `event.preventDefault()`**. Per the WebGL spec, omitting `preventDefault()` permanently forbids restoration, so `webglcontextrestored` (line 113) never fires. Because `stage.svelte.ts` uses one shared `Painter`, every 3D `space` card on the board stays blank until a full page reload.
4. **WebGL context limit (~8–16):** Adding planned GPU WebGL2 complex domain coloring shaders (`PROJECT.md`) or multiple plugin canvases can exceed Safari/WKWebView's ~8–16 active WebGL context ceiling, evicting `stage.painter`.

**Why it happens:** Desktop GPUs tolerate oversized canvases and many contexts, hiding leaks and missing `preventDefault()` calls. `playwright.config.ts` runs Chromium only, so WebKit limits are never exercised in CI.

**Consequences:** Blank plots/3D cards mid-lecture on iPad, sudden tab reloads losing unsaved in-flight edits (if IndexedDB flush hasn't fired), or dead 3D views after switching apps on iPadOS.

**Warning Signs:**
- Large `plane`/`space` cards render crisp on desktop but appear solid transparent/blank on iPad.
- After backgrounding Safari on iPad and returning, all `space` cards stay permanently empty even after panning.
- Console warning: `Total canvas memory use exceeds the maximum limit` or `Too many active WebGL contexts`.

**Prevention Strategy:**
- Add `event.preventDefault()` inside `webglcontextlost` in `src/lib/objects/space/card/painter.ts:112`, and surface a manual retry/reload hint if restoration fails.
- Fix `#makeRoom()` in `painter.ts:169–180` to resize to the exact requested `(width, height)` (or cap `width * height <= MOST`), not `max(w) × max(h)` / square `side × side`.
- Enforce a tighter `MOST` budget and lower `SHARPEST` DPR cap on `isIPad()` / WebKit devices in `Canvas.svelte` and `painter.ts` (e.g., `MOST = 4e6` on iPadOS), and release off-screen object canvas backing stores (`width = height = 0`) when unmounted.
- Route future WebGL2 complex domain coloring shaders through the shared `stage` renderer (or a small LRU context pool) rather than instantiating one WebGL context per card.

---

### 8. WiX MSI Strictly Numeric Version Constraint & Manifest Version Drift
**Domain:** Tauri 2 Packaging (Windows / Cross-Platform)  
**Confidence:** HIGH  
**Repo evidence:**
- `src-tauri/tauri.conf.json:4` (`"version": "0.1.2"`)
- `package.json:3` (`"version": "0.1.0-beta.3"`)
- `src-tauri/Cargo.toml:3` (`version = "0.1.0-beta.3"`)
- `src/lib/plugins/registry.ts:7` (`APP_VERSION = '0.1.0-beta.3'`)
- `docs/PLUGINS.md:9` (`"0.1.0-beta.1"`, plus line 14 says `"42 built-in examples"` vs 44 in `PROJECT.md`)
- `.github/workflows/release.yml` (uses `tauri-apps/tauri-action@v0` across Windows/macOS/Linux with `targets: "all"`)

**What goes wrong:** Windows Installer (`msiexec`) and WiX strictly reject SemVer alphanumeric prerelease labels (`-beta.3`, `-rc.1`) and build metadata (`+build`), requiring 3- or 4-part strictly numeric versions (`Major.Minor.Patch[.Build]`). Putting `"0.1.0-beta.3"` in `src-tauri/tauri.conf.json` breaks the Windows release build. Conversely, maintaining a separate numeric version (`0.1.2`) by hand has already caused 3-way drift across `tauri.conf.json`, `package.json`/`Cargo.toml`/`APP_VERSION`, and `docs/PLUGINS.md`.

**Why it happens:** `tauri.conf.json` bundles `"targets": "all"` (including WiX MSI), and version strings are duplicated manually across 5 files with no CI check or Vite `define` injection.

**Consequences:** Broken `v*` release tags on Windows if someone "fixes" `tauri.conf.json` to match `package.json`; confusing version mismatches between installers, `GET /api/sync/info` (`env!("CARGO_PKG_VERSION")`), plugin compatibility checks (`api.version`), and GitHub Releases.

**Warning Signs:**
- Release CI fails on `windows-latest` with `app version cannot have build metadata or pre-release identifier` or WiX `CNDL0242` / `ProductVersion` error.
- Desktop About/Settings/API report `0.1.0-beta.3` while Windows Add/Remove Programs shows `0.1.2` (or an upgrade fails to overwrite an older MSI because numeric ordering regressed, e.g. `0.1.2` → `0.1.0`!).

**Prevention Strategy:**
- Establish `package.json` as the single source of truth; inject `APP_VERSION` at build time via Vite `define` instead of hardcoding in `src/lib/plugins/registry.ts:7`.
- Add a deterministic SemVer → numeric MSI mapping rule in CI (or release script) that is **strictly monotonically increasing** (never downgrade `0.1.2` → `0.1.0`; e.g., plan `0.2.0` for next release or use `0.1.2.x` until `0.2.0`).
- Add a CI check in `.github/workflows/ci.yml` validating version consistency between `package.json`, `src-tauri/Cargo.toml`, and `tauri.conf.json` (allowing only the documented numeric MSI mapping).
- If full SemVer prerelease strings are ever desired directly in Windows installers, consider switching Windows bundle targets from `msi` to `nsis`-only.

---

## Moderate Pitfalls

Issues causing degraded reliability, broken platform flows, severe UX friction, or painful maintenance.

### 9. Clock Skew Across PC & iPad Breaks `planSyncDiff()`
**Domain:** LAN Sync (Data Loss / Loops)  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/sync.ts` (lines 28, 32: `r.changed > l.changed + 100` / `l.changed > r.changed + 100`)

**What goes wrong:** Conflict resolution relies on raw `Date.now()` wall-clock timestamps with only a **100 ms** grace window. If the PC and iPad clocks differ by even 1–2 seconds (common on offline networks, dual-boot Windows PCs with local-vs-UTC RTC drift, or suspended VMs), the device with the faster clock *always* wins and silently overwrites newer edits made on the other device — or if both devices mutate timestamps, bounces overwrites back and forth.

**Why it happens:** Wall clocks are not synchronized across LAN peers; `100 ms` is smaller than typical NTP/RTC skew and Wi-Fi latency.

**Warning Signs:**
- Freshly edited notes on PC disappear when an older iPad (with clock 5 seconds ahead) syncs.
- Repeated pull/push toggles on an otherwise idle board.

**Prevention Strategy:**
- Return the server's current UTC timestamp in `GET /api/sync/info` so clients can estimate clock offset, **or** better: replace raw wall-clock LWW with a per-board monotonic revision counter / Lamport clock / `mark` lineage (like `Card.mark` already used in `library.ts:39`) and surface a non-destructive conflict copy ("Conflicted copy from iPad") when both sides diverged from the last synced revision.

---

### 10. Windows Firewall, Public Wi-Fi Isolation & Offline LAN IP Detection
**Domain:** LAN Sync (Connectivity)  
**Confidence:** HIGH  
**Repo evidence:**
- `src-tauri/src/sync_server.rs` (`detect_lan_ip` lines 28–41, `TcpListener::bind(("0.0.0.0", port))` line 306)

**What goes wrong:**
1. **Offline IP fallback to `127.0.0.1`:** `detect_lan_ip()` probes `8.8.8.8:80` and `1.1.1.1:80`. On an isolated router, airplane mode hotspot, or university network without outbound internet routing, both probes fail and the QR code points the iPad to `http://127.0.0.1:5180/` (itself!).
2. **Windows Defender Firewall & Public Wi-Fi profiles:** Binding `0.0.0.0:5180–5195` triggers a Windows Firewall prompt; users who cancel it or connect on a Wi-Fi network classified as **Public** (default on Windows for new/hotspot networks) have inbound TCP 5180–5195 silently dropped.
3. **AP / Client Isolation:** Campus, dorm, library, and cafe Wi-Fi networks frequently block device-to-device LAN traffic even on the same SSID.

**Why it happens:** No local interface enumeration exists (e.g., `if-addrs` / `local-ip-address`), and no in-app diagnostics guide users through firewall/profile/hotspot issues.

**Warning Signs:**
- QR code shows `http://127.0.0.1:5180/` when offline or tethered.
- iPad Safari hangs on "Server stopped responding" despite PC showing "Wi-Fi sync active".
- Works on home Wi-Fi (Private profile) but fails on phone hotspot or campus Wi-Fi (Public profile / AP isolation).

**Prevention Strategy:**
- Enumerate real non-loopback IPv4 LAN interfaces (preferring RFC1918 `192.168.*`, `10.*`, `172.16–31.*`, plus Tailscale `100.64–127.*`) instead of only probing public DNS IPs; let users pick an interface if multiple exist (Wi-Fi vs Ethernet vs WSL/Hyper-V/Docker virtual adapters!).
- Detect `127.0.0.1` and display an explicit warning instead of a broken QR code.
- Add concise troubleshooting copy in Settings ("Check Windows Firewall → allow Private network", "Campus Wi-Fi may block device-to-device traffic — try a phone hotspot").

---

### 11. Plain HTTP Non-Secure-Context API Gaps (Including Missed `Settings.svelte` Calls)
**Domain:** LAN Sync / iPadOS Browser  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/ids.ts` (lines 7–15: avoids `crypto.randomUUID`, uses `crypto.getRandomValues`)
- `src/lib/board/hash.ts` (lines 2–5: MurmurHash3 instead of `crypto.subtle`)
- `src/lib/ui/clipboard.ts` (lines 32, 38–69, 136: `execCommand('copy')` / `execCommand('insertText')` fallback)
- `src/lib/ui/Settings.svelte` (**missed!** lines 135 and 222 call `navigator.clipboard.writeText(...)` directly with no fallback)

**What goes wrong:** Because LAN sync runs over `http://<lan-ip>:5180/`, the iPad browser treats the page as a **non-secure context** (`window.isSecureContext === false`). Secure-context-only APIs (`crypto.randomUUID`, `crypto.subtle`, `navigator.clipboard.writeText`, `ServiceWorker` registration on non-localhost HTTP origins!) are `undefined` or throw. While `ids.ts`, `hash.ts`, and `clipboard.ts` implement fallbacks, **new code forgets them** — e.g., `Settings.svelte:135` (`copyAiPrompt`) and `Settings.svelte:222` (`copyUrl`) already call `navigator.clipboard.writeText()` directly and fail on HTTP iPad sessions. Even worse, **service workers do not register at all over plain HTTP non-localhost origins**, so the iPad cannot cache the app offline when paired over `http://192.168.x.x:5180/`!

**Why it happens:** Local development on `http://localhost:5180` and GitHub Pages (`https://`) are both secure contexts, masking these failures completely during dev/CI.

**Warning Signs:**
- Copy buttons in Settings ("Copy prompt", "Copy link") show error toasts on iPad over LAN HTTP despite working on desktop.
- Offline reload works from `https://arsitur.github.io/math-playground/` but fails with "No internet connection" when opened from `http://192.168.x.x:5180/`.
- Any newly added library calling `crypto.randomUUID()` or `crypto.subtle.digest()` crashes on iPad LAN sync.

**Prevention Strategy:**
- Route **all** clipboard writes through the shared `copyText()` helper in `src/lib/ui/clipboard.ts` (fix `Settings.svelte:135,222`).
- Ban direct calls to `crypto.randomUUID` / `crypto.subtle` via code review or a lint rule; always reuse `newId()` and `fingerprint()`.
- Add a Playwright E2E smoke test served via `127.0.0.1` vs a non-secure host alias (or overriding `isSecureContext` behavior) to catch regressions early.
- Clearly document that offline PWA/Home Screen caching requires HTTPS (GitHub Pages / Tailscale HTTPS) or the future native iPadOS app — not plain HTTP LAN IP.

---

### 12. Windows Reserved Filenames & Duplicated Sanitization Logic
**Domain:** Tauri 2 / Cross-Platform Filesystem  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/exchange.ts:159` (`fileName` → `<name>.board.json`, **no `[id]` suffix**)
- `src/lib/board/autosave.ts:25` (`diskFileName` → `<name> [<id>].board.json`)
- `src-tauri/src/sync_server.rs:49` (`safe_name`, `safe_id` line 43)
- `src-tauri/src/lib.rs:16` (`validate_filename`, `safe_id` line 10)

**What goes wrong:** Board filename escaping is duplicated in 4 places with inconsistent rules. None of them check Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, case-insensitive — e.g., a board titled `"CON"` exports via `exchange.ts:159` directly as `CON.board.json`, which Windows rejects!). Furthermore, `sync_server.rs:61` uses `.trim_start_matches('.')` and `.chars().take(72)` without trimming **trailing dots or spaces** afterward, and `autosave.ts:30–31` calls `.trim()` *before* `.slice(0, 72)` — so a 72-character truncation ending in a space or dot creates malformed paths or divergent filenames between TS and Rust, leaving orphaned `.board.json` duplicates.

**Why it happens:** Separate TS and Rust implementations with zero shared test vectors and zero Windows reserved-name unit tests.

**Warning Signs:**
- Export/auto-save fails on Windows with `OS error 2` / `invalid filename` for boards named `CON`, `NUL`, `AUX`, `PRN`, or `COM1`.
- Renaming a board leaves two `[id].board.json` files because TS and Rust escaped whitespace/dots differently.

**Prevention Strategy:**
- Define one canonical filename contract used identically by `exchange.ts`, `autosave.ts`, `sync_server.rs`, and `lib.rs`:
  1. Strip forbidden chars `[\\/:*?"<>|\u0000-\u001f]`, collapse whitespace, trim leading/trailing spaces **and** trailing dots.
  2. Truncate to 72 chars (Unicode-safe), then **re-trim** trailing spaces and dots.
  3. Prefix reserved Windows stems (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, matched before the first `.` or space) with `_` (e.g., `_CON.board.json`).
  4. Apply Unicode NFC normalization so macOS NFD filenames match Windows/Linux NFC lookups.
- Add identical edge-case test vectors in both Vitest and `cargo test`.

---

### 13. Apple Developer Signing, Xcode & Desktop-Only Rust Code for Tauri iOS
**Domain:** Tauri 2 Packaging (macOS / iOS / iPadOS)  
**Confidence:** HIGH  
**Repo evidence:**
- `src-tauri/src/lib.rs` (lines 120–139: `Command::new("explorer"|"open"|"xdg-open")`; lines 142–157: `sync_server_*` commands)
- `src-tauri/Cargo.toml` (only desktop-tested dependencies; no `ios` target split yet)
- `.github/workflows/release.yml` (line 45: builds universal macOS **unsigned** — no `APPLE_CERTIFICATE` / notarization env vars)
- `PROJECT.md` (Active v1.0 goal: native iPadOS app with `UIPencilInteraction` Apple Pencil double-tap & iCloud Drive sync)

**What goes wrong:**
1. **No physical iPad installs or App Store/TestFlight without macOS + Xcode + paid Apple Developer account ($99/yr):** Tauri 2 iOS projects cannot be compiled or signed on Windows/Linux CI; ad-hoc free Apple ID provisioning expires every **7 days** and cannot use iCloud Drive / entitlements.
2. **Unsigned macOS Gatekeeper blocks:** Current `release.yml` builds universal macOS bundles without Developer ID signing or Apple notarization, so macOS users see "Math Playground is damaged / cannot be opened" quarantine warnings.
3. **Desktop-only Rust APIs break iOS compilation:** `src-tauri/src/lib.rs:133–138` uses `#[cfg(all(unix, not(target_os = "macos")))] Command::new("xdg-open")`, which compiles on iOS (where `unix` is true and `target_os != "macos"`!) and spawns a nonexistent binary or fails app review. Similarly, `tauri-plugin-dialog` / desktop LAN server `0.0.0.0` binding need iOS-specific Local Network Usage descriptions (`NSLocalNetworkUsageDescription`) and `#[cfg(desktop)]` gating.
4. **Native Apple Pencil double-tap (`UIPencilInteraction`):** Cannot be done from WKWebView JS alone; requires a small Swift Tauri mobile plugin bridging UIKit events to JS.

**Why it happens:** Tauri 2 makes desktop builds easy on GitHub Actions, giving false confidence that adding iOS is "just one more flag."

**Warning Signs:**
- `cargo tauri ios init` fails or compiles `xdg-open` paths on `aarch64-apple-ios`.
- macOS users report Gatekeeper blocking the `.dmg` on download.
- iPad LAN discovery silently fails on iOS 14+ without `NSLocalNetworkUsageDescription` in `Info.plist`.

**Prevention Strategy:**
- Gate desktop-only commands (`autosave_open_folder`, `sync_server_start`, `Command::new(...)`) behind `#[cfg(desktop)]` (`not(any(target_os = "ios", target_os = "android"))`).
- Budget macOS + Xcode + Apple Developer enrollment before starting Phase "Native iPadOS App Groundwork", and design the iOS build as a separate milestone/CI track (`macos-latest` with encrypted signing secrets).
- Document macOS Gatekeeper workaround (`xattr -cr`) until Apple Developer ID signing/notarization is configured.
- Include `NSLocalNetworkUsageDescription` and iCloud Drive entitlements explicitly in the iOS spec before coding.

---

### 14. Safari / iPadOS 7-Day IndexedDB Eviction & No Disk Backup Fallback
**Domain:** iPadOS WebKit Runtime (Data Loss)  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/persist.ts:598` (calls `navigator.storage?.persist?.().catch(() => false)`)
- `src/lib/board/autosave.ts:46–49` (`supportsWebFolder()` checks `showDirectoryPicker`, unsupported in Safari/iPadOS & Firefox)
- `src/lib/board/pictures.ts:16` (stores bare `ArrayBuffer` bytes because Safari rejects `Blob`/`File` in IndexedDB inside private windows)

**What goes wrong:** Under WebKit's ITP policy, script-writable storage (IndexedDB, `localStorage`, Cache API, service worker registrations) in **regular Safari tabs** is automatically purged after **7 consecutive days without user interaction**. Although `persist.ts:598` requests `navigator.storage.persist()`, Safari users browsing via a normal tab (e.g., exam break > 7 days) still face data eviction risk, and Safari/iPadOS lacks `showDirectoryPicker` so there is **no automatic local-folder backup**. Additionally, adding a plain-HTTP LAN URL (`http://192.168.1.42:5180/`) to the Home Screen creates an **isolated origin** that loses connection if DHCP changes the PC's IP — leaving the user's boards trapped inside an unreachable container.

**Why it happens:** WebKit strictly isolates Home Screen PWA containers from Safari tabs and limits browser-side filesystem access on iPadOS.

**Consequences:** Complete silent loss of iPad-only boards after a week-long gap (or private-tab close), or stranded boards after a router DHCP lease change.

**Warning Signs:**
- iPad users report returning after a week to find an empty board list despite not clearing Safari history.
- Boards created in Safari tab do not appear after adding the app to the Home Screen (isolated storage container!).
- After router reboot, PC IP changes from `.42` to `.57` and the iPad Home Screen icon opens a blank/unreachable origin.

**Prevention Strategy:**
- Prompt iPad users clearly in Settings ("Save & iPad") to **Add to Home Screen** (only for stable HTTPS origins like GitHub Pages / Tailscale HTTPS — warn against pinning volatile DHCP IPs) because Home Screen PWAs are exempt from WebKit's 7-day ITP purge.
- Pair iPad with PC LAN sync or periodically remind browser-only Safari users to export `.boards.json`.
- Catch `QuotaExceededError` explicitly across `BrowserVault.write()` (`src/lib/board/vault.ts`) and surface a non-silent toast/recovery action.
- Preserve `pictures.ts:16`'s bare `ArrayBuffer` pattern for all future binary IndexedDB storage (never store raw `File`/`Blob` objects directly).

---

### 15. Pinch / Palm Race Conditions & Deprecated `execCommand` on iPadOS
**Domain:** iPadOS WebKit Runtime (UX / Input)  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/input.ts` (lines 122–160, 260–274, 345–365, 590–622)
- `src/lib/ui/clipboard.ts` (lines 32, 66: `document.execCommand('copy')`, line 136: `document.execCommand('insertText', ...)`)
- `playwright.config.ts` (Chromium only — zero WebKit/touch E2E projects)

**What goes wrong:**
1. **Pinch / palm / stylus race conditions:** In `input.ts:260–274`, a resting palm or stray wrist touch registers as a `touch` contact. When a finger hits while another touch/palm is active, `fingers.length === 2` immediately triggers `#startPinch()`, or `fingers.length > 2` cancels pinch and sets every finger to `'ignored'`. Lifting one finger transitions the remaining contact back to `'pan'` (`#endPinch` line 608), which can snap the canvas across the screen if the remaining touch was actually a resting palm! Simultaneously, Safari fires `gesturestart`/`gesturechange` (line 158) which is gated only by `this.#contacts.size > 0` (line 615) — if a `pointerup` is dropped by iOS multitasking/edge-swipe, `#contacts` leaks a ghost contact and permanently disables trackpad pinch or locks single-finger panning.
2. **Deprecated `execCommand`:** `clipboard.ts:32,66,136` relies on deprecated `document.execCommand('copy')` and `document.execCommand('insertText')` for non-HTTPS copy/paste. Future WebKit updates can drop or restrict these further (and `copyByHand` relies on synthetic `beforecopy`/`copy` quirks that behave differently when nothing is selected or outside a direct user gesture).

**Why it happens:** Complex pointer/touch/gesture heuristics are fragile without real WebKit/iPadOS touch testing.

**Warning Signs:**
- Canvas randomly jumps when resting a wrist before/after Apple Pencil strokes.
- After an iPad edge-swipe (Control Center / Notification Center / Split View) interrupts a gesture, touch stops responding until tapping elsewhere or reloading.
- Menu Copy/Cut fails silently on newer iOS/Safari versions over HTTP.

**Prevention Strategy:**
- Audit `#contacts` cleanup on `pointercancel`, `blur`, and `visibilitychange` (purge stale contacts older than a safety threshold when no active touch exists).
- Suppress palm-triggered pinch starts when a `pen` contact is active or within a short cooldown window after `#pencilAt`.
- Add a WebKit + touch device profile (`devices['iPad Pro 11']` or `webkit`) to `playwright.config.ts` and cover 2-finger pinch + interrupted `pointercancel` + copy/paste fallback scenarios.
- Keep `execCommand` isolated in `src/lib/ui/clipboard.ts` so it has one single swap point (and pair with optional local HTTPS for `navigator.clipboard`).

---

### 16. Eager Service Worker Precaching of All 240 Chunks Slows First iPad Load
**Domain:** Bundle & Offline Performance  
**Confidence:** HIGH  
**Repo evidence:**
- `scripts/offline/plugin.ts` (line 7: `LEFT_OUT = /\.(woff|ttf|map)$/`, lines 25–33)
- `scripts/offline/worker.js` (lines 28–37: `Promise.all(FILES.map(...))`)
- `CONCERNS.md` measured bundle: `dist/` is **7.2 MB** across **240 files** (204 `.js` totaling 5.5 MB, including lazy Mermaid chunks and 538.9 KB `three` painter chunk; `dist/assets/index-*.js` is **2.56 MB** raw JS)

**What goes wrong:** On first load on an iPad (especially over Wi-Fi or cellular), `worker.js` fires **240 concurrent `fetch()` requests** via unbounded `Promise.all(...)` — including dozens of optional Mermaid diagram grammar chunks and the 539 KB `three` 3D painter chunk that a user might never open. In addition to saturating browser connection pools and slowing first interactivity, `Promise.all` makes SW installation **all-or-nothing**: a single transient timeout/dropped packet fails the entire install, forcing the browser to retry all 240 files next visit.

**Why it happens:** `scripts/offline/plugin.ts` indiscriminately puts every emitted file (except `.woff`, `.ttf`, `.map`) into the mandatory install-time precache manifest `FILES`.

**Warning Signs:**
- Slow initial load or stalled progress spinner on first iPad Safari/Chrome visit.
- DevTools Network tab shows 200+ simultaneous chunk downloads immediately after page load.
- App shows "offline unavailable" after one flaky Wi-Fi blip during initial visit.

**Prevention Strategy:**
- Split `FILES` into **core shell precache** (HTML, CSS, main entry, fonts, core math/board chunks) vs **runtime cache-on-demand** for heavy optional chunks (Mermaid renderers, `three` 3D painter, future PDF/OCR modules).
- Replace unbounded `Promise.all` in `scripts/offline/worker.js:30` with a small concurrency limiter (e.g., 4–6 in-flight requests) so first-load bandwidth stays prioritized for the UI.
- Update `tests/e2e/offline.spec.ts` to verify both instant core offline boot and lazy runtime caching after first Mermaid/3D use.

---

### 17. Broken Dynamic Imports via Static Barrel Re-Exports (`index-*.js` = 2.56 MB)
**Domain:** Bundle & Build Architecture  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/plugins/registry.ts:1` (`import { registerExampleShelf, type Example } from '../examples';`)
- `src/lib/examples/index.ts` (statically imports all 6 decks: `start`, `calculus`, `algebra`, `waves`, `chance`, `learning`)
- Dynamic imports defeated: `src/lib/examples/open.ts:18`, `src/lib/examples/user.ts:107`, `src/lib/ui/Examples.svelte:32`, `src/lib/ui/Palette.svelte:52`
- `src/lib/board/library.ts:88` (`void import('./autosave')`, while `autosave` is already statically imported by 7 files including `App.svelte:4`)
- `src/lib/ui/Settings.svelte:23` (static `import QRCode from 'qrcode'`)
- `vite.config.ts:23` (`chunkSizeWarningLimit: 4000`)

**What goes wrong:** Static barrel imports pull lazy features straight into the main `index-*.js` bundle (2.56 MB raw JS), triggering `[INEFFECTIVE_DYNAMIC_IMPORT]` bundler warnings and slowing parse/compile startup time — especially painful on mobile Safari/WKWebView. Meanwhile, `chunkSizeWarningLimit: 4000` in `vite.config.ts` mutes Vite's warnings so future regressions slip in silently.

**Why it happens:** Convenience barrel files (`src/lib/examples/index.ts`) mix tiny registration registries (`registerExampleShelf`) with heavy static data arrays (44 built-in examples).

**Warning Signs:**
- Build logs emit `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings.
- `dist/assets/index-*.js` grows past 2.5 MB with zero Vite warnings.
- Heavy optional libraries (`qrcode`, example decks) appear inside the main entry bundle on bundle-visualizer inspection.

**Prevention Strategy:**
- Extract `extraShelves`, `allShelves`, `registerExampleShelf`, and `onShelvesChange` into a tiny standalone module (`src/lib/examples/shelves.ts`) with zero imports of built-in decks; point `src/lib/plugins/registry.ts:1` there.
- Replace `void import('./autosave')` in `src/lib/board/library.ts:88` with a static import or callback hook registered by `initAutoSave()`.
- Lazy-load `Settings.svelte` (or `qrcode` inside the `sync` tab effect) on demand.
- Lower `chunkSizeWarningLimit` in `vite.config.ts` (e.g., to `700`–`1000`) and fail/warn on bundle growth in CI.

---

### 18. Planned PDF Rasterization Memory Spikes & JSON Bloat on Infinite Boards
**Domain:** Performance / Export & Import (Planned v1.0)  
**Confidence:** MEDIUM (feature planned in `PROJECT.md`: printable PDF worksheet export + typical future PDF study import)  
**Repo evidence:**
- `src/lib/board/pictures.ts:7,9` (`LONGEST = 2400`, `HEAVIEST = 60 * 1024 * 1024`)
- `src/lib/board/Canvas.svelte:25–26` (`MOST = 8e6`, `LONGEST = 8000`)
- `src/lib/board/exchange.ts:42–46` (base64 inline pictures in `.board.json`)
- `src-tauri/src/sync_server.rs:12` (`MAX_BODY_BYTES = 30 * 1024 * 1024`)

**What goes wrong:** Rasterizing multi-page PDFs (e.g., a 20–50 page exam packet or textbook chapter) eagerly onto high-DPI canvases for an infinite board — or exporting an entire infinite board as one giant rasterized PDF page — allocates hundreds of megabytes to gigabytes of RGBA pixel buffers, crashing iPad WebKit immediately. Embedding rasterized PDF pages as base64 data URIs inside `.board.json` also shatters the 30 MiB LAN sync cap (`sync_server.rs:12`) after just a handful of pages.

**Why it happens:** Infinite boards have unbounded bounding boxes, and naive `pdf.js` / `canvas.toDataURL()` workflows render every page at full resolution eagerly rather than tiling/viewport-culling.

**Warning Signs:**
- Importing a 15-page PDF stalls the main thread or crashes iPad Safari via Jetsam.
- Exporting a large infinite board to PDF produces a blank white page (exceeding canvas `LONGEST = 8000` / WebKit limits) or hangs the tab.
- A board with 8–10 PDF page images exceeds 30 MiB and stops syncing over LAN.

**Prevention Strategy:**
- Never eagerly rasterize all PDF pages at 2–3× DPI or flatten an entire infinite board into one `<canvas>`. Use viewport-virtualized rendering with capped resolution, aggressive LRU page-bitmap eviction, and Web Worker / off-main-thread decoding where supported.
- For printable PDF **export**, paginate vector primitives directly (e.g., text/math/SVG paths) or tile into bounded A4/Letter pages at explicit DPI (150–200 DPI) sequentially — releasing each page canvas (`canvas.width = canvas.height = 0`) before rendering the next.
- Store PDF binaries/pages as content-addressed blobs outside monolithic `.board.json` before enabling PDF import + LAN sync together.

---

### 19. AI Handwriting Lasso Privacy, Secret Storage & Latency Traps
**Domain:** AI Lasso → Diagram Conversion (Planned v1.0)  
**Confidence:** MEDIUM (feature planned in `PROJECT.md`)  
**Repo evidence:**
- `PROJECT.md` (strictly local-first; no mandatory external API keys or telemetry; BYO-key or local converter)
- `src-tauri/tauri.conf.json:23` (`csp: null`) + `src/lib/plugins/registry.ts:100` (same-realm plugins read `localStorage`)
- `src/lib/ui/diagram-import.ts:352–357` (`sanitizeSvg` regex trap if AI returns SVG)
- `src/lib/board/validate.ts` (strict schema validation gate for imported objects)

**What goes wrong:**
1. **Unexpected cloud uploads of private handwriting:** Auto-uploading lassoed ink strokes/images to an external OCR/VLM endpoint (even accidentally as a fallback or background preview) violates Math Playground's core local-first privacy promise and leaks personal exam sheets, notes, or identifiable handwriting.
2. **API key theft via `localStorage`:** Storing a user's BYO API key in plaintext `localStorage` (alongside `math-playground:lan-sync` and `math-playground:save-dir`) exposes it to every same-realm plugin on `window.MathPlayground` and any XSS/SVG injection (especially dangerous while `csp: null`).
3. **Latency & UI lockup on iPad:** Uploading rasterized lasso PNGs over flaky Wi-Fi without abort/cancel UI, timeout handling, or an explicit sending indicator leaves users guessing whether the app froze — and late responses after switching boards can drop diagrams onto the wrong board (compare the guard in `src/lib/ui/clipboard.ts:147`: `if (board.id !== home) return;`).
4. **Untrusted AI output:** Feeding raw AI-returned JSON, Mermaid, or SVG straight into the board without strict validation (`validate.ts`), DOM SVG sanitization, and `securityLevel: 'strict'` opens injection/crash vectors.

**Why it happens:** AI wrapper features are often prototyped with implicit cloud calls, `localStorage.getItem('apiKey')`, and optimistic JSON parsing.

**Warning Signs:**
- Lasso conversion triggers a network request without an explicit opt-in action and visible destination label.
- User's API key is readable via `localStorage` in DevTools or exported accidentally in settings backups.
- Switching boards while OCR is in flight inserts the converted diagram onto the wrong board.

**Prevention Strategy:**
- Make AI OCR strictly **explicit opt-in per action**, displaying where data will go (`Local model`, `Copy prompt`, or `BYO endpoint: <host>`) before sending a single byte. Never fall back silently from local to cloud.
- On Tauri desktop, store BYO API keys in OS keychain (`keyring` / stronghold) rather than `localStorage`; on web, default to session-only memory unless the user explicitly opts into persistent browser storage (with a clear warning about plugins).
- Use `AbortController` timeouts (e.g., 15–30 s), non-blocking progress UI with Cancel, and check `board.id === homeBoardId` before inserting converted objects.
- Pass every AI response through `validate.ts` (for `math-playground/diagram`), DOM-allowlist `sanitizeSvg()` (for SVG), and Mermaid `securityLevel: 'strict'` — never raw `{@html}`.

---

### 20. Plugin API Breakage & Missing Runtime Fault Isolation
**Domain:** Plugin API Stability  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/plugins/registry.ts` (lines 1, 7, 39–76, 100–109)
- `src/lib/plugins/types.ts` (lines 6–25)
- `src/lib/ui/commands.ts` (lines 56–60: `run()` calls `command.run()` without `try/catch`)
- `src/lib/ui/diagram-import.ts` (line 139: mutable `activeHost` singleton; line 606: `importer.match()` called outside `try/catch`)
- `docs/PLUGINS.md` (already stale: lists `"0.1.0-beta.1"` and `"42 built-in examples"`)

**What goes wrong:**
1. **Unannounced breaking refactors:** `window.MathPlayground` leaks the internal `Page` builder class and raw `Command` / `PasteImporter` types with no semver contract, no compatibility check (`minAppVersion`), and no deprecation window. Refactoring `Settings.svelte`, `diagram-import.ts`, or `examples/page.ts` can silently break community plugins.
2. **Incomplete fault isolation:** `registerPlugin()` only wraps **synchronous** throws inside `plugin.setup(api)` (line 40). Async rejections from an `async setup()` become unhandled rejections leaving half-registered state; throwing inside `command.run()` (`commands.ts:58`) or `importer.match()` (`diagram-import.ts:606`) breaks the palette or paste pipeline for **all** built-in features too!
3. **Initialization-order race:** Calling `tryImportDiagram()` before `clipboard.ts` calls `setPasteHost()` silently returns `false` because `activeHost` (`diagram-import.ts:139`) is `null`.

**Why it happens:** The plugin layer was kept lightweight during beta without schema validation, runtime error boundaries, or a frozen public DTO contract.

**Warning Signs:**
- A single broken community plugin makes `Ctrl+V` or the `/` command palette stop working altogether.
- Community plugins break after internal renames in `src/lib/examples/page.ts` or `src/lib/ui/commands.ts`.
- `docs/PLUGINS.md` disagrees with `APP_VERSION` or live API methods.

**Prevention Strategy:**
- Catch async rejections if `setup()` returns a Promise (or enforce sync `setup` + log/rollback cleanly).
- Wrap `command.run()`, `command.when()`, and `importer.match()` in `try/catch` boundaries (isolating plugin errors to a toast + disabling the offending entry rather than crashing the palette/paste loop).
- Pass `PasteHost` explicitly or initialize it deterministically at app mount (removing nullable module-level `activeHost`).
- Define a versioned, documented `PluginManifest` contract (`apiVersion` / `minAppVersion`) separate from internal classes, add explicit trust-boundary docs ("plugins are trusted local scripts, not sandboxed") in `docs/PLUGINS.md`, and run a CI check ensuring plugin example code typechecks against `src/lib/plugins/types.ts`.

---

## Minor Pitfalls

Smaller issues that degrade developer velocity, long-session responsiveness, or edge-case behavior.

### 21. Tracking Cutting-Edge Majors (`mermaid ^13`, `three ^0.188`, `vite ^8`, `typescript ^6`, `svelte ^5.63`)
**Domain:** Dependencies & Build  
**Confidence:** HIGH  
**Repo evidence:** `package.json`, `vite.config.ts:24` (`rolldownOptions`), `src/lib/ui/diagram-import.ts:524`  
**What goes wrong:** Minor/major bumps in `mermaid` (dozens of lazy sub-chunks; security-level defaults), `three` (WebGL shader/buffer API shifts in `painter.ts`), or `vite 8` (Rolldown bundler semantics) can break lazy chunking, `svelte-check`, or Mermaid SVG rendering silently — especially since `.github/workflows/ci.yml` does not run Playwright E2E tests (`npm run e2e`).  
**Warning Signs:** Unexpected `vite build` errors in `rolldownOptions`, broken Mermaid themes, or WebGL shader compile failures after `npm update`.  
**Prevention Strategy:** Commit `package-lock.json`, keep Mermaid explicitly initialized with `securityLevel: 'strict'`, pin/bump `mermaid` and `three` in isolated PRs, and add `npm run e2e` (including `offline.spec.ts`) + `cargo test` to CI.

### 22. Unbounded `thread::spawn`, No Socket Timeouts & `.lock().unwrap()` Poisoning in `sync_server.rs`
**Domain:** LAN Sync (Desktop Stability)  
**Confidence:** HIGH  
**Repo evidence:** `src-tauri/src/sync_server.rs` (lines 302, 328–359: `.unwrap()` on `Mutex`, 60 ms polling sleep, unbounded `thread::spawn`, zero `set_read_timeout`/`set_write_timeout`)  
**What goes wrong:** Slow or half-open TCP clients (e.g., an iPad going to sleep mid-upload) hang worker threads forever; a flood of connections spawns unbounded OS threads; a single panic while holding `SyncState` mutexes permanently poisons `start`/`stop`/`status` until app restart.  
**Warning Signs:** Desktop thread count grows monotonically after iPad sleep/wake cycles; toggling LAN sync panics or hangs.  
**Prevention Strategy:** Set socket read/write timeouts (15–30 s), bound concurrent connections (or adopt a maintained crate like `tiny_http` / `axum`), and handle mutex poisoning with `.unwrap_or_else(|e| e.into_inner())`.

### 23. LAN Sync Polling Never Pauses When Hidden & Has No Backoff
**Domain:** LAN Sync (Battery / Network)  
**Confidence:** HIGH  
**Repo evidence:** `src/lib/board/sync.ts:214` (`setInterval(() => void syncNow(), 5000)`)  
**What goes wrong:** Backgrounded iPad tabs or laptops continue polling every 5 seconds forever with zero visibility gating, no exponential backoff when the desktop server sleeps, and no teardown function.  
**Warning Signs:** Continuous failed `fetch` errors in DevTools after closing the desktop app; excess battery drain on iPad.  
**Prevention Strategy:** Gate polling on `document.visibilityState === 'visible'`, back off exponentially on consecutive failures (e.g., 5 s → 10 s → 30 s → 60 s, resetting on focus/success), and export a `stopLanSyncPolling()` teardown.

### 24. Silent `restoreIfEmpty()` Skip on Partial IndexedDB Loss
**Domain:** Persistence & Sync  
**Confidence:** HIGH  
**Repo evidence:** `src/lib/board/autosave.ts` (`restoreIfEmpty` lines 221–233)  
**What goes wrong:** If IndexedDB still contains even one board (e.g., after partial loss or out-of-band `.board.json` edits on disk), `restoreIfEmpty()` exits immediately (`if (existing.length > 0) return;`) and silently ignores newer or missing `.board.json` files on disk.  
**Warning Signs:** Copying `.board.json` files into `Documents/Math Playground/` never shows them in the app unless IndexedDB is wiped manually.  
**Prevention Strategy:** Replace "only restore if completely empty" with an explicit folder reconciliation check (or "Rescan folder" action in Settings) powered by the same ID-preserving upsert API as LAN sync.

### 25. Ink Scalability, Zoom-Dependent Quantization & Non-LRU Function Cache
**Domain:** Canvas & Math Performance  
**Confidence:** HIGH  
**Repo evidence:**
- `src/lib/board/ink-layer.ts:154,215–222` (`#choose` stretches tiles 0.5×–2× while zooming; `#strokesIn` scans all `board.order` linearly)
- `src/lib/objects/ink/stroke.ts:85,151–160` (`every = rough && count > 1200 ? 2 : 1`; linear hit-testing per segment)
- `src/lib/objects/ink/builder.ts:127` (`digits = Math.min(4, Math.max(1, Math.ceil(1 - Math.log10(how.unit))))`)
- `src/lib/math/eval/code.ts:185` (`if (factories.size > 2000) factories.clear();`)

**What goes wrong:** Strokes drawn while zoomed far out permanently lose precision to 1 decimal place (faceted when zoomed back in); dense ink boards degrade linearly on pan/erase; and crossing 2,000 compiled math formulas flushes the *entire* `factories` cache abruptly causing a visible frame hitch.  
**Warning Signs:** Jagged strokes when zooming into notes written at low zoom; sluggish erasing at >1,000 strokes; sudden lag spike on large multi-card boards.  
**Prevention Strategy:** Keep >=2–3 decimal digits in `inkFrom()` regardless of draw zoom, add a uniform grid/R-tree spatial index keyed by `inkBounds(ink)`, and replace `factories.clear()` with LRU eviction (`factories.delete(factories.keys().next().value)`).

---

## Phase-Specific Warnings

| Planned Milestone Phase (`PROJECT.md`) | Likely Pitfalls | Mitigation Before / During Phase |
|----------------------------------------|-----------------|----------------------------------|
| **Sync Reliability & Security Hardening (P0)** | #1 Duplicate loops, #2 Resurrected deletions, #3 CORS/CSRF/no-auth, #4 Unrestricted `dir` IPC, #6 Body truncation >30 MiB, #9 Clock skew, #10 Offline IP & Firewall, #22 Thread/mutex/timeout, #23 Polling backoff, #24 `restoreIfEmpty` skip | Add dedicated `upsertSyncedBoard`, tombstones, pairing token, single-board `autosave_read_one`, `413` handling, Rust-managed `dir` state, and Rust unit tests + full sync integration tests before shipping. |
| **Security, Bundle & Engineering Quality (P1)** | #4 `csp: null` vs `new Function`, #5 Regex `sanitizeSvg`, #8 WiX numeric version drift, #12 Windows reserved filenames, #16 Eager 240-chunk SW precaching, #17 Static barrel imports (`index-*.js` 2.56 MB), #21 Major dependency drift | Swap `sanitizeSvg` to DOM allowlist + byte cap; extract `shelves.ts`; split core vs runtime SW cache; unify version source via Vite `define` + monotonic MSI mapping; add `cargo test` + Playwright E2E + WebKit smoke to CI. |
| **Architecture & UI Craft Polish (P1/P2)** | #7 Canvas/WebGL caps, #11 Missed `Settings.svelte` HTTP clipboard calls, #15 Pinch/palm races & `execCommand`, #25 Ink quantization / spatial index / LRU cache | Fix `Settings.svelte:135,222` clipboard fallback while decomposing `Settings.svelte`; fix `painter.ts:112` `preventDefault()` and `#makeRoom()`; add spatial index & preserve ink decimals. |
| **Community Plugin Ecosystem v1 (P1)** | #5 Same-realm XSS/Tauri exposure, #20 Breakage & unhandled runtime/async errors | Separate public manifest/DTOs from internal `Page`, add `try/catch` around `command.run`/`when`/`importer.match`, handle async `setup()`, and document trusted-script boundary clearly in `docs/PLUGINS.md`. |
| **Handwriting Lasso → AI Diagram Conversion (P2)** | #5 Untrusted AI SVG/JSON, #19 Privacy exfiltration, `localStorage` API key theft, iPad latency/wrong-board insertion | Opt-in per action with visible host label, OS keychain on desktop, `AbortController` + `board.id === home` guard, strict `validate.ts` + DOM SVG sanitizer pipeline. |
| **Native iPadOS App Groundwork (P2)** | #7 WebGL/canvas memory caps, #13 Apple signing/Xcode/`xdg-open` on iOS/Local Network plist, #14 Container isolation | Gate desktop Rust APIs with `#[cfg(desktop)]`, add `NSLocalNetworkUsageDescription`, plan macOS signing track + Swift `UIPencilInteraction` bridge before coding. |
| **Advanced Math Visualizations, Export & Organization (P2)** | #7 WebGL ~8–16 context limit (domain coloring shaders), #18 PDF rasterization RAM spikes & 30 MiB sync cap | Route domain coloring through shared `stage` renderer; paginate/tile PDF export sequentially and release canvases; move pictures out of base64 JSON before PDF import. |

---

## Sources

**Repository Files Verified Directly (commit `9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf`):**
- `.planning/PROJECT.md`, `.planning/codebase/CONCERNS.md`, `.planning/codebase/TESTING.md`
- `src-tauri/src/sync_server.rs`, `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`
- `.github/workflows/release.yml`, `package.json`, `vite.config.ts`, `docs/PLUGINS.md`
- `src/lib/board/sync.ts`, `src/lib/board/library.ts`, `src/lib/board/autosave.ts`, `src/lib/board/exchange.ts`, `src/lib/board/persist.ts`, `src/lib/board/vault.ts`, `src/lib/board/pictures.ts`, `src/lib/board/ids.ts`, `src/lib/board/hash.ts`, `src/lib/board/validate.ts`, `src/lib/board/input.ts`, `src/lib/board/ink-layer.ts`, `src/lib/board/Canvas.svelte`
- `src/lib/objects/ink/builder.ts`, `src/lib/objects/ink/stroke.ts`, `src/lib/objects/space/card/painter.ts`, `src/lib/objects/space/stage.svelte.ts`
- `src/lib/math/eval/code.ts`, `src/lib/examples/index.ts`, `src/lib/plugins/registry.ts`, `src/lib/plugins/types.ts`
- `src/lib/ui/diagram-import.ts`, `src/lib/ui/clipboard.ts`, `src/lib/ui/commands.ts`, `src/lib/ui/Settings.svelte`
- `scripts/offline/plugin.ts`, `scripts/offline/worker.js`

**External Platform Constraints Verified via Web Search:**
- Tauri 2 / WiX MSI numeric-only version constraint (`Major.Minor.Patch[.Build]`; rejects alphanumeric prerelease suffixes like `-beta.3`) — Tauri docs & WiX issue trackers (`tauri.app`, `github.com/tauri-apps/tauri`)
- WebKit / Safari ITP 7-day script-writable storage eviction vs Home Screen PWA exemption & `navigator.storage.persist()` quota behavior (`webkit.org`, WebKit Tracking Prevention docs)
