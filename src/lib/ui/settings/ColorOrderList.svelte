<!-- @component Drag-and-drop and arrow-button color palette ordering list. -->
<script lang="ts">
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import type { Color } from '../../board/types';
  import { prefs } from '../../theme/prefs.svelte';
  import { theme } from '../../theme/theme.svelte';

  let dragIndex = $state<number | null>(null);
  let overIndex = $state<number | null>(null);

  function onDragStart(i: number, e: DragEvent) {
    dragIndex = i;
    e.dataTransfer?.setData('text/plain', String(i));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }
  function onDragOver(i: number, e: DragEvent) {
    if (dragIndex === null) return;
    e.preventDefault();
    overIndex = i;
  }
  function onDrop(i: number, e: DragEvent) {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== i) prefs.moveColor(dragIndex, i);
    dragIndex = null;
    overIndex = null;
  }
  function onDragEnd() {
    dragIndex = null;
    overIndex = null;
  }

  function hexOf(c: Color): string {
    const v = prefs.palette[c] ?? theme.colors[c] ?? '#888888';
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#888888';
  }
</script>

<div class="block">
  <div class="block-head">
    <div>
      <div class="row-label">Color order & custom palette</div>
      <div class="row-desc">Drag rows (or use arrows) to put your favorites first in the toolbar and on keys 1–9, 0.</div>
    </div>
    <button type="button" class="btn-ghost" onclick={() => prefs.resetColors()}>Reset colors</button>
  </div>
  <div class="palette-list">
    {#each prefs.colorOrder as c, i (c)}
      <div
        class={[
          'pal-row',
          {
            dragging: dragIndex === i,
            over: overIndex === i && dragIndex !== i,
            inbar: prefs.showToolbarColors && i < prefs.toolbarColorCount
          }
        ]}
        role="listitem"
        draggable="true"
        ondragstart={(e) => onDragStart(i, e)}
        ondragover={(e) => onDragOver(i, e)}
        ondrop={(e) => onDrop(i, e)}
        ondragend={onDragEnd}
      >
        <span class="grip" aria-hidden="true">
          <GripVertical size={15} strokeWidth={1.75} />
        </span>
        <input
          type="color"
          class="picker"
          aria-label="Pick color for {c}"
          value={hexOf(c)}
          oninput={(e) => prefs.setPaletteColor(c, e.currentTarget.value)}
        />
        <span class="pal-name">{c}</span>
        {#if prefs.showToolbarColors && i < prefs.toolbarColorCount}
          <span class="bar-badge">Toolbar</span>
        {/if}
        <span class="pal-hex">{hexOf(c)}</span>
        <div class="move-btns">
          <button
            type="button"
            class="mini-btn"
            aria-label="Move {c} up"
            disabled={i === 0}
            onclick={() => prefs.moveColor(i, i - 1)}
          >
            <ArrowUp size={12} strokeWidth={2} />
          </button>
          <button
            type="button"
            class="mini-btn"
            aria-label="Move {c} down"
            disabled={i === prefs.colorOrder.length - 1}
            onclick={() => prefs.moveColor(i, i + 1)}
          >
            <ArrowDown size={12} strokeWidth={2} />
          </button>
        </div>
      </div>
    {/each}
  </div>
</div>
