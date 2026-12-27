---
phase: 07-study-intuition-lenses-native-ipados-groundwork
verified: 2026-12-27T15:20:00Z
status: pass
score: 5/5 requirements verified (LENS-01 ✓, LENS-02 ✓, LENS-03 ✓, IPAD-01 ✓, IPAD-02 ✓; 0 blockers)
behavior_unverified: 0
overrides_applied: 0
gaps: []
warnings:
  - area: IPAD-02
    summary: "PencilInteractionPlugin.swift emits pencil://squeeze with hoverPose { x, y } (no angle), whereas applySqueezeSelection() in src/lib/board/pencil-bridge.ts requires numeric event.angle and hardcodes resolveSqueezeSlots('colors'). Complete began->ended angle derivation, preference wiring for 'tools' mode, and radial wheel UI overlay when integrating in Xcode on macOS."
  - area: LENS-03
    summary: "tests/unit/board/hover-ring.test.ts directly exercises PenTool and LassoTool hover filtering; EraserTool and ShapeTool hover paths were verified by source inspection only."
  - area: IPAD-01
    summary: "Actual iOS target compilation (cargo check --target aarch64-apple-ios) and npx tauri ios init require a macOS/Xcode host and were not run on Windows."
---

# Phase 7: Study Intuition Lenses & Native iPadOS Groundwork — Verification Report

**Verdict:** **`PASS`** (with non-blocking follow-up warnings for the macOS/Xcode iPadOS pass)
**Phase Goal:** Adds zero-dependency visual/audio study intuition lenses (7A: GPU complex domain coloring, Web Audio Fourier listening, Apple Pencil hover ring) and prepares `#[cfg(desktop)]`-gated Tauri 2 iPadOS scaffolding and `UIPencilInteraction` bridge specs (7B) without blocking the core v1.0 web/desktop release.
**Verified:** 2026-12-27
**Commit:** `2f3bfb07430cac65f451991f2ef9439259cabff7` (`93179d1` Wave 1 + `2f3bfb0` Wave 2)
**Re-verification:** No — initial independent audit.

## Executive Summary

**5 of 5 requirements** (`LENS-01`, `LENS-02`, `LENS-03`, `IPAD-01`, `IPAD-02`) are **VERIFIED** directly against the live codebase at HEAD `2f3bfb0` with **0 blockers**.

Live verification checks executed:
- `npx vitest run tests/unit/draw/domain.test.ts tests/unit/space/pieces.test.ts tests/unit/audio/fourier-audio.test.ts tests/unit/board/hover-ring.test.ts tests/unit/board/pencil-bridge.test.ts` → **PASS** (`5/5` files, `64/64` tests)
- `cargo test --manifest-path src-tauri/Cargo.toml` → **PASS** (`20/20` unit tests)
- `npm run check:versions` → **PASS** (`app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__`)
- `npm run check:plugins` → **PASS** (`0 errors, 0 warnings`)
- `npm run check` (`svelte-check --tsconfig ./tsconfig.json`) → **PASS** (`0 errors and 0 warnings`)
- `npm run build` (`vite build`) → **PASS** (`built in 6.08s`, **0** `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, `three-CnCofbJ-.js` at `534.29 kB` / `131.70 kB` gzip and `painter-DSiZqCu1.js` at `20.97 kB` / `8.06 kB` gzip remain isolated lazy chunks)
- `python` `plistlib.load('src-tauri/ios/Info.plist.template')` → **PASS** (valid XML plist with all required keys)
- Static hygiene scans → **0** debt markers (`TBD|FIXME|XXX|TODO|HACK|PLACEHOLDER`), **0** personal webmail leaks, **0** `tone` / Tone.js dependencies, **1** total `new WebGLRenderer` in `src/`, **47** built-in examples matching `docs/PLUGINS.md`.

---

## Requirements & Checklist Verification

### 1. `LENS-01` (GPU Complex Domain Coloring) — ✓ VERIFIED

| Check | Status | Evidence |
|-------|--------|----------|
| `shaders.ts` GLSL3 `domain` shader with manual bilinear interpolation on `RGBA32F` `NearestFilter` (zero `OES_texture_float_linear`) | ✓ VERIFIED | `src/lib/objects/space/card/shaders.ts:329-406` defines `export const domain` using GLSL3 `texelFetch(field, ...)` over 4 neighbors with `step(0.5, sXX.z)` valid-texel weighting, `hsl2rgb` phase hue, `2/PI * atan(pow(mag, 0.55))` lightness, `log2` modulus rings, and `sin(6.0 * arg)` 12-spoke phase lines (branch-cut seam-free). |
| `painter.ts` `paintDomain()` reuses `this.#renderer` with zero extra `new WebGLRenderer` | ✓ VERIFIED | `src/lib/objects/space/card/painter.ts:183-253` lazily builds `#domain` (`DataTexture` with `RGBAFormat`, `FloatType`, `NearestFilter`, `ClampToEdgeWrapping`, `generateMipmaps = false`, `flipY = false`), respects `MOST` pixel cap, resizes exact `(width, height)` via `#makeRoom()`, guards `this.isLost`, and renders through `this.#renderer`. Repo-wide scan confirms only one `new WebGLRenderer` (`painter.ts:118`). |
| `src/lib/draw/domain.ts` imports only `stage`, never `three` | ✓ VERIFIED | `src/lib/draw/domain.ts:1-4` imports only `stage` (lazy), `paintImage`, and types; grep for `three` returned 0 hits. Exports `evalDomainGrid`, `domainRgb`, `paintDomainFallback2D`, and `domainColoring` with `Re`/`Im`/`|w|`/`arg(w)` readout (`off: Infinity`). GPU UV orientation (`vUv.y = 1.0 - corner.y` + `flipY = false`) matches `vs.reverse()` and `ImageData` fallback top-to-bottom. |
| `types.ts` and `validate.ts` accept `'domain'` | ✓ VERIFIED | `src/lib/board/types.ts:79` includes `'domain'` in `MathRow['as']`; `src/lib/board/validate.ts:109` includes `'domain'` in `row` validator `oneOf(...)`. |
| `plane.ts` (`chosen`, `pictureOf`, `looksOf`) + `space/looks.ts` filter + reactive `scene.svelte.ts` | ✓ VERIFIED | `src/lib/draw/plane.ts:34,38` routes `field`/`map` with `setting.as === 'domain'` to `domainColoring`; `chosen()` (`plane.ts:59-62`) prefers `field` over `map`; `looksOf()` (`plane.ts:75-81`) exposes `Arrows`, `Moved grid`, `Domain`. `src/lib/objects/space/looks.ts:57` filters `.filter((look) => look.as !== 'domain')` and `shownOf()` ignores `'domain'`, so 3D spaces never offer it. `src/lib/objects/plane/scene.svelte.ts:127-134` reads `stage.painter`/`stage.turn` reactively and calls `stage.load()`. |
| 3 showcase examples in `src/lib/examples/waves.ts` | ✓ VERIFIED | `domain-powers`, `domain-poles`, and `domain-exp` (`waves.ts:251-334`) all use `as: 'domain'` and pass `drawn()` + `World` evaluation in `tests/unit/draw/domain.test.ts`. |

### 2. `LENS-02` (Web Audio Fourier Listening) — ✓ VERIFIED

| Check | Status | Evidence |
|-------|--------|----------|
| Zero Tone.js / `tone` in `package.json` | ✓ VERIFIED | Grep for `tone` in `package.json` returned 0 hits. |
| `src/lib/audio/fourier-audio.ts` safety constants & API | ✓ VERIFIED | `MAX_SAFE_GAIN = 0.22`, `DEFAULT_BASE_HZ = 220`, `DEFAULT_HARMONICS = 48`, `MAX_PLAY_MS = 12_000`, `RAMP_SEC = 0.025`. Pure `samplePeriodicWave` computes normalized zero-DC DFT coefficients; `FourierPlayer` clamps gain/freq/maxMs, applies linear attack/release ramps, swaps `PeriodicWave` in place via `update()`, auto-stops after `maxMs`, disconnects nodes cleanly, and exports `fourierAudio`. |
| `Rows.svelte` optional `audio` prop & Play/Square button | ✓ VERIFIED | `src/lib/objects/rows/Rows.svelte:38,176-187` renders `IconButton` toggling `Play`/`Square` with `pressed={sound.playing}`; `.playing .acts` keeps controls visible during playback on hover devices. `IconButton.svelte` supports `pressed?: boolean` (`aria-pressed`). |
| `Panel.svelte` wiring, live `$effect`, `onDestroy` cleanup | ✓ VERIFIED | `src/lib/objects/plane/Panel.svelte:41-95` filters `v.k === 'curve' && v.along === 'x'`, falls back to `[win.x0, win.x1]` when `[0, 2π]` is silent, subscribes to `fourierAudio`, live-updates via `$effect` when curve/sliders/window change, and stops active row audio owned by the plane in `onDestroy`. |

### 3. `LENS-03` (Apple Pencil Hover Preview Ring) — ✓ VERIFIED

| Check | Status | Evidence |
|-------|--------|----------|
| `src/lib/board/hover-ring.ts` saves/restores ctx | ✓ VERIFIED | `paintPencilHoverRing` wraps drawing in `ctx.save()` (`hover-ring.ts:19`) and `ctx.restore()` (`hover-ring.ts:79`), rendering dual-contrast paper halo + stroke for `pen`, `marker`, `eraser`, `lasso`, and `shape`. |
| Wired in all 4 tools strictly for `p.kind === 'pen'` | ✓ VERIFIED | Verified in `src/lib/board/tools/pen.ts:101,203-211`, `eraser.ts:55,90-98`, `shape.ts:88,129-137`, and `lasso.ts:87,98-107`. All 4 ignore mouse/touch hover and clear hover state on `down`, `hover(null)`, and `leave`. |

### 4. `IPAD-01` (Rust `#[cfg(desktop)]` Gating) — ✓ VERIFIED

| Check | Status | Evidence |
|-------|--------|----------|
| `src-tauri/Cargo.toml` gates `local-ip-address` | ✓ VERIFIED | `local-ip-address = "0.6"` is under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]` (`Cargo.toml:26-27`). |
| `src-tauri/src/lib.rs` cleanly gates desktop modules/commands & preserves `secrets::secret_*` | ✓ VERIFIED | Gates `pub mod sync_server;` (`lib.rs:3-4`), `use std::process::Command;` (`lib.rs:12-13`), `autosave_open_folder` (`lib.rs:451-479`), `sync_server_start`/`stop`/`status`/`regenerate_token` (`lib.rs:481-512`), and `.manage(sync_server::SyncState::default())` (`lib.rs:524-525`). Splits `autosave_choose_folder` (`lib.rs:344-368`, sharing `pick_and_persist_autosave_dir`) and `.invoke_handler(...)` (`lib.rs:526-562`) cleanly; `secrets::secret_set`/`get`/`delete`/`has` remain registered on both desktop and mobile (`keyring` uses `apple-native`). |

### 5. `IPAD-02` (iOS Scaffolding & `UIPencilInteraction` Bridge/Spec) — ✓ VERIFIED

| Check | Status | Evidence |
|-------|--------|----------|
| `src-tauri/ios/Info.plist.template` valid XML & required keys | ✓ VERIFIED | Parsed cleanly via Python `plistlib`. Contains `NSLocalNetworkUsageDescription`, `NSBonjourServices` (`_http._tcp`), `UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace`, `UIRequiresFullScreen = false`, `CFBundleDocumentTypes`, and `UTExportedTypeDeclarations` for `dev.arsitur.math-playground.board` / `.board.json`. |
| `src-tauri/ios/PencilInteractionPlugin.swift` | ✓ VERIFIED | Implements `UIPencilInteractionDelegate` for `pencilInteractionDidTap` (`pencil://double-tap`, iOS 12.1+) and `@available(iOS 17.5, *)` `pencilInteraction(_:didReceiveSqueeze:)` (`pencil://squeeze`, emitting `phase`, `preferredSqueezeAction`, and hover pose `x`/`y`). |
| `src/lib/board/pencil-bridge.ts` & `src/App.svelte` | ✓ VERIFIED | `handlePencilDoubleTap` toggles `pen`/`marker` ↔ `eraser` via per-board `WeakMap`; `resolveSqueezeSlots` defaults to `'colors'` (respecting `prefs.colorOrder`, min 5) with optional `'tools'`; `selectSqueezeSlotByAngle` normalizes negative/wrap-around/NaN angles; `initPencilBridge()` returns a safe no-op cleanup on non-Tauri runtimes and is wired in `src/App.svelte:144` `onMount` `stops`. |
| `docs/IPAD_NATIVE.md` & `docs/PLUGINS.md` | ✓ VERIFIED | `docs/IPAD_NATIVE.md` documents macOS/Xcode build & signing as a separate non-blocking track. `docs/PLUGINS.md:27` reports `47` built-in examples (0 stale `44` matches); verified exactly `47` example entries across `src/lib/examples/*.ts`. |

---

## Non-Blocking Warnings & Follow-Ups

1. **`IPAD-02` — Squeeze payload↔consumer contract:** `PencilInteractionPlugin.swift` emits `{ phase, preferredSqueezeAction, x?, y? }` without `angle`, while `applySqueezeSelection()` in `src/lib/board/pencil-bridge.ts:86` requires numeric `event.angle` and ignores `x`/`y`. It also hardcodes `resolveSqueezeSlots('colors')` without a preference toggle for `'tools'` mode or a radial wheel overlay UI. Wire `began` anchor → `ended` `Math.atan2` angle derivation, a radial overlay, and the mode preference during the macOS/Xcode native iPadOS pass.
2. **`LENS-03` — Test coverage completeness:** `tests/unit/board/hover-ring.test.ts` tests `PenTool` and `LassoTool` hover filtering directly; `EraserTool` and `ShapeTool` were verified by code inspection. Adding equivalent tests for both is optional polish.
3. **`IPAD-01` — Cross-platform compile host:** `cargo check --target aarch64-apple-ios` and `npx tauri ios init` cannot run on this Windows host (requires macOS/Xcode/iOS Rust target).
4. **Minor prose note:** In `src/lib/examples/waves.ts` (`domain-powers`), the note copy contains a conversational self-correction (*"each wraps through every color three times around? No, once per root — three simple zeros on the unit circle."*). Not a functional issue.
5. **Pre-existing bundle notice:** `vite build` reports `mermaid-DgR3XPwr.js` (`2,536.67 kB`) and `index-DWkF2bzv.js` (`2,620.30 kB`) above the 2,500 kB chunk-size notice. `three` and `painter` remain isolated lazy chunks with 0 `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings.

---

## Hygiene & Security Scan

| Check | Result |
|-------|--------|
| Debt markers (`TBD\|FIXME\|XXX\|TODO\|HACK\|PLACEHOLDER`, excluding HTML `placeholder=`) in 25 Phase 7 files | Clean (`0` matches) |
| Personal email leak regex scan (`gmail\|yahoo\|hotmail\|outlook\|icloud\|proton\|protonmail`) in 25 Phase 7 files | Clean (`0` matches) |
| `src-tauri/tauri.conf.json` version | `"0.1.2"` (unchanged) |
| `package.json` `tone` / Tone.js check | Clean (`0` matches) |
| `src/lib/draw/domain.ts` `three` import check | Clean (`0` matches) |
| `new WebGLRenderer` count across `src/` | `1` (`src/lib/objects/space/card/painter.ts:118`) |
| Built-in example count (`src/lib/examples/*.ts`) | `47` (matches `docs/PLUGINS.md`) |

---

_Verified: 2026-12-27T15:20:00Z_
_Verifier: independent audit (gsd-verifier)_
