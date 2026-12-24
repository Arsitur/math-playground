<!--
@component The points of a plane that can be dragged: those whose coordinates are numbers somebody
wrote. Dragging one writes other numbers, here or in the line where they are defined. The points
themselves are painted with everything else; a soft ring around them says "take me". Where nothing
is painted, like at the corner of a rectangle, the ring is only there when somebody comes close.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import type { Gesture } from '../../board/store.svelte';
  import type { PlaneObject } from '../../board/types';
  import { cssColor } from '../../theme/theme.svelte';
  import { numberText } from '../../ui/math/numbers';
  import type { Held, Scene } from './scene.svelte';

  interface Props {
    object: PlaneObject;
    scene: Scene;
    /** Somebody points at the plane or has chosen it, so everything that can be moved shows. */
    awake: boolean;
  }
  let { object, scene, awake }: Props = $props();

  /** One step of a dragged number is at least this long on screen, in CSS pixels. */
  const STEP = 3;
  /** How far a grid line reaches out for a point. */
  const REACH = 5;

  const seen = $derived.by(() => {
    const { frame, points } = scene;
    return points
      .filter(({ part, key }) => !part || awake || scene.held === key)
      .map((p) => ({ ...p, left: frame.x(p.at[0]), top: frame.y(p.at[1]) }))
      .filter(({ left, top }) => left >= -4 && top >= -4 && left <= frame.w + 4 && top <= frame.h + 4);
  });

  let drag: { gesture: Gesture; row: string; i: number; dx: number; dy: number } | null = null;

  /** Puts the numbers behind a point where the point is. Each on its own: they may share a line. */
  function put({ row, i }: Pick<Held, 'row' | 'i'>, u: number, v: number, gesture: Gesture, reach: number) {
    for (const [axis, to] of [
      ['x', u],
      ['y', v]
    ] as const) {
      const grip = live.handles(row)[i]?.[axis];
      if (!grip) continue;
      const value = scene.round(to, axis, { step: STEP, reach }) - (grip.zero ?? 0);
      live.tune(grip, Number(value.toPrecision(12)) + 0, gesture);
    }
  }

  const place = (e: PointerEvent) => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: x - object.x, y: y - object.y };
  };

  function press(e: PointerEvent, p: (typeof seen)[number]) {
    if (e.button !== 0) return;
    // for the plane and the board nothing has happened
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    target.focus({ preventScroll: true });
    const { x, y } = place(e);
    const { row, i, key, left, top } = p;
    drag = { gesture: board.gesture('Move a point'), row, i, dx: x - left, dy: y - top };
    scene.held = key;
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    e.stopPropagation();
    const { x, y } = place(e);
    const { frame } = scene;
    put(drag, frame.u(x - drag.dx), frame.v(y - drag.dy), drag.gesture, e.shiftKey ? 0 : REACH);
  }

  function lift() {
    if (!drag) return;
    drag.gesture.commit();
    drag = null;
    scene.held = null;
  }

  const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1]
  };

  function key(e: KeyboardEvent, p: Held) {
    const way = ARROWS[e.key];
    if (!way) return;
    e.preventDefault();
    e.stopPropagation();
    const by = ((e.shiftKey ? 10 : 2) * STEP) / board.camera.z;
    const { kx, ky } = scene.frame;
    const [u, v] = p.at;
    const gesture = board.gesture('Move a point', { joins: `point ${p.key}` });
    put(p, u + (way[0] * by) / kx, v + (way[1] * by) / ky, gesture, 0);
    gesture.commit();
  }

  onDestroy(lift);
</script>

{#each seen as p (p.key)}
  <button
    type="button"
    class={['point', { held: scene.held === p.key }]}
    data-grab
    aria-label="Point at {numberText(p.at[0], 4)}, {numberText(p.at[1], 4)}"
    style:left="{p.left}px"
    style:top="{p.top}px"
    style:color={cssColor(p.color)}
    style:cursor={p.x && p.y ? 'move' : p.x ? 'ew-resize' : 'ns-resize'}
    onpointerdown={(e) => press(e, p)}
    onpointermove={move}
    onpointerup={lift}
    onpointercancel={lift}
    onkeydown={(e) => key(e, p)}
  ></button>
{/each}

<style>
  .point {
    position: absolute;
    width: 26px;
    height: 26px;
    margin: -13px 0 0 -13px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    touch-action: none;
  }

  .point::after {
    position: absolute;
    inset: 2px;
    border-radius: 50%;
    background: currentColor;
    content: '';
    opacity: 0.2;
    transition:
      opacity var(--fast),
      scale var(--fast);
  }

  .held::after {
    opacity: 0.36;
    scale: 1.2;
  }

  /* the ring is the focus as well */
  .point:focus-visible {
    outline: none;
  }

  .point:focus-visible:not(.held)::after {
    opacity: 0.55;
  }

  @media (hover: hover) {
    .point:hover:not(.held)::after {
      opacity: 0.36;
    }
  }

  @media (pointer: coarse) {
    .point {
      width: 44px;
      height: 44px;
      margin: -22px 0 0 -22px;
    }

    .point::after {
      inset: 9px;
    }
  }
</style>
