<!--
@component Minimalist two-column Settings window (Claude / Codex / Agent Harness layout):
General, Appearance & Colors, Canvas & Editor, Shortcuts, Auto-Save & iPad Connect, Plugins.
-->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Copy from '@lucide/svelte/icons/copy';
  import Download from '@lucide/svelte/icons/download';
  import Folder from '@lucide/svelte/icons/folder';
  import Keyboard from '@lucide/svelte/icons/keyboard';
  import Palette from '@lucide/svelte/icons/palette';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Sliders from '@lucide/svelte/icons/sliders-horizontal';
  import Smartphone from '@lucide/svelte/icons/smartphone';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import X from '@lucide/svelte/icons/x';
  import QRCode from 'qrcode';
  import { chooseSaveFolder, diskSync, isTauriApp, openSaveFolder } from '../board/autosave';
  import { COLORS, type Color } from '../board/types';
  import { APP_VERSION, listPlugins } from '../plugins/registry';
  import {
    prefs,
    THEME_PRESETS,
    type CanvasGrid,
    type NoteFont,
    type ThemeMode
  } from '../theme/prefs.svelte';
  import { theme } from '../theme/theme.svelte';
  import { attempt, showExample } from './actions';
  import { allCommands, run } from './commands';
  import Dialog from './Dialog.svelte';
  import IconButton from './IconButton.svelte';
  import { isIPad, onApple, shown } from './keys';
  import Segmented from './Segmented.svelte';
  import { toast } from './toasts.svelte';

  type Section = 'general' | 'appearance' | 'canvas' | 'shortcuts' | 'connect' | 'plugins';

  let { onclose, initial = 'general' }: { onclose: () => void; initial?: Section } = $props();

  let section = $state<Section>('general');
  $effect(() => {
    section = initial;
  });

  const NAV = [
    { id: 'general', label: 'General', icon: Sliders },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'canvas', label: 'Canvas & editor', icon: Sparkles },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
    { id: 'connect', label: 'Save & iPad', icon: Smartphone },
    { id: 'plugins', label: 'Plugins', icon: Puzzle }
  ] as const;

  const THEME_MODES: readonly { value: ThemeMode; label: string }[] = [
    { value: 'night', label: 'Night' },
    { value: 'paper', label: 'Paper' },
    { value: 'system', label: 'System' }
  ];

  const GRIDS: readonly { value: CanvasGrid; label: string }[] = [
    { value: 'dots', label: 'Dots' },
    { value: 'grid', label: 'Grid' },
    { value: 'none', label: 'Blank' }
  ];

  const FONTS: readonly { value: NoteFont; label: string }[] = [
    { value: 'serif', label: 'Serif' },
    { value: 'sans', label: 'Sans' },
    { value: 'hand', label: 'Hand' }
  ];

  const NOTE_SIZES = [
    { value: 18, label: '18' },
    { value: 22, label: '22' },
    { value: 26, label: '26' },
    { value: 30, label: '30' }
  ] as const;

  const IDLE_OPTIONS = [
    { value: 0, label: 'Stay' },
    { value: 1000, label: '1s' },
    { value: 1500, label: '1.5s' },
    { value: 2500, label: '2.5s' }
  ] as const;

  const ACCENT_SWATCHES = ['#58c4dd', '#1b7a99', '#5cd0b3', '#83c167', '#f0ac5f', '#e58bc9', '#b89ae0', '#fc6255'];

  // Platform-aware shortcuts inside Settings.
  const apple = onApple();
  const ipad = isIPad();
  let showKeyboardOnIpad = $state(false);
  const TOUCH_GESTURES = [
    { label: 'Undo', keys: [['two-finger tap']] },
    { label: 'Redo', keys: [['three-finger tap']] },
    { label: 'Pan and zoom', keys: [['two fingers']] },
    { label: 'Pan when Pencil is active', keys: [['one finger']] },
    { label: 'Open menu', keys: [['long press']] },
    { label: 'Snap shape cleanly', keys: [['hold at stroke end']] }
  ];
  const shortcutGroups = $derived.by(() => {
    const map = new Map<string, { label: string; keys: string[][] }[]>();
    for (const command of allCommands()) {
      if (!command.keys || command.quiet) continue;
      const group = command.group ?? 'Other';
      const all = typeof command.keys === 'string' ? [command.keys] : command.keys;
      const rows = map.get(group) ?? [];
      rows.push({ label: command.label, keys: all.slice(0, 2).map((k) => shown(k, apple)) });
      map.set(group, rows);
    }
    return [...map];
  });

  // Seamless iPad QR Connect (100% offline SVG generation).
  const LIVE_WEB_URL = 'https://arsitur.github.io/math-playground/';
  let qrMode = $state<'web' | 'local'>('web');
  const localUrl = $derived(
    typeof window !== 'undefined' && /^https?:/i.test(window.location.href)
      ? window.location.origin + window.location.pathname
      : LIVE_WEB_URL
  );
  const qrTarget = $derived(qrMode === 'local' ? localUrl : LIVE_WEB_URL);
  let qrSvg = $state('');
  let copiedUrl = $state(false);

  $effect(() => {
    const url = qrTarget;
    void QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      width: 168,
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then((svg) => (qrSvg = svg))
      .catch(() => (qrSvg = ''));
  });

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(qrTarget);
      copiedUrl = true;
      setTimeout(() => (copiedUrl = false), 1500);
    } catch {
      toast({ text: 'Copy failed — select the link manually.', tone: 'problem' });
    }
  }

  function hexOf(c: Color): string {
    const v = prefs.palette[c] ?? theme.colors[c] ?? '#888888';
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#888888';
  }

  const plugins = $derived(listPlugins());

  function openQuickTour() {
    onclose();
    void showExample('quick-tour');
  }
</script>

<Dialog title="Settings" width={820} bare {onclose}>
  <div class="settings">
    <aside class="nav" aria-label="Settings sections">
      <div class="nav-title">Settings</div>
      {#each NAV as { id, label, icon: Icon } (id)}
        <button
          type="button"
          class={['nav-item', { active: section === id }]}
          aria-current={section === id ? 'page' : undefined}
          onclick={() => (section = id)}
        >
          <Icon size={16} strokeWidth={1.75} />
          <span>{label}</span>
        </button>
      {/each}
      <div class="nav-foot">
        <span class="ver">v{APP_VERSION}</span>
      </div>
    </aside>

    <div class="pane">
      <header class="pane-head">
        <h2>{NAV.find((n) => n.id === section)?.label}</h2>
        <IconButton icon={X} label="Close settings" keys="esc" small onclick={onclose} />
      </header>

      <div class="pane-body">
        {#if section === 'general'}
          <div class="row">
            <div class="row-copy">
              <div class="row-label">Theme</div>
              <div class="row-desc">Switch between dark chalk, light paper, or follow your OS.</div>
            </div>
            <Segmented
              label="Theme"
              options={THEME_MODES}
              value={prefs.themeMode}
              onchange={(mode) => prefs.setThemeMode(mode)}
            />
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">60-second quick tour</div>
              <div class="row-desc">Open a short hands-on board showing the essentials.</div>
            </div>
            <button type="button" class="btn" onclick={openQuickTour}>Open tour</button>
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">Reset preferences</div>
              <div class="row-desc">Restore theme, colors, grid, and editor defaults. Boards stay untouched.</div>
            </div>
            <button
              type="button"
              class="btn"
              onclick={() => {
                prefs.resetAll();
                toast('Preferences restored to defaults.');
              }}
            >
              <RotateCcw size={14} strokeWidth={1.75} />
              <span>Reset all</span>
            </button>
          </div>
        {:else if section === 'appearance'}
          <div class="block">
            <div class="row-label">Presets</div>
            <div class="row-desc">Pick a ready-made palette, then fine-tune any color below.</div>
            <div class="presets">
              {#each THEME_PRESETS as p (p.id)}
                <button
                  type="button"
                  class={['preset', { active: prefs.preset === p.id }]}
                  onclick={() => prefs.applyPreset(p.id)}
                >
                  <span class="swatch-pair" style:background={p.paper}>
                    <span class="swatch-dot" style:background={p.accent}></span>
                  </span>
                  <span class="preset-name">{p.label}</span>
                </button>
              {/each}
            </div>
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">Accent color</div>
              <div class="row-desc">Selection outline, focus ring, and active controls.</div>
            </div>
            <div class="swatches">
              {#each ACCENT_SWATCHES as hex (hex)}
                <button
                  type="button"
                  class={['chip', { selected: (prefs.accent ?? theme.colors.accent) === hex }]}
                  style:background={hex}
                  aria-label="Accent {hex}"
                  onclick={() => prefs.setAccent(hex)}
                ></button>
              {/each}
              <input
                type="color"
                class="picker"
                aria-label="Custom accent color"
                value={/^#[0-9a-fA-F]{6}$/.test(prefs.accent ?? '') ? prefs.accent! : (theme.colors.accent || '#58c4dd')}
                oninput={(e) => prefs.setAccent(e.currentTarget.value)}
              />
            </div>
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">Board paper color</div>
              <div class="row-desc">Custom background color for the infinite canvas.</div>
            </div>
            <div class="swatches">
              <input
                type="color"
                class="picker"
                aria-label="Custom paper color"
                value={/^#[0-9a-fA-F]{6}$/.test(prefs.paper ?? '') ? prefs.paper! : (theme.colors.paper || '#0f1012')}
                oninput={(e) => prefs.setPaper(e.currentTarget.value)}
              />
              {#if prefs.paper}
                <button type="button" class="btn-ghost" onclick={() => prefs.setPaper(null)}>Reset</button>
              {/if}
            </div>
          </div>

          <div class="block">
            <div class="block-head">
              <div>
                <div class="row-label">Custom math & ink colors</div>
                <div class="row-desc">Customize every color dot across notes, curves, shapes, and pens.</div>
              </div>
              <button type="button" class="btn-ghost" onclick={() => prefs.resetColors()}>Reset colors</button>
            </div>
            <div class="palette-grid">
              {#each COLORS as c (c)}
                <label class="pal-item">
                  <input
                    type="color"
                    class="picker"
                    value={hexOf(c)}
                    oninput={(e) => prefs.setPaletteColor(c, e.currentTarget.value)}
                  />
                  <span class="pal-name">{c}</span>
                  <span class="pal-hex">{hexOf(c)}</span>
                </label>
              {/each}
            </div>
          </div>
        {:else if section === 'canvas'}
          <div class="row">
            <div class="row-copy">
              <div class="row-label">Background pattern</div>
              <div class="row-desc">Choose dots, faint grid lines, or completely blank paper.</div>
            </div>
            <Segmented
              label="Background pattern"
              options={GRIDS}
              value={prefs.canvasGrid}
              onchange={(canvasGrid) => prefs.update({ canvasGrid })}
            />
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">Default note font</div>
              <div class="row-desc">Applied to every new text note you create.</div>
            </div>
            <Segmented
              label="Default note font"
              options={FONTS}
              value={prefs.defaultFont}
              onchange={(defaultFont) => prefs.update({ defaultFont })}
            />
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">Default note size</div>
              <div class="row-desc">Starting font size in board units.</div>
            </div>
            <Segmented
              label="Default note size"
              options={NOTE_SIZES}
              value={prefs.defaultNoteSize}
              onchange={(defaultNoteSize) => prefs.update({ defaultNoteSize })}
            />
          </div>

          <div class="row">
            <div class="row-copy">
              <div class="row-label">Text toolbar reappear delay</div>
              <div class="row-desc">How long after you stop typing before text options glide back in.</div>
            </div>
            <Segmented
              label="Toolbar delay"
              options={IDLE_OPTIONS}
              value={prefs.toolbarIdleMs}
              onchange={(toolbarIdleMs) => prefs.update({ toolbarIdleMs })}
            />
          </div>
        {:else if section === 'shortcuts'}
          {#if ipad && !showKeyboardOnIpad}
            <div class="row">
              <div class="row-copy">
                <div class="row-label">iPad & Apple Pencil gestures</div>
                <div class="row-desc">Showing touch controls only. Turn on keyboard shortcuts if you use an external keyboard.</div>
              </div>
              <button type="button" class="btn" onclick={() => (showKeyboardOnIpad = true)}>Show keyboard</button>
            </div>
            <div class="shortcuts-list">
              {#each TOUCH_GESTURES as g (g.label)}
                <div class="sc-row">
                  <span>{g.label}</span>
                  <span class="sc-keys">{#each g.keys[0] as k (k)}<kbd>{k}</kbd>{/each}</span>
                </div>
              {/each}
            </div>
          {:else}
            {#if ipad}
              <div class="row">
                <div class="row-copy">
                  <div class="row-label">External keyboard shortcuts</div>
                  <div class="row-desc">Using Apple symbols (⌘ ⇧ ⌥).</div>
                </div>
                <button type="button" class="btn" onclick={() => (showKeyboardOnIpad = false)}>Gestures only</button>
              </div>
            {/if}
            <div class="sc-groups">
              {#each shortcutGroups as [name, rows] (name)}
                <div class="sc-group">
                  <h3>{name}</h3>
                  {#each rows as row (row.label)}
                    <div class="sc-row">
                      <span>{row.label}</span>
                      <span class="sc-keys">
                        {#each row.keys as keys, i (i)}
                          {#if i > 0}<span class="or">or</span>{/if}
                          {#each keys as k (k)}<kbd>{k}</kbd>{/each}
                        {/each}
                      </span>
                    </div>
                  {/each}
                </div>
              {/each}
            </div>
          {/if}
        {:else if section === 'connect'}
          <div class="block">
            <div class="row-label">Automatic backup folder</div>
            <div class="row-desc">
              {#if diskSync.folder}
                Mirroring every board automatically to <code>{diskSync.folder}</code>.
              {:else}
                Boards auto-save in local storage. Choose a folder to mirror portable <code>.board.json</code> backups too.
              {/if}
            </div>
            <div class="btn-row">
              {#if diskSync.canChooseFolder}
                <button
                  type="button"
                  class="btn"
                  onclick={() =>
                    void attempt(async () => {
                      if (await chooseSaveFolder()) {
                        toast(`Auto-saving boards to ${diskSync.folder ?? 'selected folder'}.`);
                      }
                    })}
                >
                  <Folder size={14} strokeWidth={1.75} />
                  <span>{diskSync.folder ? 'Change folder' : 'Choose folder'}</span>
                </button>
              {/if}
              {#if isTauriApp() && diskSync.folder}
                <button type="button" class="btn" onclick={() => void attempt(openSaveFolder)}>
                  Open folder
                </button>
              {/if}
              <button type="button" class="btn" onclick={() => run('boards.export')}>
                <Download size={14} strokeWidth={1.75} />
                <span>Export all boards</span>
              </button>
            </div>
          </div>

          <div class="block qr-card">
            <div class="qr-left">
              <div class="row-label">Connect your iPad or tablet</div>
              <div class="row-desc">
                Scan with the iPad camera, then tap <strong>Share → Add to Home Screen</strong> for a full-screen offline app with Apple Pencil support.
              </div>
              <div class="qr-toggle">
                <Segmented
                  label="QR target"
                  options={[
                    { value: 'web', label: 'Live web app' },
                    { value: 'local', label: 'Current URL' }
                  ]}
                  value={qrMode}
                  onchange={(m) => (qrMode = m)}
                />
              </div>
              <div class="url-box">
                <code>{qrTarget}</code>
                <button type="button" class="btn-ghost" onclick={() => void copyUrl()}>
                  {#if copiedUrl}
                    <Check size={14} strokeWidth={2} />
                    <span>Copied</span>
                  {:else}
                    <Copy size={14} strokeWidth={1.75} />
                    <span>Copy</span>
                  {/if}
                </button>
              </div>
            </div>
            <div class="qr-frame" aria-label="QR code to open on iPad">
              {#if qrSvg}
                {@html qrSvg}
              {/if}
            </div>
          </div>
        {:else if section === 'plugins'}
          <div class="block">
            <div class="row-label">Installed plugins</div>
            <div class="row-desc">
              Community extensions can register commands, <code>Ctrl+V</code> diagram importers, and example shelves via <code>window.MathPlayground</code>.
            </div>
            {#if plugins.length === 0}
              <div class="empty-plugins">
                No external plugins loaded yet. Check <code>docs/PLUGINS.md</code> to write your first plugin in under 40 lines.
              </div>
            {:else}
              <div class="shortcuts-list">
                {#each plugins as p (p.id)}
                  <div class="sc-row">
                    <div>
                      <strong>{p.name}</strong> <span class="ver">v{p.version}</span>
                      {#if p.error}<div class="err">{p.error}</div>{/if}
                    </div>
                    <span class={['badge', { ok: p.enabled }]}>{p.enabled ? 'Enabled' : 'Error'}</span>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </div>
</Dialog>

<style>
  .settings {
    display: grid;
    grid-template-columns: 210px minmax(0, 1fr);
    height: min(600px, calc(100dvh - 72px));
    background: var(--surface);
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 16px 12px;
    border-right: 1px solid var(--line);
    background: color-mix(in srgb, var(--paper) 45%, var(--surface));
  }

  .nav-title {
    padding: 2px 10px 12px;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .nav-item {
    display: flex;
    gap: 9px;
    align-items: center;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    color: var(--muted);
    font-size: 13.5px;
    font-weight: 500;
    text-align: left;
    transition: background var(--fast), color var(--fast);
  }

  .nav-item:hover {
    background: var(--raised);
    color: var(--ink);
  }

  .nav-item.active {
    background: var(--raised);
    color: var(--ink);
  }

  .nav-foot {
    margin-top: auto;
    padding: 12px 10px 0;
    border-top: 1px solid var(--line);
  }

  .ver {
    color: var(--faint);
    font-size: 12px;
  }

  .pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 14px 24px;
    border-bottom: 1px solid var(--line);
  }

  .pane-head h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .pane-body {
    flex: 1;
    padding: 8px 24px 24px;
    overflow-y: auto;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 18px;
    align-items: center;
    justify-content: space-between;
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
  }

  .row-copy {
    flex: 1 1 220px;
    min-width: 0;
  }

  .row-label {
    font-size: 13.5px;
    font-weight: 500;
  }

  .row-desc {
    margin-top: 2px;
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.45;
  }

  .block {
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
  }

  .block:last-child,
  .row:last-child {
    border-bottom: 0;
  }

  .block-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .presets {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-top: 12px;
  }

  .preset {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--paper);
    color: var(--ink);
    font-size: 12.5px;
    font-weight: 500;
    text-align: left;
  }

  .preset.active {
    border-color: var(--accent);
  }

  .swatch-pair {
    display: grid;
    flex: none;
    width: 22px;
    height: 22px;
    place-items: center;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
  }

  .swatch-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }

  .preset-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }

  .chip {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1px solid rgb(128 128 128 / 0.25);
    border-radius: 50%;
  }

  .chip.selected {
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 3.5px var(--ink);
  }

  .picker {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: none;
    cursor: pointer;
  }

  .palette-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 12px;
    margin-top: 12px;
  }

  .pal-item {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    cursor: pointer;
  }

  .pal-name {
    font-size: 13px;
    font-weight: 500;
    text-transform: capitalize;
  }

  .pal-hex {
    margin-left: auto;
    color: var(--faint);
    font-family: ui-monospace, monospace;
    font-size: 11.5px;
  }

  .btn,
  .btn-ghost {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    height: 32px;
    padding: 0 12px;
    border-radius: var(--r-m);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }

  .btn {
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink);
  }

  .btn-ghost {
    border: 0;
    background: none;
    color: var(--muted);
  }

  .btn:hover,
  .btn-ghost:hover {
    color: var(--ink);
    border-color: var(--line-strong);
  }

  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }

  .qr-card {
    display: flex;
    flex-wrap: wrap;
    gap: 18px;
    align-items: center;
    justify-content: space-between;
  }

  .qr-left {
    flex: 1 1 240px;
    min-width: 0;
  }

  .qr-toggle {
    margin-top: 12px;
  }

  .url-box {
    display: flex;
    gap: 6px;
    align-items: center;
    justify-content: space-between;
    margin-top: 10px;
    padding: 4px 6px 4px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--paper);
  }

  .url-box code {
    overflow: hidden;
    color: var(--muted);
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .qr-frame {
    flex: none;
    width: 168px;
    height: 168px;
    padding: 8px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: #ffffff;
  }

  .qr-frame :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .shortcuts-list,
  .sc-groups {
    display: grid;
    gap: 10px;
    margin-top: 12px;
  }

  .sc-group h3 {
    margin: 10px 0 4px;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
  }

  .sc-row {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
    font-size: 13px;
  }

  .sc-keys {
    display: flex;
    gap: 3px;
    align-items: center;
  }

  .or {
    margin: 0 4px;
    color: var(--faint);
    font-size: 12px;
  }

  kbd {
    min-width: 22px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--raised);
    color: var(--muted);
    font: 11.5px/20px var(--font-ui);
    text-align: center;
  }

  .empty-plugins {
    margin-top: 12px;
    padding: 14px;
    border: 1px dashed var(--line-strong);
    border-radius: var(--r-m);
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }

  .badge {
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--raised);
    color: var(--c-red);
    font-size: 11.5px;
    font-weight: 500;
  }

  .badge.ok {
    color: var(--c-green);
  }

  .err {
    color: var(--c-red);
    font-size: 12px;
  }

  code {
    font-family: ui-monospace, monospace;
    font-size: 0.92em;
  }

  @media (max-width: 680px) {
    .settings {
      grid-template-columns: 1fr;
      height: min(680px, calc(100dvh - 48px));
    }

    .nav {
      flex-direction: row;
      padding: 8px;
      overflow-x: auto;
      border-right: 0;
      border-bottom: 1px solid var(--line);
    }

    .nav-title,
    .nav-foot {
      display: none;
    }

    .presets {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .palette-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
