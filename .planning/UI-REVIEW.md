# Phase 11 — UI Review (`origin/main..HEAD`)

**Audited:** 2026-12-29
**Scope:** Code-level, CSS, WCAG AA contrast, desktop & iPad/coarse-pointer audit (no source files edited)
**Baseline:** Abstract 6-pillar UI standards + project minimalism/iPad touch guidelines
**Screenshots:** Not captured (code-only audit requested)

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 3/4 | Clean, direct labels; minor missing `aria-label="Eraser width"`, missing slider unit/`aria-valuetext`, and unreachable `http://tauri.localhost/` link/QR on Tauri desktop |
| 2. Visuals | 3/4 | Minimalist canvas preserved, smooth `Library` transitions with `prefers-reduced-motion`, clean `Settings` header; minor neutral-styled firewall banner and asymmetric header padding |
| 3. Color | 2/4 | Base `--ink/--muted/--faint` pass AA on `--paper`/`--surface`, **Paper (light) theme fails WCAG AA** on `.saved-pill` (3.46:1), `.bar-badge` (3.61:1), `.failed` (3.81:1), `.sync-pill.conflict` (3.81:1), and `--c-green`/`--c-orange`/`--accent` on `--raised` |
| 4. Typography | 3/4 | Good `tabular-nums` and serif/UI pairing; **4 inputs use `< 16px` font-size on touch** (triggers iOS Safari auto-zoom on focus) and `settings.css` uses 7 micro-sizes (`11`–`15px`) |
| 5. Spacing | 2/4 | **Multiple `@media (pointer: coarse)` targets `< 44px`** (`note/Bar` `32×40`, `SelectionBar` `26px`, `ConnectSection` `36px`, `Library` nav links `32–36px`, `Segmented` `40px`, `SizeDots`/`ColorDots` `36×44`); safe-area insets dropped on `Library <=640px` |
| 6. Experience Design | 2/4 | Touch-only Settings close trap (16–24px backdrop strips), `Library` lacks `aria-modal`/focus trap/focus restore, `SelectionBar` `"NaN"` input bug, Tauri `http://tauri.localhost/` QR bug, silent `aria-live` `.saved-pill`, and `maxlength="7"` PIN paste truncation |

**Overall: 15/24**

---

## Top 3 Priority Fixes

1. **Coarse-pointer tap targets (`< 44px`) & iOS Safari `< 16px` auto-zoom** — Degrades iPad/touch usability across text sizing and Wi-Fi pairing (`note/Bar.svelte:235-248`, `SelectionBar.svelte:394-404`, `ConnectSection.svelte:418-426`, `Library.svelte:170`, `Segmented.svelte:107-112`, `SizeDots.svelte:98-103`, `ColorDots.svelte:127-129`). Add `@media (pointer: coarse)` rules enforcing `min-height: 44px; min-width: 44px;` on interactive controls and `font-size: 16px` on editable inputs (matching `SearchField.svelte:85-89`).
2. **Paper-theme WCAG AA contrast failures on tinted pills & `--raised` surfaces** — Low-contrast status labels (`3.46:1`–`3.81:1`) in light mode (`settings.css:90-91, 322-323`, `TopLeft.svelte:306-307, 337-338`, `tokens.css:54-75`). Darken light-theme semantic text colors (`--c-green`, `--c-orange`, `--c-red`, `--accent`) or switch tinted pill text to `color-mix(in srgb, var(--c-*) 80%, var(--ink))` so every badge passes `>= 4.5:1`, and extend `tests/unit/theme/contrast.test.ts` to cover `--raised` and `--c-*`.
3. **Settings touch-only close path + `Library` dialog focus management** — Removing the `X` button in `Settings.svelte` leaves iPad Split View / phone users without a keyboard only `16px` side / `24px` vertical backdrop strips (`Dialog.svelte:97`, `settings.css:786`), while `Library.svelte:70-73` lacks `aria-modal="true"`, a Tab focus trap, and focus restoration. Provide a subtle touch-only (`@media (pointer: coarse)`) or compact dismiss button in `Settings` (or a larger backdrop margin) and mirror `Dialog.svelte`'s focus trap + `previouslyFocused` restoration in `Library.svelte`.

---

## Detailed Findings

### Pillar 1: Copywriting (3/4)
- **Passing:** Plain, concrete labels across `Library.svelte`, `Settings.svelte`, `ConnectSection.svelte`, `SyncConflictDialog.svelte`, and `EmptyHint.svelte` (no generic "Submit" / "Click Here" copy).
- **WARNING** — `src/lib/ui/Toolbar.svelte:179, 221`: Eraser reuses `<SizeDots>` without passing `label="Eraser width"`, so screen readers always announce `"Width"` regardless of active tool (`SizeDots.svelte:14`).
- **WARNING** — `src/lib/ui/SelectionBar.svelte:256-263`: `Slider` passes `show={() => ''}` and hides `<output>` (`display: none` at line 390), leaving no visible unit (`px`) or `aria-valuetext` on the range input. Also `max={160}` disagrees with `.custom-num` allowing `NOTE_SIZE_MAX` (`400`).
- **WARNING** — `src/lib/ui/settings/ConnectSection.svelte:42-45`: `dynamicWebUrl` tests `/^https?:/i.test(window.location.href)`, which is `true` for Tauri v2 Windows (`http://tauri.localhost/`). Before Wi-Fi sync starts, the QR code and Copy link can advertise an unreachable local WebView URL instead of `FALLBACK_WEB_URL`.

### Pillar 2: Visuals (3/4)
- **Passing:**
  - Minimalist canvas discipline holds: `App.svelte:246-257` only mounts `TopLeft`, `History`, `Zoom` (when room), `Toolbar`, and contextual overlays. No accidental permanent button clutter.
  - `Library.svelte`: Icon next to `Boards` cleanly removed; open (`fade` + `liftScale`) and tab (`in:fade`) transitions honor `prefers-reduced-motion` (`Library.svelte:32, 73, 75, 127`).
  - `Settings.svelte`: Right-side `X` button cleanly removed; header aligns title + `Saved` pill cleanly.
  - `src/lib/objects/idea/View.svelte:22-26, 166-172`: Generous header width (`titleSize * 24`) with clean `text-overflow: ellipsis`.
  - `Toolbar.svelte` / `store.svelte.ts:690-691, 1094-1096`: Eraser size dots (`[10, 18, 30, 48]`) and color count/order (`prefs.colorOrder.slice(0, prefs.toolbarColorCount)`) wire cleanly.
- **WARNING** — `src/lib/ui/settings/ConnectSection.svelte:327-339, 464-479`: `.firewall-card` uses identical neutral `--raised` / `--line-strong` styling as `.pin-card`, giving no visual hierarchy distinguishing an actionable connectivity blocker from informational text.
- **WARNING** — `src/lib/ui/settings/settings.css:67`: `.pane-head` retains asymmetric `padding: 14px 16px 14px 24px` left over from the removed `X` button; change to `14px 24px`.
- **WARNING** — `src/lib/objects/note/Bar.svelte:218-233`: `.size-input` uses `border: 1px solid transparent` until hover/focus, removing input affordance on touch devices where hover does not exist.
- **WARNING** — `src/lib/ui/Toolbar.svelte:159-160`: Color dots remain visible when `board.tool === 'eraser'` (minor visual noise; color does not affect erasing).

### Pillar 3: Color (2/4)
Exact WCAG 2.1 contrast ratios from `src/lib/theme/tokens.css`:

| Pair | Night Theme | Paper Theme | AA (`>= 4.5:1`) |
|------|-------------|-------------|-----------------|
| `--ink` on `--paper` / `--surface` / `--raised` | 15.82 / 14.76 / 13.24 | 17.75 / 17.75 / 16.13 | PASS |
| `--muted` on `--paper` / `--surface` / `--raised` | 8.10 / 7.55 / 6.78 | 7.36 / 7.36 / 6.69 | PASS |
| `--faint` on `--paper` / `--surface` / `--raised` | 5.57 / 5.19 / 4.66 | 5.04 / 5.04 / 4.58 | PASS |
| `--c-green` on `--raised` | 7.43 | **4.20** | FAIL (Paper) |
| `--c-orange` on `--raised` | 8.17 | **4.42** | FAIL (Paper) |
| `--accent` (`--c-blue`) on `--raised` | 7.86 | **4.45** | FAIL (Paper) |
| `.saved-pill` (`--c-green` on `16%` tint + `--raised`) | 5.46 | **3.46** | FAIL (Paper) |
| `.bar-badge` (`--accent` on `16%` tint + `--raised`) | 5.68 | **3.61** | FAIL (Paper) |
| `.failed` (`--c-red` on `18%` tint + `--surface`) | 4.65 | **3.81** | FAIL (Paper) |
| `.sync-pill.conflict` (`--c-orange` on `18%` tint + `--surface`) | 6.31 | **3.81** | FAIL (Paper) |

- **WARNING** — `src/lib/ui/settings/settings.css:90-91` (`.saved-pill`), `settings.css:322-323` (`.bar-badge`), `src/lib/ui/TopLeft.svelte:306-307` (`.failed`), `TopLeft.svelte:337-338` (`.sync-pill.conflict`): Paper-theme text contrast falls to **3.46:1–3.81:1**.
- **WARNING** — `tests/unit/theme/contrast.test.ts:52-53`: Only validates `--ink`, `--muted`, `--faint` against `--paper` and `--surface`; misses `--raised` and `--c-*` tokens.
- **Note (intentional):** Hardcoded `#0f172a` / `#ffffff` in `ConnectSection.svelte:134` and `settings.css:499` are required for reliable QR scanning across themes.

### Pillar 4: Typography (3/4)
- **WARNING (iOS Safari auto-zoom on focus)** — Inputs below `16px` zoom the viewport in iPad/iOS Safari:
  - `src/lib/ui/settings/ConnectSection.svelte:425`: `.pair-input` uses `font-size: 13px` (no coarse-pointer override).
  - `src/lib/objects/note/Bar.svelte:246`: `.size-input` uses `font-size: 14px` under `@media (pointer: coarse)`.
  - `src/lib/ui/SelectionBar.svelte:401`: `.custom-num` uses `font-size: 12px` (no coarse-pointer override).
  - `src/lib/objects/idea/View.svelte:20, 200`: Regular (non-header) idea `<input>` inherits `max(21, 14 / camera.rest)`, rendering at `14px` on screen when zoomed out.
- **WARNING** — `src/lib/ui/settings/settings.css`: 7 distinct small sizes (`11px`, `11.5px`, `12px`, `12.5px`, `13px`, `13.5px`, `15px`); consolidate to a 3–4 step scale (`12`, `13`, `14`, `15px`) for crisper rhythm.

### Pillar 5: Spacing (2/4)
- **BLOCKER (iPad/touch tap targets `< 44px`):**
  - `src/lib/objects/note/Bar.svelte:235-248`: `.sizer` is `height: 40px`, `.step` (`−`/`+`) buttons are `32px × 40px`, `.size-input` is `38px × 32px`.
  - `src/lib/ui/SelectionBar.svelte:394-404`: `.custom-num` is `44px × 26px` with no `@media (pointer: coarse)` height override.
  - `src/lib/ui/settings/ConnectSection.svelte:418-426, 482-488`: `.pair-input` and `.pin-input` remain `height: 36px` with no `@media (pointer: coarse)` override.
  - `src/lib/ui/Library.svelte:170, 224`: `nav a` ("Boards" / "Examples") have no padding or coarse-pointer `min-height: 44px` (`36px` desktop, `~32px` mobile).
  - `src/lib/ui/Segmented.svelte:107-112`: `@media (pointer: coarse)` sets `min-height: 40px` (overridden to `44px` inside `Settings`, stays `40px` inside `SelectionBar` and `note/Bar` popovers).
  - `src/lib/ui/SizeDots.svelte:98-103` & `src/lib/ui/ColorDots.svelte:127-129`: Coarse-pointer width is `36px` (`36px × 44px`).
- **WARNING** — `src/lib/ui/Library.svelte:208-211`: `@media (max-width: 640px)` overrides `padding-left: 16px; padding-right: 16px;`, stripping `env(safe-area-inset-left/right)` declared on `.inner` (lines 155–156).
- **WARNING** — `src/lib/ui/TopLeft.svelte:367-371`: `.sync-pill` grows to `min-height: 44px; min-width: 44px;` on coarse pointers, which can crowd the board title inside `max-width: calc(100vw - 228px)` / `calc(100vw - 184px)` on narrow Split View iPad screens.

### Pillar 6: Experience Design (2/4)
- **BLOCKER** — `src/lib/ui/Settings.svelte:80-88` + `src/lib/ui/Dialog.svelte:97` + `src/lib/ui/settings/settings.css:786`: With the `X` button removed, Escape and backdrop click still work on desktop, but touch-only iPad/Split View/phone users only have `16px` horizontal / `24px` vertical backdrop strips around the modal (`< 44px` target, low discoverability).
- **WARNING** — `src/lib/ui/Library.svelte:52-55, 70-73`: `role="dialog"` lacks `aria-modal="true"`, does not trap `Tab`/`Shift+Tab`, and does not save/restore focus to the opener on close (unlike `Dialog.svelte:72-87`).
- **WARNING** — `src/lib/ui/SelectionBar.svelte:268-272`: Invalid input in `.custom-num` evaluates `clampNoteSize(NaN)` → displays literal `"NaN"` (and empty string clamps `0` → `"8"`), instead of reverting to `size`.
- **WARNING** — `src/lib/ui/Settings.svelte:83-86` + `settings.css:85-98`: `.saved-pill` keeps `<span>Saved</span>` permanently mounted with `aria-live="polite"` and toggles only `opacity: 0/1`, so screen readers will not reliably announce saves. Render text conditionally (or update text content) when `showSaved` is true.
- **WARNING** — `src/lib/ui/settings/ConnectSection.svelte:349-359`: `maxlength="7"` on `pin-input` truncates pasted codes with leading/trailing spaces or hyphens (e.g., `" 123 456"` → `" 123 45"`), leaving the `Pair` button disabled. Allow `maxlength="12"` or strip non-digits on input.
- **WARNING** — `src/lib/ui/settings/ConnectSection.svelte:327-339`: `.firewall-card` lacks `role="status"` or `role="alert"` for screen readers when Windows Firewall blocks port `5180–5195`.
- **WARNING** — `src/lib/objects/note/Bar.svelte:74-111`: Step buttons (`−` / `+`) are not `disabled` when `object.size` hits `NOTE_SIZE_MIN` (`8`) or `NOTE_SIZE_MAX` (`400`).
- **WARNING** — `src/lib/objects/idea/View.svelte:49-54`: Auto-widening a `header` idea only grows (`if (needed > now.w)`) and never shrinks back when a long title is shortened.

---

## Files Audited

- `src/lib/ui/Library.svelte`
- `src/lib/ui/Settings.svelte`
- `src/lib/ui/settings/ConnectSection.svelte`
- `src/lib/ui/settings/settings.css`
- `src/lib/ui/SelectionBar.svelte`
- `src/lib/objects/note/Bar.svelte`
- `src/lib/ui/Toolbar.svelte`
- `src/lib/objects/idea/View.svelte`
- Supporting files verified: `src/lib/ui/Dialog.svelte`, `src/lib/ui/SizeDots.svelte`, `src/lib/ui/ColorDots.svelte`, `src/lib/ui/Segmented.svelte`, `src/lib/ui/IconButton.svelte`, `src/lib/ui/Slider.svelte`, `src/lib/ui/SearchField.svelte`, `src/lib/ui/TopLeft.svelte`, `src/lib/ui/TopRight.svelte`, `src/lib/ui/Zoom.svelte`, `src/lib/ui/Button.svelte`, `src/lib/ui/EmptyHint.svelte`, `src/lib/ui/Toast.svelte`, `src/lib/ui/SyncConflictDialog.svelte`, `src/lib/ui/actions.ts`, `src/lib/board/store.svelte.ts`, `src/lib/theme/tokens.css`, `src/app.css`, `src/App.svelte`, `tests/unit/theme/contrast.test.ts`
