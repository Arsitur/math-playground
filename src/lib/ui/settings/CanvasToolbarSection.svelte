<!-- @component Background grid, visible toolbar tools, hold-to-shape settings, and note defaults. -->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import {
    HOLD_SHAPE_KINDS,
    prefs,
    type CanvasGrid,
    type EraserMode,
    type HoldShapeKind,
    type NoteFont
  } from '../../theme/prefs.svelte';
  import Segmented from '../Segmented.svelte';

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

  const ERASER_MODES: readonly { value: EraserMode; label: string }[] = [
    { value: 'partial', label: 'Partial' },
    { value: 'stroke', label: 'Whole stroke' }
  ];

  const TOGGLEABLE_TOOLS = [
    { id: 'tool.select', label: 'Select' },
    { id: 'tool.hand', label: 'Hand' },
    { id: 'tool.pen', label: 'Pen' },
    { id: 'tool.marker', label: 'Marker' },
    { id: 'tool.eraser', label: 'Eraser' },
    { id: 'tool.lasso', label: 'Lasso sketch' },
    { id: 'tool.text', label: 'Text' },
    { id: 'tool.math', label: 'Math' },
    { id: 'tool.plane', label: 'Plane' }
  ] as const;

  const HOLD_SHAPE_LABELS: Readonly<Record<HoldShapeKind, string>> = {
    line: 'Line',
    rectangle: 'Rectangle',
    circle: 'Circle',
    ellipse: 'Ellipse',
    triangle: 'Triangle',
    wave: 'Wave'
  };
</script>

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
    <div class="row-label">Eraser mode</div>
    <div class="row-desc">Erase a small part of a stroke like a real eraser, or delete the entire stroke on touch.</div>
  </div>
  <Segmented
    label="Eraser mode"
    options={ERASER_MODES}
    value={prefs.eraserMode}
    onchange={(eraserMode) => prefs.update({ eraserMode })}
  />
</div>

<div class="block">
  <div class="row-label">Hold-to-shape</div>
  <div class="row-desc">
    Pause briefly at the end of a stroke to snap it into a clean shape. Works with a mouse, drawing tablet, and Apple Pencil.
  </div>
  <div class="btn-row">
    <Segmented
      label="Hold-to-shape"
      options={[
        { value: 'on', label: 'On' },
        { value: 'off', label: 'Off' }
      ]}
      value={prefs.holdToShape ? 'on' : 'off'}
      onchange={(v) => prefs.update({ holdToShape: v === 'on' })}
    />
  </div>
  <div class="hold-shapes-block">
    <div class="hold-shapes-label">Recognized shapes</div>
    <div class="tool-toggles">
      {#each HOLD_SHAPE_KINDS as kind (kind)}
        {const enabled = $derived(prefs.holdShapes[kind])}
        <button
          type="button"
          class={['tool-chip', { enabled }]}
          aria-pressed={enabled}
          disabled={!prefs.holdToShape}
          onclick={() => prefs.toggleHoldShape(kind)}
        >
          {#if enabled}<Check size={13} strokeWidth={2.2} />{/if}
          <span>{HOLD_SHAPE_LABELS[kind]}</span>
        </button>
      {/each}
    </div>
  </div>
</div>

<div class="block">
  <div class="row-label">Visible toolbar tools</div>
  <div class="row-desc">Enable or hide any tool in the bottom bar to keep your workspace clean.</div>
  <div class="tool-toggles">
    {#each TOGGLEABLE_TOOLS as tool (tool.id)}
      {const enabled = $derived(!prefs.hiddenTools.includes(tool.id))}
      <button
        type="button"
        class={['tool-chip', { enabled }]}
        aria-pressed={enabled}
        onclick={() => prefs.toggleTool(tool.id)}
      >
        {#if enabled}<Check size={13} strokeWidth={2.2} />{/if}
        <span>{tool.label}</span>
      </button>
    {/each}
  </div>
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
