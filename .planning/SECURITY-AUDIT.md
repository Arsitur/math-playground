# Release Security Audit (`origin/main..HEAD`, 47 commits)

**Verdict:** `OPEN_THREATS` (2 High blocking findings to resolve before pushing to `origin`)
**ASVS Level:** 1 (`block_on: high`)

## Blocking Findings

1. **`LEAK-01` (High) — Personal `@gmail.com` in unpushed history:** Added in commit `2fff3ae` (`.planning/phases/01-.../01-VERIFICATION.md`), scrubbed in `ecf3c13`. Rewrite `origin/main..HEAD` (or exclude `.planning/` / filter-repo) before pushing to GitHub.
2. **`SYNC-01` (High) — Unauthenticated 50 MiB pre-auth body read in `read_request()`:** `src-tauri/src/sync_server.rs` reads up to `MAX_BODY_BYTES` before checking method/path/`X-Sync-Token`. Parse headers first, check route/auth before reading bodies, and apply per-route body caps.

## Non-Blocking Hardening Findings

- **`SYNC-02` (Medium):** Non-cryptographic FNV-1a pairing code + global rate limiter.
- **`SYNC-03` (Medium, architectural):** Plaintext HTTP on LAN; SSE uses `?token=`. Document trusted-LAN usage.
- **`SYNC-04` (Low):** Check base64 encoded length before decoding in `extract_inline_data_pictures_to_store()`.
- **`SYNC-05` (Low):** Reject duplicate `Content-Length` headers and non-empty `Transfer-Encoding`.
- **`FW-01` (Low):** Use full `%SystemRoot%\System32\...` paths for `powershell.exe` / `netsh.exe` in Windows firewall helper and handle dynamic ports `5180-5195`.
- **`IMP-01` (Medium):** Pass `isEvalSupported: false` to `pdfjs.getDocument()` in `src/lib/import/goodnotes.ts`.
- **`IMP-02` (Low):** Validate hex color in `withBackground()` (`src/lib/ui/diagram/sanitize-svg.ts`).
- **`LEAK-02` (Low):** Replace hardcoded `192.168.1.7:5180` in `src-tauri/src/sync_server.rs` test with `192.0.2.10:5180`.
- **`LEAK-03` (Low):** Replace local user paths in tracked scripts/tests/docs (`scripts/ensure-desktop-shortcut.ps1`, `tests/unit/writing/automath.test.ts`, `.planning/`).

## Verified Controls (PASS)

- Constant-time `X-Sync-Token` auth (`subtle::ConstantTimeEq`) across protected `/api/sync/*` routes.
- Strict `Origin` validation + exact Tauri-only CORS allowlist; zero wildcard CORS.
- `ApprovedDir` IPC sandboxing, `safe_id`, 32-hex picture hash allowlist (no SVG), `#[cfg(desktop)]` gating.
- Static hardcoded PowerShell/netsh strings in Windows firewall helper (zero injection, `CREATE_NO_WINDOW`).
- `DOMPurify` SVG allowlist, strict Mermaid mode, safe `fromDataAddress` MIME allowlist.
- OS `keyring` credential storage with strict provider allowlist; Tauri CSP enabled.
- All 47/47 new commits authored by `Arsitur <65012562+Arsitur@users.noreply.github.com>`.
- Zero real API keys or private philosophy notes found in tracked files.
