<!--
@component A few words next to a place in an object, about what somebody points at. In two columns:
the names, and what they are.

- `near`: the place, in board units from the corner of the object
- `size`: of the object. The words stay inside
- `under`: they stand below the place, in the middle, and may leave the object
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Point } from '../board/types';

  interface Props {
    near: Point;
    size: { w: number; h: number };
    under?: boolean;
    children: Snippet;
  }
  let { near, size, under = false, children }: Props = $props();

  let w = $state(0);
  let h = $state(0);

  const GAP = 12;
  /** Above and to the right, unless that is outside. */
  const place = $derived.by(() => {
    if (under) return { x: near.x - w / 2, y: near.y };
    const right = near.x + GAP + w <= size.w;
    const above = near.y - GAP - h >= 0;
    return {
      x: right ? near.x + GAP : Math.max(0, near.x - GAP - w),
      y: above ? near.y - GAP - h : Math.min(near.y + GAP, size.h - h)
    };
  });
</script>

<div
  class="bubble"
  bind:offsetWidth={w}
  bind:offsetHeight={h}
  style:translate="{place.x}px {place.y}px"
>
  {@render children()}
</div>

<style>
  .bubble {
    position: absolute;
    top: 0;
    left: 0;
    display: grid;
    grid-template-columns: auto auto;
    gap: 0 5px;
    width: max-content;
    padding: 4px 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    font: 15px/1.35 var(--font-board);
    white-space: nowrap;
    pointer-events: none;
  }
</style>
