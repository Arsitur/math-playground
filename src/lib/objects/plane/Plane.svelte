<!--
@component A plane with its axes, and everything that is drawn on it. From outside it only answers
to where the pointer is, and its points can be dragged. Gone into, it can be moved around, zoomed,
and pulled longer along one of its axes.
-->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { board } from '../../board/current.svelte';
  import Canvas from '../../board/Canvas.svelte';
  import { surface } from '../../board/surface';
  import type { PlaneObject, Point } from '../../board/types';
  import type { Ctx, Near } from '../../draw/picture';
  import { theme } from '../../theme/theme.svelte';
  import Mover from '../Mover.svelte';
  import Readout from '../Readout.svelte';
  import Unfinished from '../Unfinished.svelte';
  import { Explorer } from './explorer';
  import Labels from './Labels.svelte';
  import { pointing } from './pointing.svelte';
  import Points from './Points.svelte';
  import { Scene, scenes, type Drawn, type Hit } from './scene.svelte';

  let { object }: { object: PlaneObject } = $props();

  // svelte-ignore state_referenced_locally
  const { id } = object;
  const plane = () => object;
  const scene = new Scene(plane);
  const explorer = new Explorer(plane, scene);
  onMount(() => {
    scenes.set(id, scene);
    return () => scenes.get(id) === scene && scenes.delete(id);
  });

  const inside = $derived(board.inside === id);
  const selected = $derived(board.selection.length === 1 && board.selection[0] === id);
  let over = $state(false);
  let taken = $state(false);

  // ——— pointing ———

  /** Close enough to a line to mean it, in CSS pixels. */
  const REACH = { mouse: 22, touch: 30 };

  /** Where the pointer is, in board units from the corner of the plane. */
  let pointer = $state.raw<Point | null>(null);
  /** The line a finger slides along. */
  let traced = $state.raw<Drawn | null>(null);
  /** That finger. */
  let tracer: { id: number; at: Point } | null = null;

  const quiet = $derived(taken || board.camera.moving || surface()?.dragging === true);
  const hit = $derived.by((): Hit | null => {
    if (scene.held !== null) return heldAt(scene.held);
    if (!pointer || quiet) return null;
    if (traced) {
      const line = scene.drawn.find((d) => d.row === traced!.row && d.view === traced!.view) ?? null;
      const u = scene.frame.u(pointer.x);
      const near = line && scene.at(line.picture, u, namesOf(line));
      return near && { drawn: line, near };
    }
    return scene.near(pointer.x, pointer.y, REACH.mouse / board.camera.z);
  });

  /** A point that is being dragged says where it is, wherever the pointer is. */
  function heldAt(key: string): Hit | null {
    const point = scene.points.find((p) => p.key === key);
    const drawn = scene.drawn.find((d) => d.row.id === point?.row);
    if (!point || !drawn) return null;
    const [u, v] = point.at;
    const [across, up] = object.names;
    const says = [
      [across, u],
      [up, v]
    ] as const;
    return { drawn, near: { x: scene.frame.x(u), y: scene.frame.y(v), off: 0, says } };
  }

  const namesOf = ({ name, view }: Drawn): readonly [string, string] => [
    view.k === 'curve' ? view.name : object.names[0],
    name ?? object.names[1]
  ];

  /** The same place on the first axis, pointed at in a plane that shares it. */
  const echoes = $derived.by((): Hit[] => {
    const { at } = pointing;
    if (!at || at.from === id || at.tie !== object.tie?.x) return [];
    return scene.drawn.flatMap((drawn) => {
      const near = drawn.picture.over && scene.at(drawn.picture, at.u, namesOf(drawn));
      return near ? [{ drawn, near }] : [];
    });
  });
  const hits = $derived(hit ? [hit] : echoes);

  $effect(() => {
    const tie = object.tie?.x;
    if (tie === undefined || !hit || hit.near.off === Infinity) return;
    pointing.at = { tie, from: id, u: scene.frame.u(hit.near.x) };
    return () => {
      if (pointing.at?.from === id) pointing.at = null;
    };
  });

  const place = (e: MouseEvent): Point => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: x - object.x, y: y - object.y };
  };

  function move(e: PointerEvent) {
    const at = place(e);
    if (tracer?.id === e.pointerId) tracer.at = at;
    if (explorer.busy) explorer.move(e.pointerId, at);
    else if (e.pointerType !== 'touch' || traced) pointer = at;
    if (inside && !explorer.busy) grip = explorer.gripAt(at);
  }

  function leave() {
    pointer = null;
    over = false;
  }

  // ——— moving around in it ———

  let root: HTMLElement;
  let grip = $state<'x' | 'y' | null>(null);
  const cursor = $derived.by(() => {
    if (!inside) return undefined;
    if (taken) return grip ? undefined : 'grabbing';
    if (grip) return grip === 'x' ? 'ew-resize' : 'ns-resize';
    return hit && hit.near.off !== Infinity ? 'crosshair' : 'grab';
  });

  function press(e: PointerEvent) {
    if (!inside || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest('[data-grab]')) return;
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    const at = place(e);
    // with a second finger it is not about a line any more
    if (tracer) explorer.press(tracer.id, tracer.at);
    else if (e.pointerType === 'touch' && !explorer.busy && !explorer.gripAt(at)) {
      const near = scene.near(at.x, at.y, REACH.touch / board.camera.z);
      if (near?.drawn.picture.over && near.near.off !== Infinity) {
        traced = near.drawn;
        tracer = { id: e.pointerId, at };
        pointer = at;
        return;
      }
    }
    traced = null;
    tracer = null;
    pointer = null;
    explorer.press(e.pointerId, at);
    taken = true;
  }

  function lift(e: PointerEvent) {
    // what a finger has found stays there to be read
    traced = null;
    tracer = null;
    explorer.lift(e.pointerId);
    taken = explorer.busy;
    // a mouse is somewhere else now, also when it was a point that it has dragged there
    if (e.pointerType !== 'touch' && !taken && over) pointer = place(e);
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
    grip = null;
  });
  onDestroy(() => {
    explorer.stop();
    scene.stop();
  });

  // ——— painting what is pointed at ———

  const isReal = ({ off }: Near) => off !== Infinity;

  function paintHits(ctx: Ctx) {
    const { frame } = scene;
    const { colors } = theme;
    for (const { drawn, near } of hits) {
      const { x, y } = near;
      const line = drawn.picture.through?.(x, y);
      if (line) {
        ctx.strokeStyle = colors.paper;
        ctx.lineWidth = 5;
        ctx.stroke(line);
        ctx.strokeStyle = colors.ink;
        ctx.lineWidth = 2.25;
        ctx.stroke(line);
      }
      if (isReal(near) && object.axes) {
        // to the axes, where they can be seen
        const [ox, oy] = [frame.x(0), frame.y(0)];
        ctx.strokeStyle = colors.muted;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, Math.min(Math.max(oy, 0), frame.h));
        ctx.moveTo(x, y);
        ctx.lineTo(Math.min(Math.max(ox, 0), frame.w), y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.arc(x, y, isReal(near) ? 4.5 : 3, 0, 2 * Math.PI);
      ctx.fillStyle = isReal(near) ? drawn.brush.color : colors.ink;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.paper;
      ctx.stroke();
    }
  }
</script>

<!-- the keyboard moves the plane from its panel, where every range can be typed -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="plane"
  bind:this={root}
  data-fingers={inside ? 'all' : undefined}
  style:cursor
  onpointerenter={(e) => (over = e.pointerType !== 'touch')}
  onpointermove={move}
  onpointerleave={leave}
  onpointerdown={press}
  onpointerup={lift}
  onpointercancel={lift}
  onwheel={wheel}
>
  <Canvas box={object} paint={scene.paint} />
  {#if hits.length > 0}<Canvas box={object} paint={paintHits} />{/if}
  {#if !object.bare}<Labels {scene} hidden={hits.length > 0} />{/if}
  <Points {object} {scene} awake={over || inside || selected} />
  {#each hits as { drawn, near }, i (i)}
    <Readout {near} size={object} color={drawn.color} />
  {/each}
  {#if scene.moves && (over || inside || selected || scene.progress < 1)}
    <Mover progress={scene.progress} steps={scene.steps} onprogress={(p) => (scene.progress = p)} />
  {/if}
  <Unfinished what={scene.unfinished} />
</div>

<style>
  .plane {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
  }
</style>
