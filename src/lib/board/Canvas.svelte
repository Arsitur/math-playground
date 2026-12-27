<!--
@component A canvas that fills an object and is always as sharp as the screen, however close the
camera is. `paint` works in board units from the corner of the object, and runs again when
anything reactive it reads has changed.

- `box`: the object
- `paint(ctx, { w, h })`: draws. The canvas is empty when it is called

While the camera zooms the picture is only stretched; it is painted again when the camera rests.
Of something much larger than the screen only the part around the screen is painted.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { devicePixelRatio } from 'svelte/reactivity/window';
  import { isIPad } from '../ui/keys';
  import { board } from './current.svelte';
  import type { Box } from './types';

  interface Props {
    box: Box;
    paint: (ctx: CanvasRenderingContext2D, size: { w: number; h: number }) => void;
  }
  let { box, paint }: Props = $props();

  /** More pixels than this are slow everywhere, and an iPad refuses twice as many. */
  const IPAD = isIPad();
  const MOST = IPAD ? 4e6 : 8e6;
  const LONGEST = 8000;
  /** Finer than this, nobody sees a difference. */
  const SHARPEST = 3;
  /** Room around the screen that is painted too, as a part of its size. */
  const AROUND = 0.4;

  let canvas: HTMLCanvasElement;

  const w = $derived(Math.max(1, box.w));
  const h = $derived(Math.max(1, box.h));
  /** Pixels of the canvas for one unit of the board. */
  const scale = $derived(board.camera.rest * Math.min(devicePixelRatio.current ?? 1, SHARPEST));
  const whole = $derived(w * h * scale * scale <= MOST && Math.max(w, h) * scale <= LONGEST);

  /** Where the screen was when the camera last stood still. */
  let seen = $state.raw<Box | null>(null);
  $effect(() => {
    if (whole) return;
    seen = untrack(() => board.camera.view);
    return board.camera.onRest(() => (seen = board.camera.view));
  });

  /** The part that is painted, in board units from the corner of the object. */
  const part = $derived.by((): Box => {
    if (whole || !seen) return { x: 0, y: 0, w, h };
    const [wide, high] = [seen.w * AROUND, seen.h * AROUND];
    const x = Math.min(Math.max(seen.x - wide - box.x, 0), w);
    const y = Math.min(Math.max(seen.y - high - box.y, 0), h);
    return {
      x,
      y,
      w: Math.max(Math.min(seen.x + seen.w + wide - box.x, w) - x, 1),
      h: Math.max(Math.min(seen.y + seen.h + high - box.y, h) - y, 1)
    };
  });
  /** The same as text, so that moving the object does not paint it again. */
  const place = $derived([part.x, part.y, part.w, part.h].join());

  $effect(() => {
    const [x, y, wide, high] = place.split(',').map(Number);
    // the screen itself can still be too much for one canvas
    const most = Math.sqrt((IPAD ? MOST : 1.6 * MOST) / (wide * high));
    const fine = Math.min(scale, most, LONGEST / Math.max(wide, high));
    const width = Math.max(1, Math.round(wide * fine));
    const height = Math.max(1, Math.round(high * fine));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    // whole pixels on both sides, so the last ones may be a little wider than the others
    const [kx, ky] = [width / wide, height / high];
    ctx.setTransform(kx, 0, 0, ky, -x * kx, -y * ky);
    paint(ctx, { w, h });
  });
</script>

<canvas
  bind:this={canvas}
  aria-hidden="true"
  style:left="{part.x}px"
  style:top="{part.y}px"
  style:width="{part.w}px"
  style:height="{part.h}px"
></canvas>

<style>
  canvas {
    position: absolute;
    display: block;
    pointer-events: none;
  }
</style>
