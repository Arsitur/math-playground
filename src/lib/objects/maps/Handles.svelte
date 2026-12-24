<!--
@component What can be taken hold of on the first line: the point, and the end of its step. When
the lines are magnified, the end of the step is dragged there. The numbers change where they are
written, so everything else on the board follows.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../../board/current.svelte';
  import type { Gesture } from '../../board/store.svelte';
  import type { MapsObject } from '../../board/types';
  import { cssColor } from '../../theme/theme.svelte';
  import { decimalsNeeded, numberText, stepped } from '../../ui/math/numbers';
  import type { Scene } from './scene.svelte';

  let { object, scene }: { object: MapsObject; scene: Scene } = $props();

  type What = 'at' | 'step';

  const coarse = new MediaQuery('pointer: coarse');
  /** Half of what a pointer has to hit, in board units. Fingers need more. */
  const half = $derived(coarse.current ? 22 : 16);
  /** One step of a dragged number is at least this long on screen, in CSS pixels. */
  const STEP = 2;

  interface Grip {
    what: What;
    x: number;
    y: number;
    /** What it covers: up to halfway to the other one. */
    left: number;
    right: number;
    says: string;
  }

  const grips = $derived.by((): Grip[] => {
    const { layout, axes, at, step, mode, zoom } = scene;
    const [y] = layout.ys;
    const x = axes[0].x(at);
    const grips: Grip[] = [];
    const isThere = axes[0].has(x);
    const hasStep = mode === 'neighbours' && scene.canStep && scene.lines.length > 1;
    const inLens = hasStep && layout.lens !== null && zoom !== null;
    const end = inLens ? zoom.zero + step * zoom.k : axes[0].x(at + step);
    /** What belongs to one of them: up to halfway to the other, and as much room behind it. */
    const room = (own: number, other: number) => {
      const isNear = hasStep && !inLens && Math.abs(end - x) < 2 * half;
      if (!isNear) return { left: own - half, right: own + half };
      const middle = (own + other) / 2;
      const isAfter = own === other ? own === end : own > other;
      return isAfter ? { left: middle, right: middle + 2 * half } : { left: middle - 2 * half, right: middle };
    };
    if (scene.canMove && isThere && mode !== 'all') {
      const says = `Move the point, now at ${numberText(at, 4)}`;
      grips.push({ what: 'at', x, y, ...room(x, end), says });
    }
    if (hasStep && (inLens || axes[0].has(end))) {
      const says = `Change the step, now ${numberText(step, 4)}`;
      grips.push({ what: 'step', x: end, y, ...room(end, x), says });
    }
    return grips;
  });

  let drag: { what: What; gesture: Gesture; off: number; lens: boolean } | null = null;

  const across = (e: PointerEvent) =>
    (board.camera.toBoard({ x: e.clientX, y: e.clientY }).x - object.x) / scene.scale;

  function press(e: PointerEvent, { what, x }: Grip) {
    if (e.button !== 0) return;
    // for the board nothing has happened, and it has to know so before it hears of it
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    target.focus({ preventScroll: true });
    const lens = what === 'step' && scene.layout.lens !== null;
    const gesture = board.gesture(what === 'at' ? 'Move the point' : 'Change the step');
    drag = { what, gesture, off: across(e) - x, lens };
    scene.held = what;
    if (lens) scene.hold(true);
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    e.stopPropagation();
    const { what, gesture, off, lens } = drag;
    const x = across(e) - off;
    const [axis] = scene.axes;
    const reach = e.shiftKey ? 0 : 5;
    if (what === 'at') {
      const [from, to] = axis.range;
      const u = scene.round(axis.u(x), 0, { step: STEP, reach });
      scene.setAt(Math.min(Math.max(u, from), to), gesture);
      return;
    }
    const { zoom, at, step } = scene;
    const k = lens && zoom ? zoom.k : axis.k;
    const zero = lens && zoom ? zoom.zero : axis.x(at);
    // it never gets to the point itself: a step that is nothing cannot be divided by
    const way = Math.sign(step) || 1;
    const long = Math.max((x - zero) * way, 1.5) * way;
    scene.setStep(scene.roundStep(long / k, k), gesture);
  }

  function lift() {
    if (!drag) return;
    const { gesture, lens } = drag;
    drag = null;
    gesture.commit();
    scene.held = null;
    if (lens) scene.hold(false);
  }

  function key(e: KeyboardEvent, { what }: Grip) {
    const way = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : /^Arrow(Left|Down)$/.test(e.key) ? -1 : 0;
    if (!way) return;
    e.preventDefault();
    e.stopPropagation();
    const gesture = board.gesture(what === 'at' ? 'Move the point' : 'Change the step', {
      joins: `${what} ${object.id}`
    });
    if (what === 'step') {
      const { step } = scene;
      scene.setStep(stepped(step, way * Math.sign(step) * (e.shiftKey ? 10 : 1), decimalsNeeded(step), true), gesture);
    } else {
      const { minor, major } = scene.ticks[0];
      const [a, b] = minor.length ? minor : major;
      const by = Math.abs((b ?? 1) - (a ?? 0)) / (e.shiftKey ? 1 : 10);
      scene.setAt(Number((scene.at + way * by).toPrecision(12)), gesture);
    }
    gesture.commit();
  }

  onDestroy(lift);
</script>

{#each grips as grip (grip.what)}
  <button
    type="button"
    class={['grip', grip.what, { held: scene.held === grip.what }]}
    data-grab
    aria-label={grip.says}
    style:left="{grip.left}px"
    style:width="{grip.right - grip.left}px"
    style:top="{grip.y}px"
    style:color={cssColor(scene.lines[0].color)}
    style:--x="{grip.x - grip.left}px"
    onpointerdowncapture={(e) => press(e, grip)}
    onpointermove={move}
    onpointerup={lift}
    onpointercancel={lift}
    onkeydown={(e) => key(e, grip)}
  ></button>
{/each}

<style>
  .grip {
    position: absolute;
    height: 36px;
    margin: -18px 0 0;
    padding: 0;
    border: 0;
    background: none;
    cursor: ew-resize;
    touch-action: none;
  }

  /* the soft ring says "take me", and is the focus as well */
  .grip::after {
    position: absolute;
    top: 50%;
    left: var(--x);
    width: 22px;
    height: 22px;
    margin: -11px 0 0 -11px;
    border-radius: 50%;
    background: currentColor;
    content: '';
    opacity: 0.2;
    transition:
      opacity var(--fast),
      scale var(--fast);
  }

  .step::after {
    width: 12px;
    height: 24px;
    margin: -12px 0 0 -6px;
    border-radius: 6px;
  }

  .held::after {
    opacity: 0.36;
    scale: 1.15;
  }

  .grip:focus-visible {
    outline: none;
  }

  .grip:focus-visible:not(.held)::after {
    opacity: 0.5;
  }

  @media (hover: hover) {
    .grip:hover:not(.held)::after {
      opacity: 0.36;
    }
  }

  @media (pointer: coarse) {
    .grip {
      height: 48px;
      margin-top: -24px;
    }
  }
</style>
