<!--
@component A network and what it has learned. On the left its neurons and weights, on the right what
it says to every input, and below how far off that still is. Pointing at a place feeds it through;
pointing at a neuron shows what that one sees; weights and biases can be dragged.
-->
<script lang="ts">
  import Again from '@lucide/svelte/icons/rotate-ccw';
  import Step from '@lucide/svelte/icons/step-forward';
  import { onDestroy } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../../board/current.svelte';
  import Canvas from '../../board/Canvas.svelte';
  import type { Gesture } from '../../board/store.svelte';
  import { surface } from '../../board/surface';
  import type { NetObject, Point } from '../../board/types';
  import { Frame } from '../../draw/frame';
  import type { Ctx } from '../../draw/picture';
  import { Batch, placesOf } from '../../math/net';
  import { cssColor, theme } from '../../theme/theme.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import { numberText, roundTo } from '../../ui/math/numbers';
  import PlayButton from '../../ui/math/PlayButton.svelte';
  import { markup } from '../../ui/math/render';
  import { nameLatex } from '../../math/parse';
  import { tip } from '../../ui/tip.svelte';
  import Readout from '../Readout.svelte';
  import { written } from '../show';
  import { FIGURES, focusAt, layoutOf, sameFocus, type Focus } from './layout';
  import { learning } from './learning.svelte';
  import { dismiss, teacherOf } from './lesson';
  import { brainOf } from './lines';
  import { inputNames } from './naming';
  import {
    paintGraph,
    paintLoss,
    paintMap,
    paintNeurons,
    paintPoints,
    paintWay,
    paintWires,
    ROOMY,
    type Scenery
  } from './paint';
  import { lookOver, scaleOf, tilesOf } from './seen';

  let { object }: { object: NetObject } = $props();

  // svelte-ignore state_referenced_locally
  const { id } = object;
  const coarse = new MediaQuery('pointer: coarse');
  /** The size of the buttons at the bottom. */
  const button = $derived(coarse.current ? 44 : 32);

  // each part on its own: moving the network over the board must not work anything out again
  const w = $derived(object.w);
  const h = $derived(object.h);
  const layers = $derived(object.layers);
  const data = $derived(object.data);
  const history = $derived(object.history);
  const name = $derived(object.name);
  const brain = $derived(brainOf(object));
  const teacher = teacherOf(id);
  const lesson = $derived(teacher.lesson({ data, layers }));
  const layout = $derived(layoutOf({ w, h }, layers, button));
  const last = $derived(layers.length - 1);
  const isMap = $derived(layers[0] === 2);
  const isOn = $derived(learning.isOn(id));
  const inside = $derived(board.inside === id);
  const selected = $derived(board.selection.length === 1 && board.selection[0] === id);

  /** A weight or a bias that is being changed by hand. */
  let drag = $state.raw<{
    focus: Focus & { k: 'neuron' | 'weight' };
    /** Where it began. */
    y: number;
    /** Which of all the numbers it is, what it was, and the step of undo. */
    held?: { index: number; from: number; gesture: Gesture };
  } | null>(null);

  // ——— what it says ———

  /** Places along each side of the picture: few while it changes in every frame. */
  const FINE = { map: 100, curve: 240 };
  const ROUGH = { map: 44, curve: 120 };

  /** A little more than the part with the points, so that none of them is on the edge. */
  const span = $derived.by((): readonly [number, number] => {
    const [from, to] = lesson.span;
    const more = 0.05 * (to - from);
    return [from - more, to + more];
  });
  const quick = $derived(isOn || drag !== null);
  const seen = $derived(
    lookOver(brain.plan, brain.params, span, (quick ? ROUGH : FINE)[isMap ? 'map' : 'curve'])
  );
  const scale = $derived(scaleOf(lesson.samples));

  /** The picture of a curve: as high as the points need, whatever the network says. */
  const frame = $derived.by(() => {
    const { picture } = layout;
    const targets = lesson.samples?.targets ?? [-1, 1];
    const [low, high] = [Math.min(...targets), Math.max(...targets)];
    const more = 0.18 * (high - low) || 1;
    const window = { x0: span[0], x1: span[1], y0: low - more, y1: high + more };
    return new Frame(window, picture.w, picture.h);
  });

  /** How far off it is right now, which is not the last loss when somebody has changed it. */
  const loss = $derived.by(() => {
    const { samples } = lesson;
    if (!samples) return null;
    const batch = new Batch(brain.plan, samples.count);
    batch.forward(brain.params, samples.inputs);
    return batch.loss(samples.targets);
  });

  // ——— pointing ———

  /** Close enough to a line to mean it, in CSS pixels. */
  const REACH = { mouse: 7, touch: 16 };

  let over = $state.raw<Focus | null>(null);
  /** What a finger has touched, or the neuron that was clicked. It stays for a while. */
  let kept = $state.raw<{ focus: Focus; by: string } | null>(null);
  const quiet = $derived(board.camera.moving || (surface()?.dragging ?? false));
  const focus = $derived(drag?.focus ?? (quiet ? null : (there(over) ?? there(kept?.focus))));

  /** The neuron whose picture is the large one: the one that is pointed at, or the last. */
  const shown = $derived.by(() => {
    const it = focus?.k === 'neuron' ? focus : there(kept?.focus);
    return it?.k === 'neuron' ? it : { l: last, j: 0 };
  });

  /** What was pointed at, if the network still has it. */
  function there(it: Focus | null | undefined): Focus | null {
    if (!it || it.k === 'place') return it ?? null;
    if (it.l > last || it.j >= layers[it.l]) return null;
    return it.k === 'weight' && it.i >= layers[it.l - 1] ? null : it;
  }

  /** What goes in, when a place in the picture is pointed at. */
  const fed = $derived.by((): number[] | null => {
    if (focus?.k !== 'place' || !seen) return null;
    const { picture } = layout;
    const [from, to] = span;
    const digits = Math.max(0, -Math.floor(Math.log10((to - from) / 200)));
    const across = roundTo(from + ((focus.x - picture.x) / picture.w) * (to - from), digits);
    if (!isMap) return [across];
    return [across, roundTo(to - ((focus.y - picture.y) / picture.h) * (to - from), digits)];
  });
  const glow = $derived.by(() => {
    if (!fed) return null;
    const batch = new Batch(brain.plan, 1);
    batch.forward(brain.params, Float64Array.from(fed));
    return batch.said;
  });

  const INPUTS = $derived(inputNames(layers[0]));
  const isOwn = $derived(shown.l === last);
  const near = $derived.by(() => {
    // the number of a neuron that was only left open would be in the way
    if (!focus || (focus === kept?.focus && kept.by === 'mouse')) return null;
    if (focus.k === 'place') {
      if (!fed || !glow) return null;
      const { picture } = layout;
      const [from, to] = span;
      const value = glow[shown.l][shown.j];
      const x = picture.x + ((fed[0] - from) / (to - from)) * picture.w;
      const y = isMap
        ? picture.y + ((to - fed[1]) / (to - from)) * picture.h
        : picture.y + Math.min(Math.max(frame.y(value), 0), picture.h);
      const says: [string, number][] = [
        ...fed.map((v, k): [string, number] => [INPUTS[k], v]),
        [isOwn ? name : 'it says', roundTo(value, 3)]
      ];
      return { x, y, says };
    }
    const index = indexOf(focus);
    if (index === null) return null;
    const spot = layout.spots[focus.l][focus.j];
    const from = focus.k === 'weight' ? layout.spots[focus.l - 1][focus.i] : spot;
    const says: [string, number][] = [
      [focus.k === 'weight' ? 'its weight' : 'its bias', roundTo(brain.params[index], 3)]
    ];
    return { x: (spot.x + from.x) / 2, y: (spot.y + from.y) / 2, says };
  });

  /** Where the number of a weight or of a bias is. Null for the inputs, which have none. */
  function indexOf(it: Focus): number | null {
    if (it.k === 'place' || it.l === 0) return null;
    const place = placesOf(layers)[it.l - 1];
    return it.k === 'weight' ? place.weights + it.j * place.from + it.i : place.biases + it.j;
  }

  const placeOf = (e: PointerEvent): Point => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: x - object.x, y: y - object.y };
  };
  const find = (e: PointerEvent): Focus | null => {
    const reach = e.pointerType === 'touch' ? REACH.touch : REACH.mouse;
    return focusAt(layout, placeOf(e), reach / board.camera.z);
  };

  let root: HTMLElement;
  const cursor = $derived(
    drag || (focus && focus.k !== 'place' && indexOf(focus) !== null)
      ? 'ns-resize'
      : focus?.k === 'place'
        ? 'crosshair'
        : undefined
  );

  // ——— changing a number by hand ———

  /** How far up or down changes a weight by 1, in board units. */
  const ONE = 50;

  /** The mouse or the finger that is pressed here and does not belong to the board. */
  let pressed: number | null = null;

  /** Says whose press it is before the board hears of it: ours, or a hold on the whole network. */
  function press(e: PointerEvent) {
    // a second finger makes it a pinch, and that is for the board
    if (pressed !== null) return;
    const isButton = (e.target as Element).closest('button') !== null;
    const it = isButton || e.button !== 0 ? null : find(e);
    const isTouch = e.pointerType === 'touch';
    // a finger that means the board should not change a weight on the way
    const isNumber = it !== null && it.k !== 'place' && (!isTouch || selected || inside);
    const isOurs = isNumber || (isTouch && inside && it !== null);
    root.toggleAttribute('data-grab', isOurs);
    root.toggleAttribute('data-body', !isOurs && !isButton);
    if (isButton || e.button !== 0) return;
    if (isTouch || !isNumber) kept = it && isTouch ? { focus: it, by: 'touch' } : null;
    if (!isOurs) return;
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    pressed = e.pointerId;
    if (isNumber) drag = { focus: it, y: placeOf(e).y };
  }

  function move(e: PointerEvent) {
    if (pressed !== null && e.pointerId !== pressed) return;
    if (drag) {
      const up = drag.y - placeOf(e).y;
      const held = drag.held ?? (Math.abs(up) * board.camera.z < 3 ? null : hold(drag.focus));
      if (!held?.gesture.open) return;
      drag = { ...drag, held };
      const params = [...brain.params];
      params[held.index] = roundTo(held.from + (up / ONE) * (e.shiftKey ? 0.1 : 1), 2);
      held.gesture.update(id, { params });
      return;
    }
    if (e.pointerType === 'touch') {
      if (pressed !== null) kept = keptAt(find(e));
      return;
    }
    const it = find(e);
    if (!sameFocus(it, over)) over = it;
  }

  const keptAt = (focus: Focus | null) => focus && { focus, by: 'touch' };

  function hold(it: Focus) {
    const index = indexOf(it);
    if (index === null) return null;
    // while it learns, it would take the change back at once
    learning.pause(id);
    const label = it.k === 'weight' ? 'Change a weight' : 'Change a bias';
    return { index, from: brain.params[index], gesture: board.gesture(label) };
  }

  function lift(e: PointerEvent) {
    if (e.pointerId !== pressed) return;
    pressed = null;
    if (!drag) return;
    const { held, focus: it } = drag;
    drag = null;
    // it became a pinch, or something else that was not about this number
    if (e.type === 'pointercancel') return held?.gesture.cancel();
    if (held) return held.gesture.commit();
    // a click that moved nothing keeps the picture of this neuron, or lets go of it
    const isSame = sameFocus(kept?.focus ?? null, it);
    kept = it.k === 'neuron' && !isSame ? { focus: it, by: e.pointerType } : null;
    if (!selected && !inside) board.select([id]);
  }

  function leave(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    over = null;
    if (kept?.by === 'mouse' && !selected && !inside) kept = null;
  }

  // what was kept is gone when nobody works here any more
  $effect(() => {
    if (selected || inside) return () => (kept = null);
  });
  onDestroy(() => {
    drag?.held?.gesture.commit();
    dismiss(id);
  });

  // ——— painting ———

  /** The neurons that need a picture: all when there is room, or only the large one. */
  const which = $derived.by((): (readonly [number, number])[] => {
    if (!isMap) return [];
    if (layout.r < ROOMY) return [[shown.l, shown.j]];
    return layers.flatMap((neurons, l) => Array.from({ length: neurons }, (_, j) => [l, j] as const));
  });
  const tiles = $derived(
    seen && isMap ? tilesOf(seen, brain.plan, theme.colors, scale, which) : null
  );
  const scenery = $derived<Scenery>({
    colors: theme.colors,
    layout,
    plan: brain.plan,
    params: brain.params,
    seen,
    tiles,
    scale,
    glow,
    focus,
    shown
  });

  /** The points of a function from the board have its colour. */
  const dots = $derived.by(() => {
    const ref = data.kind === 'board' ? data.row?.ref : undefined;
    const color = (ref === undefined ? undefined : written(ref)?.line.color) ?? 'blue';
    return theme.colors[color === 'yellow' ? 'blue' : (color as 'blue')];
  });

  function paint(ctx: Ctx) {
    paintWires(ctx, scenery);
    paintWay(ctx, scenery);
    paintNeurons(ctx, scenery);
    const { picture } = layout;
    const { colors } = theme;
    if (!seen) return;
    if (isMap) {
      paintMap(ctx, scenery, span);
      ctx.globalAlpha = lesson.isOld ? 0.4 : 1;
      if (lesson.samples) paintPoints(ctx, picture, span, lesson.samples, scale, colors);
      ctx.globalAlpha = 1;
    } else paintGraph(ctx, scenery, frame, lesson, dots);
    if (!near || focus?.k !== 'place') return;
    ctx.beginPath();
    ctx.arc(near.x, near.y, 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = colors.ink;
    ctx.strokeStyle = colors.paper;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fill();
  }

  const paintTrack = (ctx: Ctx) => paintLoss(ctx, history, layout.track, theme.colors);

  const word = $derived(lesson.problem ?? (isOn ? null : learning.word(object)));
  const steps = $derived(object.step.toLocaleString('en'));
  const inputSpots = $derived(layout.spots[0]);
  const outSpot = $derived(layout.spots[last][0]);
</script>

<!-- the buttons below do everything that matters; pointing shows more of it -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="net"
  bind:this={root}
  style:cursor
  onpointerdowncapture={press}
  onpointermove={move}
  onpointerup={lift}
  onpointercancel={lift}
  onpointerleave={leave}
>
  <Canvas box={object} {paint} />
  <Canvas box={object} paint={paintTrack} />
  {#each inputSpots as { x, y }, k (k)}
    <span class="name in" style:left="{x - layout.r - 5}px" style:top="{y}px">
      {@html markup(nameLatex(INPUTS[k]), false)}
    </span>
  {/each}
  <span
    class="name out"
    style:left="{outSpot.x}px"
    style:top="{outSpot.y - layout.r - 3}px"
    style:color={cssColor('yellow')}
  >
    {@html markup(nameLatex(name), false)}
  </span>
  {#if !isOwn}
    <span class="what" style:left="{layout.picture.x + 8}px" style:top="{layout.picture.y + 6}px">
      what this neuron sees
    </span>
  {/if}
  {#if near}<Readout {near} size={object} />{/if}

  <div class="foot" style:height="{layout.foot.h}px">
    <PlayButton playing={isOn} onclick={() => learning.toggle(id)} />
    <IconButton icon={Step} label="One step" onclick={() => learning.step(id)} />
    <IconButton
      icon={Again}
      label="Start over with new weights"
      onclick={() => learning.startOver(id)}
    />
    <div class="figures" style:width="{FIGURES}px">
      {#if loss !== null}
        <span {@attach tip('How far off its answers are: the square of the distance, on average.')}>
          loss {numberText(loss, 3)}
        </span>
      {/if}
      <span class="steps">{steps} {object.step === 1 ? 'step' : 'steps'}</span>
    </div>
  </div>
  {#if word}
    <p style:bottom="{layout.foot.h}px" style:max-width="{layout.free}px" role="status">{word}</p>
  {/if}
</div>

<style>
  .net {
    position: relative;
    width: 100%;
    height: 100%;
    font: 16px/1.25 var(--font-board);
    touch-action: none;
  }

  .name {
    position: absolute;
    white-space: nowrap;
    pointer-events: none;
  }

  .in {
    translate: -100% -50%;
  }

  .out {
    translate: -50% -100%;
  }

  .what {
    position: absolute;
    padding: 0 6px;
    border-radius: var(--r-s);
    background: color-mix(in srgb, var(--paper) 78%, transparent);
    font-size: 14px;
    pointer-events: none;
  }

  .foot {
    position: absolute;
    bottom: 0;
    left: 0;
    display: flex;
    width: 100%;
    align-items: center;
    /* the size of the play button follows it */
    font-size: 14px;
  }

  .figures {
    display: grid;
    margin-left: auto;
    justify-items: end;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .steps {
    color: var(--muted);
    font-size: 13px;
  }

  p {
    position: absolute;
    left: 0;
    margin: 0;
    padding: 0 4px;
    border-radius: var(--r-s);
    background: color-mix(in srgb, var(--paper) 86%, transparent);
    font: 13px/16px var(--font-ui);
    pointer-events: none;
    text-wrap: balance;
  }
</style>
