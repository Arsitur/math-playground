---
phase: 02-security-bundle-splitting-version-hygiene-ci-expansion
plan: 02-03
subsystem: ci-e2e-verification
tags: [ci, github-actions, playwright, webkit, chromium, cargo-test, xss]
requires: [02-01, 02-02]
provides:
  - Split Playwright projects (`chromium` and `webkit-smoke`) in `playwright.config.ts`
  - Dedicated WebKit smoke suite (`tests/e2e/webkit-smoke.spec.ts`) covering boot/CSP, math eval, and hostile SVG XSS paste
  - Expanded `.github/workflows/ci.yml` enforcing version hygiene, zero `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, `cargo test`, Playwright Chromium E2E, and WebKit smoke
affects:
  - playwright.config.ts
  - tests/e2e/webkit-smoke.spec.ts
  - .github/workflows/ci.yml
tech-stack:
  added: []
  patterns:
    - Playwright project routing via `testIgnore` / `testMatch` with `chromium` kept as `projects[0]` for `tests/e2e/warm.ts`
    - Strict CI build gate using `set -o pipefail` + `grep -q '\[INEFFECTIVE_DYNAMIC_IMPORT\]'`
key-files:
  created:
    - tests/e2e/webkit-smoke.spec.ts
    - .planning/phases/02-security-bundle-splitting-version-hygiene-ci-expansion/02-03-SUMMARY.md
  modified:
    - playwright.config.ts
    - .github/workflows/ci.yml
key-decisions:
  - Kept `chromium` as `projects[0]` in `playwright.config.ts` so existing `tests/e2e/warm.ts` (`projects[0].use.baseURL`) continues working untouched.
  - Set `fetch-depth: 2` on `actions/checkout@v4` in the `web` CI job so `scripts/check-versions.mjs` can compare against `HEAD~1` when checking monotonic Tauri version hygiene.
  - Asserted `application[name="Board"]` and `navigation[name="Tools"]` roles in `webkit-smoke.spec.ts` instead of hardcoded empty-board copy so the smoke test stays resilient to copy updates.
  - Checked `pageerror` and CSP-specific console messages (`error`/`warning`) in `webkit-smoke.spec.ts` so headless browser graphics warnings do not produce false positives while any CSP violation fails immediately.
metrics:
  completed: "2026-12-27"
status: complete
commits: 0
notes: "Per orchestrator instruction, no git commit was run; orchestrator commits after verification."
---

# Phase 02 Plan 03: CI Expansion (`cargo test`, Playwright E2E, WebKit Smoke) Summary

Split Playwright into `chromium` and `webkit-smoke` projects, added `tests/e2e/webkit-smoke.spec.ts` covering clean boot/CSP, `2+3` evaluation, and hostile SVG paste sanitization, and expanded `.github/workflows/ci.yml` to enforce version hygiene, zero `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, `cargo test`, full Chromium E2E, and WebKit smoke on `main`, `v*` tags, and PRs.

## Changes Made

- **`playwright.config.ts`**:
  - Imported `devices` from `@playwright/test`.
  - Added `chromium` project (`devices['Desktop Chrome']`, `viewport: { width: 1440, height: 900 }`, `testIgnore: /webkit-smoke\.spec\.ts/`).
  - Added `webkit-smoke` project (`devices['Desktop Safari']`, `viewport: { width: 1280, height: 820 }`, `testMatch: /webkit-smoke\.spec\.ts/`).
- **`tests/e2e/webkit-smoke.spec.ts`**:
  - Boots the app and asserts `Board` application and `Tools` navigation roles are visible with zero `pageerror` and zero CSP console errors/warnings.
  - Creates a math note (`m`, click `(400, 300)`, type `2+3`, `Escape` x2) and asserts `[data-type="note"]` contains `5`.
  - Dispatches a clipboard `paste` event with `<svg onload="window.__xss=1"><foreignObject><script>window.__xss=2</script></foreignObject><rect width="20" height="20"/></svg>`, asserts `[data-type="image"]` becomes visible, waits 100 ms for any deferred payload, and asserts `window.__xss` is `undefined`.
- **`.github/workflows/ci.yml`**:
  - Triggered on `push` (`branches: [main]`, `tags: ['v*']`) and `pull_request`.
  - `web` job (`ubuntu-latest`): `actions/checkout@v4` (`fetch-depth: 2`), `npm run check:versions`, `npm run check`, `npm test`, and `npm run build` piped with `set -o pipefail` failing if `[INEFFECTIVE_DYNAMIC_IMPORT]` appears.
  - `desktop-check` job (`windows-latest`): runs `cargo test --manifest-path src-tauri/Cargo.toml` before `cargo check --manifest-path src-tauri/Cargo.toml`.
  - `e2e` job (`ubuntu-latest`): `npx playwright install --with-deps chromium webkit`, `npx playwright test --project=chromium`, and `npx playwright test --project=webkit-smoke`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Replaced outdated empty-board hint text assertion in `webkit-smoke.spec.ts`**
- **Found during:** Verification of `webkit-smoke.spec.ts` logic on Chromium
- **Issue:** The initial boot test asserted `getByText('Double-click anywhere and write')`, which no longer exists on the empty board (copy is now `"Write, sketch, or paste an AI diagram with Ctrl+V"`).
- **Fix:** Switched the boot check to `getByRole('application', { name: 'Board' })` and `getByRole('navigation', { name: 'Tools' })`. Re-ran against Chromium: `3 passed (24.8s)`.
- **Files modified:** `tests/e2e/webkit-smoke.spec.ts`

## Verification Results

- `npm run check:versions` → **PASSED** (`Versions OK: app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__`)
- `npm run check` → **PASSED** (`svelte-check found 0 errors and 0 warnings`)
- `npm test` → **PASSED** (`Test Files 137 passed (137)`, `Tests 4970 passed (4970)`, `45.41s`)
- `npm run build` → **PASSED** (`built in 5.02s`, `0` `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings; existing non-blocking Vite chunk-size warning above `2500 kB` remains for `index-Dxm-0J6_.js` `2,589.89 kB` and lazy `mermaid-CGQZGelJ.js` `2,536.67 kB`)
- `cargo test --manifest-path src-tauri/Cargo.toml` → **PASSED** (`18 passed; 0 failed; 0 ignored` in `0.11s`)
- `npx playwright test tests/e2e/offline.spec.ts --project=chromium` → **PASSED** (`2 passed (44.5s)`)
- `npx playwright test --project=webkit-smoke` → **SKIPPED / BINARY MISSING** (`Executable doesn't exist at C:\Users\Artur\AppData\Local\ms-playwright\webkit-2388\Playwright.exe`; only older `webkit-2227` is cached locally). CI installs the matching Chromium and WebKit binaries via `npx playwright install --with-deps chromium webkit`.
- Spec logic verification of `tests/e2e/webkit-smoke.spec.ts` on Chromium (via scratch Playwright config outside the repo) → **PASSED** (`3 passed (24.8s)`)

## Out-of-Scope Notes

- `tests/e2e/board.spec.ts` still contains `getByText('Double-click anywhere and write')` (lines 6 and 10) from before the empty-board copy update; left untouched because `board.spec.ts` is outside Plan 02-03 ownership boundaries.

## Self-Check: PASSED

- Only `playwright.config.ts`, `tests/e2e/webkit-smoke.spec.ts`, `.github/workflows/ci.yml`, and `02-03-SUMMARY.md` were created/edited for this plan.
- No changes made to `src/`, `src-tauri/`, `scripts/`, or `package.json`.
- No `git commit` was executed (left for orchestrator).
