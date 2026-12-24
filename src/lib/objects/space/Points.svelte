<!--
@component The points of a space that can be dragged: those whose coordinates are numbers somebody
wrote. A point moves at the height where it is, and a second, smaller grip on the thin line below it
moves it up and down. The points themselves are painted with everything else.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import type { Gesture } from '../../board/store.svelte';
  import type { SpaceObject } from '../../board/types';
  import { cssColor } from '../../theme/theme.svelte';
  import { numberText } from '../../ui/math/numbers';
  import { dot, unit, type V3 } from './lens';
  import { alongRay, heightUnder } from './near';
  import type { Held, Scene } from './scene.svelte';

  interface Props {
    object: SpaceObject;
    scene: Scene;
    /** Somebody points at the space or has chosen it, so everything that can be moved shows. */
    awake: boolean;
  }
  let { object, scene, awake }: Props = $props();

  /** One step of a dragged number is at least this long on screen, in CSS pixels. */
  const STEP = 3;
  /** How far a round number reaches out for a point. */
  const REACH = 5;
  /** Shorter than this on screen, the line below a point has no room for a grip of its own. */
  const ROOM = 46;

  type How = 'level' | 'up';
  interface Seen extends Held {
    how: How;
    left: number;
    top: number;
  }

  const isInside = (u: V3) => u.every((x) => Math.abs(x) <= 1.0001);

  const seen = $derived.by((): Seen[] => {
    const { lens, points, room } = scene;
    return points
      .filter(({ at, part, key }) => isInside(at) && (!part || awake || scene.held === key))
      .flatMap((p) => {
        const [left, top] = lens.project(p.at);
        const all: Seen[] = p.grips.x || p.grips.y || !p.grips.z ? [{ ...p, how: 'level', left, top }] : [];
        const isLast = p.grips.z && !all.length;
        if (!p.grips.z || (!awake && scene.held !== p.key && !isLast)) return all;
        const [footX, footY] = lens.project([p.at[0], p.at[1], room.base[2]]);
        const long = Math.hypot(footX - left, footY - top);
        // halfway down, or right above it when it is close to the floor
        const at = long >= ROOM ? { left: (left + footX) / 2, top: (top + footY) / 2 } : { left, top: top - ROOM / 2 - 4 };
        return [...all, { ...p, how: 'up', ...at }];
      });
  });

  let drag: { gesture: Gesture; row: string; i: number; how: How; from: V3; dx: number; dy: number } | null = null;
  let how = $state<How | null>(null);

  const AXES = ['x', 'y', 'z'] as const;

  /** Puts the numbers behind a point where the point is. Each on its own: they may share a line. */
  function put({ row, i }: Pick<Held, 'row' | 'i'>, to: V3, axes: readonly number[], gesture: Gesture, reach: number) {
    for (const k of axes) {
      const grip = live.handles(row)[i]?.[AXES[k]];
      if (!grip) continue;
      const u = Math.min(1, Math.max(-1, to[k]));
      const value = scene.round(scene.room.out(k, u), k, to, { step: STEP, reach }) - (grip.zero ?? 0);
      live.tune(grip, Number(value.toPrecision(12)) + 0, gesture);
    }
  }

  const place = (e: PointerEvent) => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: x - object.x, y: y - object.y };
  };

  function press(e: PointerEvent, p: Seen) {
    if (e.button !== 0) return;
    // for the space and the board nothing has happened
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    target.focus({ preventScroll: true });
    const { x, y } = place(e);
    const [left, top] = scene.lens.project(p.at);
    drag = { gesture: board.gesture('Move a point'), row: p.row, i: p.i, how: p.how, from: p.at, dx: x - left, dy: y - top };
    how = p.how;
    scene.held = p.key;
  }

  /** Seen from the side a level plane is only a line: then a point moves across what one sees. */
  const STEEP = 0.17;

  function move(e: PointerEvent) {
    if (!drag) return;
    e.stopPropagation();
    const pointer = place(e);
    const { lens, room } = scene;
    const ray = lens.ray(pointer.x - drag.dx, pointer.y - drag.dy);
    const reach = e.shiftKey ? 0 : REACH;
    const { from } = drag;
    if (drag.how === 'up') {
      put(drag, [from[0], from[1], heightUnder(lens, ray, from)], [2], drag.gesture, reach);
      return;
    }
    const isSteep = Math.abs(lens.back[2]) < STEEP;
    const { size } = room;
    // the plane through the point, as what stands upright on it in the box as it looks
    const normal = isSteep ? unit([lens.back[0], lens.back[1], 0]) : ([0, 0, 1] as V3);
    const real = (p: V3): V3 => [p[0] * size[0], p[1] * size[1], p[2] * size[2]];
    const t = (dot(normal, real(from)) - dot(normal, real(ray.from))) / dot(normal, real(ray.way));
    if (!(t > 0) || !Number.isFinite(t)) return;
    put(drag, alongRay(ray, t), isSteep ? [0, 1, 2] : [0, 1], drag.gesture, reach);
  }

  function lift() {
    if (!drag) return;
    drag.gesture.commit();
    drag = null;
    how = null;
    scene.held = null;
  }

  const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1]
  };

  function key(e: KeyboardEvent, p: Seen) {
    const way = ARROWS[e.key];
    if (!way) return;
    e.preventDefault();
    e.stopPropagation();
    const by = (e.shiftKey ? 0.05 : 0.01) as number;
    const [across, up] = way;
    const to: V3 =
      p.how === 'up' ? [p.at[0], p.at[1], p.at[2] + (up || across) * by] : [p.at[0] + across * by, p.at[1] + up * by, p.at[2]];
    const gesture = board.gesture('Move a point', { joins: `point ${p.key}` });
    put(p, to, p.how === 'up' ? [2] : [0, 1], gesture, 0);
    gesture.commit();
  }

  onDestroy(lift);
</script>

{#each seen as p (`${p.key} ${p.how}`)}
  <button
    type="button"
    class={['point', p.how, { held: scene.held === p.key && how === p.how }]}
    data-grab
    aria-label="{p.how === 'up' ? 'Height of the point' : 'Point'} at {p.p.map((x) => numberText(x, 4)).join(', ')}"
    style:left="{p.left}px"
    style:top="{p.top}px"
    style:color={cssColor(p.color)}
    style:cursor={p.how === 'up' ? 'ns-resize' : 'move'}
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

  /* a small pill that is longer in the direction in which it goes */
  .up::after {
    inset: 5px 9.5px;
    border-radius: 4px;
    opacity: 0.55;
  }

  .held::after {
    opacity: 0.36;
    scale: 1.2;
  }

  .up.held::after {
    opacity: 1;
  }

  /* the ring is the focus as well */
  .point:focus-visible {
    outline: none;
  }

  .point:focus-visible:not(.held)::after {
    opacity: 0.55;
  }

  .up:focus-visible:not(.held)::after {
    opacity: 1;
  }

  @media (hover: hover) {
    .level:hover:not(.held)::after {
      opacity: 0.36;
    }

    .up:hover:not(.held)::after {
      opacity: 0.85;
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

    .up::after {
      inset: 13px 18px;
    }
  }
</style>
