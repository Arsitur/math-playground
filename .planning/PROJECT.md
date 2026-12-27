# Math Playground

## What This Is

Math Playground is a free, MIT-licensed, local-first infinite math whiteboard — blending Figma/GoodNotes fluency with live reactive mathematics. Every equation on the canvas actually executes: drag a number like `dx`, and curves, integrals, matrices, 3D WebGL surfaces, tables, and neural networks update immediately. It runs as an offline-first web app/PWA, a cross-platform Tauri 2 desktop app (Windows, macOS, Linux), and on iPads with Apple Pencil via QR pairing and LAN Wi-Fi sync.

## Core Value

Write math naturally on an infinite canvas — by hand, keyboard, or `Ctrl+V` from AI agents — and watch every connected idea stay live, honest, and reliably saved across PC and iPad without mandatory accounts or cloud servers.

## Current State

- **Latest release:** `v0.1.0-beta.3` (commit `9234572`, 2026-12-27)
- **Scale:** 580 files in `src/`, 3 Rust files in `src-tauri/src/`, 132 Vitest unit test files (4,911 passing tests), 12 Playwright E2E specs
- **Codebase map:** Complete in `.planning/codebase/` (stamped `9234572`)
- **Primary pain points surfaced by codebase audit:** See `.planning/codebase/CONCERNS.md` — notably LAN sync duplication/resurrection bugs, LAN HTTP security boundaries, regex SVG sanitizer gaps, 2.56 MB main bundle with eager SW precaching of 240 chunks, version drift (`0.1.0-beta.3` vs `0.1.2`), zero Rust unit tests, and monolithic files (`Settings.svelte`, `typist.ts`, `input.ts`, `diagram-import.ts`).

## Requirements

### Validated

- ✓ Infinite reactive canvas with 11 object kinds (`note`, `ink`, `shape`, `image`, `idea`, `plane`, `space`, `maps`, `table`, `cells`, `net`) plus `thread` provenance links — existing
- ✓ Pure-TS math engine (`src/lib/math/`, zero DOM) with custom lexer/parser, incremental `World`, dual interpreter/compiled evaluator, complex/linalg/calculus numerics, exact CAS, claim checker, and tiny neural net trainer — existing
- ✓ 44 built-in interactive examples across 6 shelves (`Start here`, `Calculus`, `Linear Algebra`, `Waves`, `Chance`, `Learning`) with ephemeral `sandbox` mode and `Save copy` / `Board ↔ Examples` transfers — existing
- ✓ Local-first IndexedDB storage (`BrowserVault`), chunked event-sourced undo/redo + time-travel (`Log`), `localStorage` rescue journal, `BroadcastChannel` multi-tab merge — existing
- ✓ Cross-platform Tauri 2 desktop app with automatic disk mirroring to `Documents/Math Playground` and Web File System Access API backup folder — existing
- ✓ Smart `Ctrl+V` / drop diagram importer (`math-playground/diagram` JSON, exported board JSON, SVG at 2× PNG, lazy Mermaid at 2× PNG) — existing
- ✓ Fault-isolated plugin API (`window.MathPlayground`, `registerPlugin`, commands, paste importers, example shelves) — existing
- ✓ Claude/Codex-style Settings modal (`General`, `Appearance`, `Canvas & toolbar`, `Shortcuts`, `Save & iPad`, `Plugins`) with auto-save feedback, custom colors/presets, drag-to-reorder toolbar colors (`1–10`), per-tool visibility toggles, AI prompt copy card, and Mac/iPad-aware shortcuts — existing
- ✓ iPad touch/Apple Pencil ergonomics (1-finger pan + 2-finger zoom from second 0, palm-filtered 2/3-finger undo/redo & pinch, full-fidelity thin pen strokes & zoomed-out scribbles, minimal iPad UI, browser Fullscreen button) — existing
- ✓ Built-in desktop LAN HTTP server (`0.0.0.0:5180–5195`) serving static app assets + `/api/sync/*` endpoints with offline QR pairing — existing

### Active (v1.0 Milestone Goals)

- [ ] **Sync Reliability & Security Hardening (P0):** Fix duplicate-board creation on sync pull, add deletion tombstones and conflict handling, emit `sync-updated` on `DELETE`, return `413` instead of truncating bodies > 30 MiB, fix offline LAN IP detection and `.tmp` write race, restrict CORS, add per-session pairing token auth, harden Tauri IPC `dir` state & CSP, and add Rust unit tests + full sync round-trip tests.
- [ ] **Security, Bundle & Engineering Quality (P1):** Replace regex `sanitizeSvg()` with a DOM allowlist sanitizer + size caps, fix version drift via single source of truth (respecting WiX MSI numeric constraint), eliminate `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings (split `registerExampleShelf`, lazy-load `Settings`/`qrcode`), switch SW precaching to core-only + runtime cache for Mermaid/`three`, and expand CI (`cargo test`, Playwright E2E, WebKit smoke).
- [ ] **Architecture & UI Craft Polish (P1/P2):** Decompose monolithic hot spots (`Settings.svelte`, `diagram-import.ts`, `input.ts`), run dedicated `impeccable` UI audit/polish across desktop + iPad viewports, add spatial indexing + zoom-independent ink coordinate precision in `InkLayer`/`builder.ts`, and switch `Writer.make()` cache eviction to LRU.
- [ ] **Community Plugin Ecosystem v1 (P1):** Harden plugin API (async `setup()` error boundary, runtime `command.run`/`importer.import` isolation, explicit trust-boundary docs), add plugin manifest/schema validation, discoverable starter plugin templates, and plugin-friendly UI hooks.
- [ ] **Handwriting Lasso → AI Diagram Conversion (P2):** Let users lasso-select handwritten strokes/sketches on iPad or PC and convert them into editable `math-playground/diagram` JSON, LaTeX, or Mermaid using a pluggable local/BYO-key converter (zero mandatory cloud).
- [ ] **Native iPadOS App Groundwork (P2):** Prepare Tauri 2 iOS/iPadOS build configuration, native `UIPencilInteraction` Apple Pencil double-tap bridge (Pen ↔ Eraser), full-screen native chrome, and native filesystem / iCloud Drive folder sync design.
- [ ] **Advanced Math Visualizations, Export & Organization (P2):** WebGL2 GPU complex domain coloring shaders, optional Web Audio sonification for Fourier/waves, printable PDF worksheet export, and optional minimalist board categories/tags.

### Out of Scope

- **Paid SaaS cloud backend / user accounts / subscriptions** — Math Playground is MIT open-source and strictly local-first; users own their data.
- **Real-time Google-Docs-style multiplayer server for v1.0** — Adds central infrastructure burden; local PC ↔ iPad LAN sync solves the core multi-device study workflow first.
- **Mandatory external AI API keys or telemetry** — AI features (diagram paste, optional lasso conversion) must work BYO-key, local, or via copy-paste prompt with zero lock-in.
- **Breaking existing `.board.json` v1 files** — Any schema evolution must keep backward-compatible migrations in `MIGRATIONS`.

## Constraints

- **License:** MIT (public open-source community repo at `https://github.com/Arsitur/math-playground`).
- **Local-first:** Must work offline in browser and desktop with zero mandatory backend or API keys.
- **Desktop packaging:** `src-tauri/tauri.conf.json` version MUST stay strictly numeric (`0.1.2`, `0.2.0`, …) because WiX MSI rejects non-numeric prerelease suffixes like `-beta.3`; SemVer tags live in `package.json`, `Cargo.toml`, `APP_VERSION`, and git tags.
- **Git identity:** All commits must use noreply identity `Arsitur <65012562+Arsitur@users.noreply.github.com>` — never expose personal email.
- **Performance:** Maintain smooth 60fps interaction on desktop and iPad WebKit (mindful of iPad canvas memory caps and ~8–16 WebGL context limit).
- **Pure math kernel:** `src/lib/math/` must stay DOM-free and Svelte-free for fast Node testing.
- **Plain HTTP iPad compatibility:** Features used on LAN-paired iPads must handle non-secure-context limitations (`crypto.randomUUID`, Web Crypto, `navigator.clipboard`).

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Use Tauri 2 for desktop wrapper | Tiny installers (~5–6 MB), native OS FS mirroring, pure Rust LAN HTTP sync server with zero extra deps | ✓ Good (shipped in `beta.1..3`) |
| Keep `tauri.conf.json` version numeric | WiX MSI bundler rejects SemVer prerelease suffixes like `0.1.0-beta.1` | ✓ Good (automated release builds green) |
| MIT License + community plugin API | Open-source study tool, easy for others to inspect, modify, and contribute | ✓ Good |
| Examples open in ephemeral `sandbox` mode | Exploring/tweaking built-in examples should never clutter user `Boards` | ✓ Good (shipped in `beta.3`) |
| Pure local-first LAN sync over cloud SaaS | Zero server cost, total privacy, works offline on home Wi-Fi | ⚠️ Needs P0 hardening (dedupe, tombstones, pairing token, CORS) |
| Defer native iPadOS App Store build past `beta.3` | Validate iPad Chrome/Safari workflows first before Apple signing/Xcode overhead | — Pending (planned in v1.0 milestone) |
| Keep boards flat before optional categories | Avoid UI clutter while small; add optional lightweight tags/categories in v1.0 | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-27 after initialization*
