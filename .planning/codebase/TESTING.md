---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
<!-- refreshed: 2026-12-27 -->
# Testing Patterns

**Analysis Date:** 2026-12-27

## Test Frameworks & Verification Tools

**Unit Runner:**
- **Vitest** `^5.1.2` configured in `vitest.config.ts`.
- Uses `@sveltejs/vite-plugin-svelte` so `.svelte.ts` modules containing Svelte 5 runes can be imported directly in unit tests.
- Environment: `node` (pure logic, board store, persistence, math engine, geometry, plugin registry, prefs).
- `include`: `['tests/unit/**/*.test.ts']`.
- `testTimeout`: `30_000` ms (accommodates property-based tests running hundreds of generated inputs).
- `maxWorkers`: `'50%'` (prevents CPU starvation so clock-budgeted math tests stay deterministic).

**Property-Based Testing:**
- **fast-check** `^5.0.1` used heavily across unit tests (102 matching lines in `tests/unit/`).

**E2E Runner:**
- **Playwright** `@playwright/test` `1.65.0` configured in `playwright.config.ts`.
- `testDir`: `'tests/e2e'`.
- `globalSetup`: `'./tests/e2e/warm.ts'` (opens Chromium once and waits for `window.playground?.board.loaded` so Vite compiles modules before parallel workers hit the server).
- `timeout`: `60_000` ms, `fullyParallel: true`, `workers: 4`, `reporter: [['list']]`.
- Viewport: `1440×900`, `baseURL`: `'http://localhost:5182'`.
- `webServer`: `'npx vite --port 5182 --strictPort'` with `reuseExistingServer: true` (isolated from dev/preview port `5180`).

**Type Checking & Native Verification:**
- **svelte-check** `^4.8.2` + **TypeScript** `^6.0.3` (`npm run check` runs `svelte-check --tsconfig ./tsconfig.json`).
- **Cargo** (`cargo check --manifest-path src-tauri/Cargo.toml`) validates the Tauri 2 / Rust wrapper (run in CI on `windows-latest`).

**Run Commands (`package.json`):**
```bash
npm run check                                   # TypeScript & Svelte typecheck
npm test                                        # Run all Vitest unit tests once
npm run test:watch                              # Vitest watch mode
npm run e2e                                     # Run Playwright E2E suite
npm run build                                   # Production Vite build (dist/)
cargo check --manifest-path src-tauri/Cargo.toml # Check Tauri/Rust backend
```

## Test File Organization

**Location:**
- Separate top-level `tests/` directory mirrored by domain under `tests/unit/` and feature under `tests/e2e/` (not co-located inside `src/`).

**Naming:**
- Unit test files: `*.test.ts` (132 files) plus shared local helper modules `*.ts` without `.test` suffix (12 files).
- E2E test files: `*.spec.ts` (12 files) plus `tests/e2e/desk.ts` (fixture/driver) and `tests/e2e/warm.ts` (globalSetup).

**Structure & Inventory:**
```text
tests/
├── unit/                    # 132 *.test.ts files (~1,415 it/test declarations), 12 helpers
│   ├── clock.test.ts        # Clock/deadline behavior
│   ├── format.test.ts       # Number formatting
│   ├── language.test.ts     # Executable spec mirroring docs/LANGUAGE.md (842 lines)
│   ├── board/ (21 tests)    # Store, log, persist, merge, sync, validate, autosave, camera, etc. (+ make.ts)
│   ├── cas/ (4 tests)       # Calculus, simplify, solve, random (+ check.ts, text.ts, value.ts)
│   ├── cells/ (7 tests)     # Matrix cell grid layout/products/texts (+ shown.ts)
│   ├── discover/ (4 tests)  # Judge, pattern, recognize, shrink
│   ├── draw/ (12 tests)     # Clip, colors, contour, fit, labels, patience, sample, shapes, sight, sketch
│   ├── eval/ (22 tests)     # Fast compiler parity, scopes, gradients, matrices, world (+ answers.ts, sheet.ts)
│   ├── maps/ (5 tests)      # Number lines layout/ranges/over/say
│   ├── net/ (1 test)        # Neural network math
│   ├── num/ (13 tests)      # Builtins, calculus, complex, limits, linalg, ops, shapes (+ helpers.ts)
│   ├── objects/ (1 test)    # Ink fidelity
│   ├── parse/ (8 tests)     # LaTeX/text parsing, print, roundtrip (+ say.ts, trees.ts)
│   ├── plane/ (1 test)      # Plane windowing
│   ├── plugins/ (1 test)    # Fault isolation & disposal
│   ├── space/ (11 tests)    # 3D model, lens, drape, flat, near, pieces, solid, touching, wheel
│   ├── table/ (4 tests)     # Cells, changes, settle, values
│   ├── theme/ (1 test)      # Prefs parsing & presets
│   ├── trail/ (6 tests)     # Branch, difference, ideas, path, time, way (+ kinds.ts)
│   ├── ui/ (2 tests)        # Diagram import, platform-aware shortcuts
│   └── writing/ (5 tests)   # Note docs, automath, answer, numbers (+ docs.ts)
└── e2e/                     # 12 *.spec.ts files (102 test declarations), 2 support files
    ├── desk.ts              # Desk driver & Playwright test fixture
    ├── warm.ts              # Global setup warming Vite server
    ├── board.spec.ts (16)
    ├── cells.spec.ts (6)
    ├── examples.spec.ts (7)
    ├── maps.spec.ts (7)
    ├── net.spec.ts (7)
    ├── offline.spec.ts (2)  # Serial build+preview test on port 5184 for service worker
    ├── plane.spec.ts (12)
    ├── slow.spec.ts (4)     # Deferred evaluation & progressive rendering UX
    ├── space.spec.ts (9)
    ├── table.spec.ts (6)
    ├── trail.spec.ts (9)
    └── writing.spec.ts (17)
```

## Unit Test Patterns

**Suite Organization:**
- Standard Vitest `describe` / `it` / `test` / `expect` imported directly from `'vitest'`.
- `tests/unit/language.test.ts` mirrors every table row of `docs/LANGUAGE.md` in order — changing language behavior starts by updating the doc row and matching test.
- `tests/unit/num/builtins.test.ts` asserts that every entry in `NAMES` (`src/lib/math/names.ts`) has an implementation and at least one verified test example.

**Headless Math Testing (`Sheet`):**
- Use `Sheet` from `tests/unit/eval/sheet.ts` to test language evaluation without mounting a board or DOM:

```ts
import { Sheet } from './eval/sheet';

const sheet = new Sheet('q = x^2', 'f(x) = x + q', 'F(a) = int_0^a q dx');
expect(sheet.number('f(3)')).toBe(12);
expect(sheet.ask('f(t)').parts[0].exact).toBe('t^{2}+t');
```
*(From `tests/unit/language.test.ts`)*

**Board Fixtures (`make.ts` & `MemoryVault`):**
- `tests/unit/board/make.ts` provides lightweight draft builders (`rect`, `idea`, `thread`, `note`, `plane`, `file`) and `knowKinds()` to register stub object kinds in Node without Svelte views.
- Use `MemoryVault` from `src/lib/board/vault.ts` (optionally subclassed as `TestVault` in `tests/unit/board/persist.test.ts`) to simulate IndexedDB persistence, write delays, and failures.

**In-Process Plugin & Registry Testing:**
- Test global registries directly and clean up inside the test body (`unregisterPlugin(id)` in `tests/unit/plugins/registry.test.ts`) so state does not leak between tests.

## Mocking & Timing Patterns

- **Minimal mocking:** unit tests prefer real pure modules, `MemoryVault`, and in-memory `BroadcastChannel` fakes (`Browser` helper in `tests/unit/board/persist.test.ts`) over heavy `vi.mock()` module replacement (39 `vi.*` calls total across all 132 unit test files; zero `vi.mock` module mocks).
- **Timers & clocks:** use `vi.useFakeTimers` (`toFake: ['Date']` or full timers) paired with `afterEach(() => void vi.useRealTimers())`, and spy on `performance.now` for deterministic deadline/patience testing (`tests/unit/clock.test.ts`, `tests/unit/board/latecomers.test.ts`, `tests/unit/board/mounter.test.ts`, `tests/unit/board/persist.test.ts`).
- **Globals:** stub browser globals (`navigator`, `requestAnimationFrame`) with `vi.stubGlobal(...)` and always restore with `vi.unstubAllGlobals()` in `afterEach` (`tests/unit/ui/keys-platform.test.ts`).
- **Console assertions:** silence expected `console.error` calls with `vi.spyOn(console, 'error').mockImplementation(() => {})` (`tests/unit/eval/later.test.ts`).

```ts
describe('platform-aware shortcuts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects macOS and iPad (including desktop-mode iPadOS Safari)', () => {
    vi.stubGlobal('navigator', {
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      maxTouchPoints: 5
    });
    expect(onApple()).toBe(true);
    expect(isIPad()).toBe(true);
  });
});
```
*(From `tests/unit/ui/keys-platform.test.ts`)*

**What to Mock:**
- Clocks (`Date`, `performance.now`), `requestAnimationFrame`, `navigator` platform detection, and storage/channel boundaries (`MemoryVault`, fake `BroadcastChannel`).

**What NOT to Mock:**
- Math parser, CAS, evaluator, board store, change log, diff/merge logic, schema validator, or plugin registry — run real implementations.

## Property-Based Testing (`fast-check`)

- Used extensively across `board/`, `cas/`, `draw/`, `eval/`, `maps/`, `num/`, `parse/`, `plane/`, `space/`, and `trail/` to catch rare edge cases (e.g., parser/printer roundtrips, fast-compiler vs tree-evaluator parity, log replay equivalence, geometry invariants).
- Support larger ad-hoc fuzz runs via the `RUNS` environment variable:

```ts
/** `RUNS=30000` looks for what happens once in a blue moon. */
const numRuns = Number(process.env.RUNS ?? 1500);

await fc.assert(
  fc.property(trees, fc.boolean(), (tree, isApart) => {
    const src = toLatex(inside(isApart ? apart(tree) : tree));
    expect(brief(readLatex(src)), src).toBe(brief(inside(dotted(tree))));
  }),
  { numRuns }
);
```
*(From `tests/unit/parse/roundtrip.test.ts`)*

## E2E Testing Patterns (`tests/e2e/`)

**Custom Fixture (`tests/e2e/desk.ts`):**
- Import `{ expect, test }` (and `fingers` for multi-touch CDP events) from `./desk` instead of `@playwright/test` directly.
- Every test receives an opened empty board (`desk`) and automatically fails if any `pageerror`, console `error`, or console `warning` occurs during the test (excluding Chromium software-WebGL performance warnings).
- Use `window.playground` (attached only when `import.meta.env.DEV` in `src/main.ts` from `src/lib/dev.ts`) for fast board inspection and seeding (`desk.note(...)`, `desk.make(...)`, `desk.objects()`, `desk.saved()`, `desk.still()`).
- Prefer semantic locators (`desk.tool('Pen')`, `desk.thing(id)` targeting `[data-object="${id}"]`, `desk.line(id)` targeting `[data-line="${id}"]`).

**Offline & Production Build E2E (`tests/e2e/offline.spec.ts`):**
- Runs in `serial` mode (`test.describe.configure({ mode: 'serial' })`), builds a production bundle into a temp directory (`os.tmpdir()`), serves it via Vite `preview` on port `5184`, verifies the service worker caches all assets and lazy chunks, shuts down the server, and reloads offline.
- Verifies cache version rollover when `sw.js` and `index.html` update.

**Slow / Progressive UX E2E (`tests/e2e/slow.spec.ts`):**
- Uses genuine heavy formulas (e.g., 2,000,000-term sums) to verify `.old` stale indicators, responsive dragging while background math runs, and `Drawing…` progressive rendering on 2D planes and 3D spaces.

## Coverage Profile

- **Requirements:** None enforced; no coverage plugin (such as `@vitest/coverage-v8`) or threshold config exists in `package.json` or `vitest.config.ts`.
- **Functional completeness checks in tests:**
  - `tests/unit/num/builtins.test.ts` enforces 100% test example coverage of `NAMES` (`src/lib/math/names.ts`).
  - `tests/unit/language.test.ts` tracks every table row of `docs/LANGUAGE.md`.
- **Visual checks:** `scripts/stage.mjs` launches the app in Chromium for manual screenshot verification; PR template asks for screenshots on UI changes (`.github/PULL_REQUEST_TEMPLATE.md`).

## CI Workflow Checks

**`.github/workflows/ci.yml`** runs on pushes to `main` and all pull requests:
- **Job `web` (`ubuntu-latest`, Node 22):**
  1. `npm ci`
  2. `npm run check` (`svelte-check --tsconfig ./tsconfig.json`)
  3. `npm test` (`vitest run`)
  4. `npm run build` (`vite build`)
- **Job `desktop-check` (`windows-latest`, Node 22 + stable Rust):**
  1. `npm ci`
  2. `npm run build`
  3. `cargo check --manifest-path src-tauri/Cargo.toml`

**Other Workflows:**
- `.github/workflows/pages.yml`: builds and deploys `dist/` to GitHub Pages on push to `main`.
- `.github/workflows/release.yml`: builds offline web zip + Windows/macOS universal/Linux Tauri bundles on `v*` tags.
- **Note:** Playwright E2E tests (`npm run e2e`) are **not** run in `.github/workflows/ci.yml`; run them locally when touching board interactions, persistence, offline caching, rendering, or slow-work UX.

---

*Testing analysis: 2026-12-27*
