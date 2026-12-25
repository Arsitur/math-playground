<!--
@component Things in three dimensions: a box with its axes, and everything that is in it. From
outside it only answers to where the pointer is, and its points can be dragged. Gone into, it turns
in the hand, and the wheel or two fingers come closer.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { board } from '../../board/current.svelte';
  import Canvas from '../../board/Canvas.svelte';
  import { surface } from '../../board/surface';
  import type { Point, SpaceObject } from '../../board/types';
  import Mover from '../Mover.svelte';
  import Readout from '../Readout.svelte';
  import Unfinished from '../Unfinished.svelte';
  import { Explorer } from './explorer';
  import Points from './Points.svelte';
  import { Scene, scenes } from './scene.svelte';
  import { stage } from './stage.svelte';

  let { object }: { object: SpaceObject } = $props();

  // svelte-ignore state_referenced_locally
  const { id } = object;
  const space = () => object;
  const inside = $derived(board.inside === id);
  const selected = $derived(board.selection.length === 1 && board.selection[0] === id);
  let over = $state(false);
  let taken = $state(false);
  let root: HTMLElement;

  const scene = new Scene(space, {
    isInside: () => inside,
    isBusy: () => taken || board.camera.moving || surface()?.dragging === true
  });
  const explorer = new Explorer(space);
  void stage.load();
  onMount(() => {
    scenes.set(id, scene);
    return () => scenes.get(id) === scene && scenes.delete(id);
  });

  const place = (e: MouseEvent): Point => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: x - object.x, y: y - object.y };
  };

  /** A finger that has not moved this far only points, in CSS pixels. */
  const STILL = 7;
  let tapped: { id: number; x: number; y: number } | null = null;

  function move(e: PointerEvent) {
    if (tapped?.id === e.pointerId && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) > STILL) {
      tapped = null;
    }
    if (explorer.busy) explorer.move(e.pointerId, place(e));
    else if (e.pointerType !== 'touch') scene.pointer = place(e);
  }

  function leave(e: PointerEvent) {
    // a finger leaves whenever it is lifted, and what it has found stays there to be read
    if (e.pointerType === 'touch') return;
    scene.pointer = null;
    over = false;
  }

  function press(e: PointerEvent) {
    if (!inside || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest('[data-grab]')) return;
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    tapped = e.pointerType === 'touch' && !explorer.busy ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    scene.pointer = null;
    explorer.press(e.pointerId, place(e));
    taken = true;
  }

  function lift(e: PointerEvent) {
    explorer.lift(e.pointerId);
    taken = explorer.busy;
    if (tapped?.id === e.pointerId || (e.pointerType !== 'touch' && !taken && over)) scene.pointer = place(e);
    tapped = null;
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
    if (!untrack(() => over)) scene.pointer = null;
  });
  onDestroy(() => {
    explorer.stop();
    scene.free();
  });

  const near = $derived.by(() => {
    if (!scene.hit) return null;
    const [x, y] = scene.lens.project(scene.hit.at);
    return { x, y, says: scene.hit.says };
  });
</script>

<!-- the keyboard turns the space from its panel -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="space"
  bind:this={root}
  data-fingers={inside ? 'all' : undefined}
  style:cursor={inside ? (taken ? 'grabbing' : 'grab') : undefined}
  onpointerenter={(e) => (over = e.pointerType !== 'touch')}
  onpointermove={move}
  onpointerleave={leave}
  onpointerdown={press}
  onpointerup={lift}
  onpointercancel={lift}
  onwheel={wheel}
>
  <Canvas box={object} paint={scene.paint} />
  {#if stage.problem}<p>{stage.problem}</p>{/if}
  <Unfinished what={scene.unfinished} />
  <Points {object} {scene} awake={over || inside || selected} />
  {#if near}<Readout {near} size={object} color={scene.hit?.drawn.color} />{/if}
  {#if scene.moves && (over || inside || selected || scene.progress < 1)}
    <Mover progress={scene.progress} steps={scene.steps} onprogress={(p) => (scene.progress = p)} />
  {/if}
</div>

<style>
  .space {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
  }

  p {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 12px;
    color: var(--muted);
    font-size: 14px;
    text-align: center;
  }
</style>
