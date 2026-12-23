<!-- @component What there is to know about the place somebody points at: `x = 1.2`, `f = 1.44`. -->
<script lang="ts">
  import type { Color } from '../../board/types';
  import type { Near } from '../../draw/picture';
  import { cssColor } from '../../theme/theme.svelte';
  import { numberText } from '../../ui/math/numbers';
  import { markup } from '../../ui/math/render';
  import { nameLatex } from '../../ui/math/words';
  import type { Scene } from './scene.svelte';

  let { scene, near, color }: { scene: Scene; near: Near; color: Color } = $props();

  let w = $state(0);
  let h = $state(0);

  /** Words that are not names of anything on the board. */
  const WORDS = new Set(['area', 'length', 'slope', 'value']);
  const isWord = (name: string) => WORDS.has(name) || /\s/.test(name);

  const GAP = 12;
  /** Above and to the right, unless that is outside. */
  const place = $derived.by(() => {
    const { frame } = scene;
    const right = near.x + GAP + w <= frame.w;
    const above = near.y - GAP - h >= 0;
    return {
      x: right ? near.x + GAP : Math.max(0, near.x - GAP - w),
      y: above ? near.y - GAP - h : Math.min(near.y + GAP, frame.h - h)
    };
  });
</script>

<div
  class="readout"
  bind:offsetWidth={w}
  bind:offsetHeight={h}
  style:translate="{place.x}px {place.y}px"
>
  {#each near.says as [name, value], i (i)}
    <span class="name" style:color={i === 1 ? cssColor(color) : undefined}>
      {#if isWord(name)}{name}{:else}{@html markup(nameLatex(name), false)}{/if}
    </span>
    <span>= {numberText(value, 5)}</span>
  {/each}
</div>

<style>
  .readout {
    position: absolute;
    top: 0;
    left: 0;
    display: grid;
    grid-template-columns: auto auto;
    gap: 0 5px;
    padding: 4px 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    font: 15px/1.35 var(--font-board);
    white-space: nowrap;
    pointer-events: none;
  }

  .name {
    text-align: right;
  }
</style>
