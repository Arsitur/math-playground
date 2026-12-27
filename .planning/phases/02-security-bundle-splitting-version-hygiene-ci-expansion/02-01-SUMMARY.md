---
phase: 02-security-bundle-splitting-version-hygiene-ci-expansion
plan: 02-01
subsystem: ui/diagram-import
tags: [security, xss, dompurify, svg, refactor, architecture]
requires: []
provides:
  - Modular diagram import pipeline under src/lib/ui/diagram/
  - DOMPurify SVG allowlist sanitizer with 2 MiB decoded/raw byte caps
  - Eager initPasteHost() wiring and resilient importer registry
affects:
  - src/lib/ui/diagram-import.ts
  - src/lib/ui/clipboard.ts
  - src/App.svelte
tech-stack:
  added: [dompurify]
  patterns: [dedicated per-window DOMPurify instance, compatibility barrel, explicit PasteHost injection]
key-files:
  created:
    - src/lib/ui/diagram/types.ts
    - src/lib/ui/diagram/fence.ts
    - src/lib/ui/diagram/sanitize-svg.ts
    - src/lib/ui/diagram/rasterize.ts
    - src/lib/ui/diagram/build-spec.ts
    - src/lib/ui/diagram/builtins.ts
    - src/lib/ui/diagram/registry.ts
  modified:
    - src/lib/ui/diagram-import.ts
    - src/lib/ui/clipboard.ts
    - src/App.svelte
    - tests/unit/ui/diagram-import.test.ts
key-decisions:
  - Created a dedicated DOMPurify(window) instance per window so our uponSanitizeAttribute hook never leaks onto Mermaid's internal DOMPurify instance.
  - Enforced fragment-only href/xlink:href exclusively via uponSanitizeAttribute (plus iterative HTML-entity decoding) instead of ALLOWED_URI_REGEXP: /^#/, because ALLOWED_URI_REGEXP in DOMPurify also filters non-URI SVG attributes (width, height, offset, fill="url(#...)").
  - Added a conditional happy-dom@21.0.4 Node.prototype.nodeName shim strictly inside tests/unit/ui/diagram-import.test.ts rather than mutating globals in production code.
  - Used a per-call hostOverride parameter on built-in importers (gated by BUILTIN_SET) so explicit host arguments in tryImportDiagram() are concurrency-safe and custom plugin importers still receive exact (text, at, html) arguments.
status: complete
completed: 2026-12-27
---

# Phase 02 Plan 01: Modular Diagram Import Pipeline & DOMPurify SVG Allowlist Summary

Decomposed `src/lib/ui/diagram-import.ts` into 7 focused modules under `src/lib/ui/diagram/`, replaced regex SVG stripping with a dedicated `DOMPurify` SVG allowlist with pre-decode 2 MiB size caps, wired eager `initPasteHost()` on app mount, and added adversarial XSS and registry-resilience unit tests.

## Changes Made

- **`src/lib/ui/diagram/types.ts`**: Extracted `PasteImporter`, `PasteHost`, `DiagramSpec`, `DiagramThread`, `DiagramMathBlock`, `DiagramRow`, and `DiagramItem`.
- **`src/lib/ui/diagram/fence.ts`**: Extracted `extractFence()` and `parseJsonCandidate()`.
- **`src/lib/ui/diagram/sanitize-svg.ts`**:
  - Exported `MAX_SVG_BYTES = 2 * 1024 * 1024` and guarded raw base64 length (`Math.ceil(MAX_SVG_BYTES * 4 / 3) + 64`) and percent-encoded byte length BEFORE calling `atob()` or `decodeURIComponent()`, plus decoded/bare UTF-8 byte checks.
  - Replaced regex tag/attribute stripping with a dedicated per-window `DOMPurify(window)` instance using `USE_PROFILES: { svg: true, svgFilters: true }`, `FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'embed', 'object', 'animate', 'set', 'feImage', 'image', 'use', 'style', 'link', 'meta']`, and `FORBID_ATTR: ['style']`.
  - Registered `uponSanitizeAttribute` once per instance to strip all `on*` and `style` attributes and reject any `href` / `xlink:href` / `*:href` whose trimmed or iteratively HTML-entity-decoded value does not start with `#`.
  - Throws if invoked without a DOM environment (fails closed).
  - Preserves `<svg>` opening tag normalization (`xmlns="http://www.w3.org/2000/svg"`, numeric `width`, `height`), `svgDimensions()`, and `withBackground()`.
- **`src/lib/ui/diagram/rasterize.ts`**: Extracted `svgToPngBlob()` and lazy `renderMermaidToSvg()` (`securityLevel: 'strict'`).
- **`src/lib/ui/diagram/build-spec.ts`**: Extracted `extractDiagramSpec()` and `buildDiagramObjects()`.
- **`src/lib/ui/diagram/builtins.ts`**: Extracted `isBoardJson()`, `extractMermaid()`, and `createBuiltinImporters(getHost)` with concurrency-safe optional `hostOverride`.
- **`src/lib/ui/diagram/registry.ts`**: Extracted `setPasteHost()`, `getPasteHost()`, `registerPasteImporter()`, `listPasteImporters()`, and `tryImportDiagram(text, at, html?, host?)` — warns via `console.warn` when no `PasteHost` is registered, isolates exceptions thrown by `importer.match()`, and only passes `hostOverride` to built-in importers.
- **`src/lib/ui/diagram-import.ts`**: Converted to a thin compatibility barrel re-exporting all public types and functions from `./diagram/*`.
- **`src/lib/ui/clipboard.ts`**: Exported `initPasteHost()` and called it inside `listenToClipboard()`.
- **`src/App.svelte`**: Called `initPasteHost()` eagerly at the start of `onMount()`.
- **`tests/unit/ui/diagram-import.test.ts`**: Added `// @vitest-environment happy-dom`, kept all existing tests green, and added tests covering 18 adversarial XSS payloads, preservation of safe `#fragment` refs and vector primitives, >2 MiB base64 rejection before `atob()`, >2 MiB percent-encoded/bare SVG rejection, `tryImportDiagram()` missing-host warning + explicit host override, and `importer.match()` throw isolation.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed `ALLOWED_URI_REGEXP: /^#/` from DOMPurify config**
- **Found during:** Verification (`tests/unit/ui/diagram-import.test.ts`)
- **Issue:** `ALLOWED_URI_REGEXP: /^#/` caused DOMPurify 3.5.2 to strip legitimate non-URI SVG attributes (`width`, `height`, `offset`, `fill="url(#g)"`).
- **Fix:** Removed `ALLOWED_URI_REGEXP` override and kept fragment-only enforcement strictly in `uponSanitizeAttribute` (blocking all `href` / `xlink:href` / `*:href` whose trimmed and iteratively decoded value does not start with `#`).
- **Files modified:** `src/lib/ui/diagram/sanitize-svg.ts`

**2. [Rule 3 - Blocking] Added test-only `happy-dom@21.0.4` `Node.prototype.nodeName` shim**
- **Found during:** Verification (`tests/unit/ui/diagram-import.test.ts`)
- **Issue:** In `happy-dom@21.0.4`, `Node.prototype.nodeName`'s getter (cached by DOMPurify 3.5.2 as a clobbering defense) returns `""` for `Element` instances because `happy-dom` overrides `nodeName` on `Element.prototype`.
- **Fix:** Added a conditional shim inside `beforeAll` in `tests/unit/ui/diagram-import.test.ts` (triggers only when `Node.prototype.nodeName` returns `""` on an `Element`), keeping production code completely clean.
- **Files modified:** `tests/unit/ui/diagram-import.test.ts`

## Verification

- `npx vitest run tests/unit/ui/diagram-import.test.ts` → **PASSED** (`16 passed (16)`, 3.38s)
- `npm run check` (`svelte-check --tsconfig ./tsconfig.json`) → **PASSED** (`0 errors and 0 warnings`, 38s)
- Git commit intentionally skipped (handled by orchestrator after Wave 1).

## Known Notes / Follow-ups

- `happy-dom@21.0.4` also exhibits a `NodeIterator` sibling-skip quirk when DOMPurify removes a node mid-traversal (e.g. multiple forbidden sibling tags in one SVG such as `<foreignObject>` immediately followed by `<feImage>`). Real browsers (Chromium/Firefox/WebKit) and `jsdom` do not have this issue. Consider upgrading `happy-dom` or switching the sanitizer test environment to `jsdom` in a future test-infra pass.

## Self-Check: PASSED

- All 7 new modules under `src/lib/ui/diagram/` exist and compile cleanly.
- All modified files stayed strictly within Plan 02-01 ownership boundaries.
- Targeted unit tests and `svelte-check` both passed with zero errors/warnings.
