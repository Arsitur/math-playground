<!--
@component Number lines under one another, and where a point on the first one goes from line to
line. From outside its point and its step can be dragged. Gone into, every line can be moved along
and zoomed.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { board } from '../../board/current.svelte';
  import Canvas from '../../board/Canvas.svelte';
  import type { MapsObject, Point } from '../../board/types';
  import { fade } from '../../draw/colors';
  import type { Ctx } from '../../draw/picture';
  import { theme } from '../../theme/theme.svelte';
  import Mover from '../Mover.svelte';
  import Unfinished from '../Unfinished.svelte';
  import { Explorer } from './explorer';
  import Handles from './Handles.svelte';
  import { AIR } from './layout';
  import {
    paintAway,
    paintCrowd,
    paintDot,
    paintLine,
    paintNumbers,
    paintStep,
    paintWay
  } from './paint';
  import { Scene } from './scene.svelte';
  import Words from './Words.svelte';

  let { object }: { object: MapsObject } = $props();

  // svelte-ignore state_referenced_locally
  const { id } = object;
  const maps = () => object;
  const scene = new Scene(maps);
  const explorer = new Explorer(maps, scene);
  scene.settle();
  $effect(() => scene.follow());

  const inside = $derived(board.inside === id);
  const selected = $derived(board.selection.length === 1 && board.selection[0] === id);
  let over = $state(false);
  let taken = $state(false);

  // ——— painting ———

  /** Only what is next to the lines may be painted: a curve can lead far away. */
  function within(ctx: Ctx, { left, right }: { left: number; right: number }, paint: () => void) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left - AIR, 0, right - left + 2 * AIR, scene.h);
    ctx.clip();
    paint();
    ctx.restore();
  }

  function paint(ctx: Ctx) {
    const { colors } = theme;
    ctx.scale(scene.scale, scene.scale);
    const { lines, layout, axes, ticks, here, there, mode, states } = scene;
    const { ys, main, lens } = layout;
    const color = (i: number) => colors[lines[i].color];
    // as long as nobody knows where it goes there is nothing on a line
    const numbers = () =>
      ys.forEach((y, i) => states[i] !== 'nothing' && paintNumbers(ctx, axes[i], ticks[i], y, colors));
    if (mode === 'all') {
      const xs = scene.many.map((us, i) => us.map((u) => axes[i].x(u)));
      const from = lines.map((l) => l.from);
      const at = scene.progress * (lines.length - 1);
      ys.forEach((y) => paintLine(ctx, main, y, colors));
      const { chosen } = scene;
      within(ctx, main, () => paintCrowd(ctx, { xs, from, ys, at, chosen, states }, colors));
      numbers();
      return;
    }

    const steps = mode === 'neighbours' && lines.length > 1;
    const a = here.map((u, i) => axes[i].x(u));
    const b = steps ? there.map((u, i) => axes[i].x(u)) : null;
    within(ctx, main, () => {
      lines.forEach(({ from }, i) => {
        // there is no way from where something is now to where another one was before
        if (from < 0 || states[from] !== 'now' || states[i] !== 'now') return;
        const [up, down] = [from, i].map((k) => ({ a: a[k], b: b?.[k] ?? null, y: ys[k] }));
        paintWay(ctx, up, down, color(i));
      });
    });
    ys.forEach((y) => paintLine(ctx, main, y, colors));
    numbers();
    ys.forEach((y, i) => {
      if (states[i] === 'nothing') return;
      if (states[i] === 'before') {
        if (axes[i].has(a[i])) paintDot(ctx, a[i], y, fade(color(i), 0.4), colors);
      } else if (axes[i].has(a[i])) {
        if (b) within(ctx, main, () => paintStep(ctx, a[i], b[i], y, color(i), colors));
        paintDot(ctx, a[i], y, color(i), colors);
      } else if (Number.isFinite(a[i])) paintAway(ctx, axes[i], a[i], y, color(i));
    });

    const { zoom, steps: d } = scene;
    if (!lens || !zoom) return;
    const end = d.map((u) => zoom.zero + u * zoom.k);
    ctx.globalAlpha = scene.open;
    within(ctx, lens, () => {
      lines.forEach(({ from }, i) => {
        if (from < 0) return;
        const [up, down] = [from, i].map((k) => ({ a: zoom.zero, b: end[k], y: ys[k] }));
        paintWay(ctx, up, down, color(i));
      });
      ys.forEach((y, i) => {
        paintLine(ctx, lens, y, colors);
        paintStep(ctx, zoom.zero, end[i], y, color(i), colors);
        if (Number.isFinite(d[i])) paintDot(ctx, zoom.zero, y, color(i), colors);
      });
    });
  }

  // ——— moving the numbers ———

  let root: HTMLElement;

  const place = (e: MouseEvent): Point => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: (x - object.x) / scene.scale, y: (y - object.y) / scene.scale };
  };

  /** Heard on the way down: the board has to know that a finger is taken before it hears of it. */
  function press(e: PointerEvent) {
    if (!inside || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest('[data-grab]')) return;
    // all fingers are for the lines now, and none for the board
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    explorer.press(e.pointerId, place(e));
    taken = true;
  }

  function move(e: PointerEvent) {
    if (explorer.busy) explorer.move(e.pointerId, place(e));
    else if (e.pointerType !== 'touch') scene.lookAt(place(e));
  }

  function lift(e: PointerEvent) {
    explorer.lift(e.pointerId);
    taken = explorer.busy;
  }

  function leave(e: PointerEvent) {
    over = false;
    // what a finger has chosen stays until it chooses something else
    if (e.pointerType !== 'touch') scene.lookAt(null);
  }

  function wheel(e: WheelEvent) {
    if (!inside) return;
    e.preventDefault();
    explorer.wheel(e, place(e));
  }

  $effect(() => {
    if (inside) return;
    explorer.stop();
    taken = false;
  });
  onDestroy(() => {
    explorer.stop();
    scene.stop();
  });
</script>

<!-- for the keyboard there is the panel, where every range can be typed -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  class="maps"
  data-fingers={inside ? 'all' : undefined}
  bind:this={root}
  style:cursor={inside ? (taken ? 'grabbing' : 'grab') : undefined}
  onpointerenter={(e) => (over = e.pointerType !== 'touch')}
  onpointermove={move}
  onpointerleave={leave}
  onpointerdowncapture={press}
  onpointerup={lift}
  onpointercancel={lift}
  onwheel={wheel}
  onclick={(e) => scene.lookAt(place(e))}
>
  <Canvas box={object} {paint} />
  <Unfinished what={scene.unfinished} isBelow />
  <div class="words" style:width="{scene.w}px" style:height="{scene.h}px" style:scale={scene.scale}>
    <Words {scene} />
    <Handles {object} {scene} />
    {#if scene.mode === 'all' && scene.lines.length > 1 && (over || inside || selected || scene.progress < 1)}
      <Mover
        progress={scene.progress}
        steps={scene.lines.length - 1}
        onprogress={(p) => (scene.progress = p)}
      />
    {/if}
  </div>
</div>

<style>
  .maps {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
  }

  .words {
    position: absolute;
    inset: 0 auto auto 0;
    transform-origin: 0 0;
  }
</style>
