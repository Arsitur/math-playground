<!--
@component What a walk looks like on the board: the way as one line through its stations, which are
lit and numbered, while everything else steps back behind a veil.
-->
<script lang="ts">
  import { Tween } from 'svelte/motion';
  import { board } from '../../board/current.svelte';
  import type { BoardObject, Point } from '../../board/types';
  import { theme } from '../../theme/theme.svelte';
  import { curveBetween } from '../threads/path';
  import { boxOf } from '../view';
  import { walk } from './walk.svelte';
  import type { Step } from './way';

  /** How much of the rest still shows through. */
  const VEIL = 0.82;
  /** Room around a station, and how round its corners are. In CSS pixels. */
  const PAD = 9;
  const ROUND = 12;
  const DISC = 10.5;

  let canvas = $state<HTMLCanvasElement>();
  const light = new Tween(0, { duration: 220 });
  $effect(() => {
    void light.set(walk.on ? 1 : 0);
  });

  interface Station {
    object: BoardObject;
    step: Step;
  }
  let last: { stations: readonly Station[]; at: number | null } = { stations: [], at: null };
  /** While it fades away it shows what was there. */
  const seen = $derived.by(() => {
    if (!walk.on) return last;
    const stations = walk.steps.flatMap((step) => {
      const object = board.get(step.id);
      return object ? [{ object, step }] : [];
    });
    return (last = { stations, at: walk.at });
  });
  const shows = $derived(walk.on || light.current > 0);

  $effect(() => {
    if (!canvas) return;
    const { w, h } = board.camera.screen;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const [width, height] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint(ctx, w, h);
  });

  function paint(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const { colors } = theme;
    const { camera } = board;
    const { stations, at } = seen;
    const place = (p: Point) => camera.toScreen(p);
    const holes = stations.map(({ object }) => {
      const b = camera.boxToScreen(boxOf(object));
      return { x: b.x - PAD, y: b.y - PAD, w: b.w + 2 * PAD, h: b.h + 2 * PAD };
    });
    const outline = (i: number) => {
      const { x, y, w, h } = holes[i];
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, Math.min(ROUND, w / 2, h / 2));
    };

    ctx.globalCompositeOperation = 'copy';
    ctx.globalAlpha = VEIL;
    ctx.fillStyle = colors.paper;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    ctx.lineCap = 'round';
    ctx.lineWidth = 2.5;
    for (let i = 1; i < stations.length; i++) {
      const curve = curveBetween(stations[i - 1].object, stations[i].object);
      const [from, near, far, to] = [curve.from, curve.near, curve.far, curve.to].map(place);
      ctx.strokeStyle = at === null || i <= at ? colors.accent : colors.faint;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.bezierCurveTo(near.x, near.y, far.x, far.y, to.x, to.y);
      ctx.stroke();
    }

    // the line passes under whatever it does not lead to
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    holes.forEach((_, i) => {
      outline(i);
      ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-over';

    if (at !== null && holes[at]) {
      outline(at);
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.accent;
      ctx.stroke();
    }

    ctx.font = `600 12px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    stations.forEach(({ step }, i) => {
      const { x, y } = holes[i];
      const [cx, cy] = [x + 1, y + 1];
      const isPast = at === null || i <= at;
      ctx.beginPath();
      ctx.arc(cx, cy, DISC, 0, 2 * Math.PI);
      ctx.fillStyle = isPast && !step.guess ? colors.accent : colors.surface;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isPast ? colors.accent : colors.faint;
      ctx.stroke();
      ctx.fillStyle = isPast && !step.guess ? colors.paper : isPast ? colors.accent : colors.muted;
      ctx.fillText(String(i + 1), cx, cy + 0.5);
    });
  }
</script>

{#if shows}
  <canvas bind:this={canvas} style:opacity={light.current} aria-hidden="true"></canvas>
{/if}

<style>
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>
