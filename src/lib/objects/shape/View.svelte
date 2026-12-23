<!-- @component A line, an arrow, a rectangle or an ellipse. -->
<script lang="ts">
  import { endOf } from '../../board/resize';
  import type { ShapeObject } from '../../board/types';
  import { cssColor } from '../../theme/theme.svelte';

  let { object }: { object: ShapeObject } = $props();

  const straight = $derived(object.kind === 'line' || object.kind === 'arrow');
  const a = $derived(relative(endOf(object, 'a')));
  const b = $derived(relative(endOf(object, 'b')));
  const dash = $derived(object.dash ? `${object.size * 3.5} ${object.size * 3}` : undefined);

  function relative(p: { x: number; y: number }) {
    return { x: p.x - object.x, y: p.y - object.y };
  }

  /** The two strokes of an arrow head, not longer than the arrow itself. */
  const head = $derived.by(() => {
    if (object.kind !== 'arrow') return '';
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long === 0) return '';
    const size = Math.min(7 + object.size * 2.6, long * 0.6);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const side = (turn: number) =>
      `${b.x - Math.cos(angle + turn) * size} ${b.y - Math.sin(angle + turn) * size}`;
    return `M ${side(0.5)} L ${b.x} ${b.y} L ${side(-0.5)}`;
  });
</script>

<svg
  width={Math.max(object.w, 1)}
  height={Math.max(object.h, 1)}
  style:color={cssColor(object.color)}
  stroke-width={object.size}
  aria-hidden="true"
>
  {#if straight}
    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke-dasharray={dash} />
    {#if head}<path d={head} />{/if}
  {:else if object.kind === 'rect'}
    <rect
      width={object.w}
      height={object.h}
      rx={Math.min(3, object.w / 2, object.h / 2)}
      stroke-dasharray={dash}
      class={{ fill: object.fill }}
    />
  {:else}
    <ellipse
      cx={object.w / 2}
      cy={object.h / 2}
      rx={object.w / 2}
      ry={object.h / 2}
      stroke-dasharray={dash}
      class={{ fill: object.fill }}
    />
  {/if}
</svg>

<style>
  svg {
    display: block;
    overflow: visible;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .fill {
    fill: currentColor;
    fill-opacity: 0.16;
  }
</style>
