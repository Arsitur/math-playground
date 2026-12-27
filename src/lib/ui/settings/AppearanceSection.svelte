<!-- @component Presets, accent/paper color pickers, toolbar color count, and palette order. -->
<script lang="ts">
  import { prefs, THEME_PRESETS } from '../../theme/prefs.svelte';
  import { theme } from '../../theme/theme.svelte';
  import Segmented from '../Segmented.svelte';
  import ColorOrderList from './ColorOrderList.svelte';

  const ACCENT_SWATCHES = ['#58c4dd', '#1b7a99', '#5cd0b3', '#83c167', '#f0ac5f', '#e58bc9', '#b89ae0', '#fc6255'];
</script>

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

<div class="row">
  <div class="row-copy">
    <div class="row-label">Toolbar colors</div>
    <div class="row-desc">Show or hide the color strip, and choose how many appear (1–10).</div>
  </div>
  <div class="color-controls">
    <Segmented
      label="Show toolbar colors"
      options={[
        { value: 'show', label: 'Show' },
        { value: 'hide', label: 'Hide' }
      ]}
      value={prefs.showToolbarColors ? 'show' : 'hide'}
      onchange={(v) => prefs.setToolbarColors(v === 'show')}
    />
    {#if prefs.showToolbarColors}
      <div class="count-wrap">
        <button
          type="button"
          class="step-btn"
          aria-label="Fewer colors"
          disabled={prefs.toolbarColorCount <= 1}
          onclick={() => prefs.setToolbarColors(true, prefs.toolbarColorCount - 1)}
        >−</button>
        <span class="count-num">{prefs.toolbarColorCount}</span>
        <button
          type="button"
          class="step-btn"
          aria-label="More colors"
          disabled={prefs.toolbarColorCount >= 10}
          onclick={() => prefs.setToolbarColors(true, prefs.toolbarColorCount + 1)}
        >+</button>
      </div>
    {/if}
  </div>
</div>

<ColorOrderList />
