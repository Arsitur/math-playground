<!--
@component Matrices as coloured cells, next to one another as one writes them. Pointing at a number
shows where it is, and in a product which row and which column it was made from. Gone into, numbers
that are written out can be dragged and written, like everywhere else.
-->
<script lang="ts">
  import Add from '@lucide/svelte/icons/plus';
  import { onDestroy, untrack } from 'svelte';
  import { board } from '../../board/current.svelte';
  import Canvas from '../../board/Canvas.svelte';
  import type { CellsObject, Point } from '../../board/types';
  import type { Ctx } from '../../draw/picture';
  import { cssColor, theme } from '../../theme/theme.svelte';
  import { gripAt } from '../../ui/math/grip';
  import { numberText } from '../../ui/math/numbers';
  import { Pull } from '../../ui/math/pull';
  import { markup } from '../../ui/math/render';
  import { onBoard, Tuner } from '../../ui/math/tuning';
  import Bubble from '../Bubble.svelte';
  import { writeCells } from './changes';
  import Entry from './Entry.svelte';
  import { canBe, resized } from './literal';
  import { paintBefore, paintFocus, paintGrid, paintHeads, paintLegend, paintLight } from './paint';
  import { sayAt } from './say';
  import { Scene, type Item, type Place } from './scene.svelte';

  let { object }: { object: CellsObject } = $props();

  // svelte-ignore state_referenced_locally
  const { id } = object;
  const scene = new Scene(() => object);
  onDestroy(() => scene.stop());
  const inside = $derived(board.inside === id);
  const selected = $derived(board.selection.includes(id));

  let root: HTMLElement;
  let entry = $state<ReturnType<typeof Entry>>();

  // ——— its size: as much as is in it ———

  const w = $derived(scene.layout.w * scene.zoom);
  const h = $derived(scene.layout.h * scene.zoom);
  $effect(() => {
    const size = { w, h };
    untrack(() => board.objects.has(id) && size.w > 0 && board.measured(id, size));
  });

  // ——— painting ———

  function paint(ctx: Ctx) {
    const { colors } = theme;
    ctx.scale(scene.zoom, scene.zoom);
    scene.items.forEach(({ grid, isLate }, i) => {
      if (!grid) return;
      const spot = scene.layout.spots[i];
      paintGrid(ctx, grid, spot, { colors, tone: scene.tones[i], texts: scene.texts[i] });
      if (scene.hasLegend(i)) paintLegend(ctx, spot, scene.tones[i], colors);
      if (isLate) paintBefore(ctx, spot, colors);
    });
  }

  /** What changes when the pointer moves. On its own, so that thousands of cells can stay as they are. */
  function paintAbove(ctx: Ctx) {
    const { colors } = theme;
    const { focus, stripes } = scene;
    ctx.scale(scene.zoom, scene.zoom);
    scene.items.forEach(({ grid }, i) => {
      if (!grid) return;
      const spot = scene.layout.spots[i];
      const lit = stripes.filter(({ at }) => at === i);
      if (lit.length) paintLight(ctx, spot, grid, lit, colors);
      paintHeads(ctx, spot, scene.heads[i], focus?.at === i ? focus : null, colors);
    });
    if (focus) paintFocus(ctx, scene.layout.spots[focus.at], focus.r, focus.c, colors);
  }

  /** What is said about the cell that somebody looks at, and where. */
  const said = $derived.by(() => {
    const { focus } = scene;
    const item = focus && scene.items[focus.at];
    if (!focus || !item?.grid || item.isLate) return null;
    // somebody who writes numbers knows what they are
    if (inside && item.literal && scene.texts[focus.at]) return null;
    const { grid, name, caption } = item;
    const says = sayAt({ grid, name, caption, product: scene.products[focus.at] }, focus.r, focus.c);
    const spot = scene.layout.spots[focus.at];
    // numbers that can be read already are not to be covered
    const under = scene.texts[focus.at] !== null;
    const x = under ? spot.x + spot.w / 2 : spot.x + (focus.c + 0.5) * spot.cell.w;
    const y = under ? spot.y + spot.h + 8 : spot.y + (focus.r + 0.5) * spot.cell.h;
    return { says, under, near: { x: x * scene.zoom, y: y * scene.zoom }, color: item.what.color };
  });

  // ——— pointing and dragging ———

  const placeOf = (e: MouseEvent): Point => {
    const { x, y } = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    return { x: (x - object.x) / scene.zoom, y: (y - object.y) / scene.zoom };
  };
  const isSame = (a: Place, b: Place | null): boolean => a.at === b?.at && a.r === b.r && a.c === b.c;

  let pull: Pull | null = null;
  let pressed: { again: boolean } | null = null;

  /** What a number that is pointed at from inside can do: be dragged, or only be written again. */
  const cursor = $derived.by(() => {
    const { pointed } = scene;
    if (!inside || !pointed || !scene.has(pointed) || !scene.items[pointed.at].literal) return undefined;
    return scene.tuneOf(pointed) ? 'ew-resize' : 'text';
  });

  /** Only for numbers that are written out, and only from inside. The rest is what one moves it by. */
  function press(e: PointerEvent) {
    if (!inside || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const on = e.target as Element;
    // the caret is moved by the browser
    if (on.closest('button') || (entry?.isWriting() && on.matches('input'))) return;
    const place = scene.cellAt(placeOf(e));
    if (!place || !scene.items[place.at].literal) return;
    // the keyboard stays where it is
    e.preventDefault();
    pressed = { again: isSame(place, scene.chosen) };
    void entry?.choose(place);
    pull = hold(place, e.clientX);
    root.setPointerCapture(e.pointerId);
  }

  function hold(place: Place, x: number): Pull | null {
    const tune = scene.tuneOf(place);
    const source = tune && onBoard(tune.line);
    const src = source?.read();
    if (!tune || !source || src === undefined) return null;
    const grip = gripAt(src, tune.at);
    return new Pull(new Tuner(src, grip, source), x, grip.decimals);
  }

  function move(e: PointerEvent) {
    if (pressed) {
      if (pull && !pull.move(e)) pull = null;
      if (pull?.far) pressed.again = false;
    } else if (e.pointerType !== 'touch') scene.pointed = scene.cellAt(placeOf(e));
  }

  function lift(e: PointerEvent) {
    pull?.tuner.end();
    pull = null;
    if (e.type !== 'pointerup' && pressed) pressed.again = false;
  }

  function click(e: MouseEvent) {
    const { again = false } = pressed ?? {};
    pressed = null;
    // a second click on the same number, that has not dragged it
    if (again) return entry?.write();
    // a finger cannot point without tapping
    if (!inside && matchMedia('(pointer: coarse)').matches) scene.pointed = scene.cellAt(placeOf(e));
  }

  function away(e: PointerEvent) {
    if (e.pointerType !== 'touch') scene.pointed = null;
  }

  $effect(() => {
    if (!selected) untrack(() => (scene.pointed = null));
  });
  onDestroy(() => pull?.tuner.end());

  // ——— coming and going ———

  $effect(() => {
    if (!inside) return untrack(leave);
    untrack(() => {
      scene.pointed = null;
      const { insideAt: at } = board;
      const x = at ? (at.x - object.x) / scene.zoom : -1;
      const y = at ? (at.y - object.y) / scene.zoom : -1;
      const place = isNew ? null : scene.cellAt({ x, y });
      const first = scene.items.findIndex(({ literal }) => literal);
      const start = { at: first, r: 0, c: 0 };
      isNew = false;
      if (place || scene.has(start)) void entry?.choose(place ?? start);
    });
  });

  function leave() {
    const field = document.activeElement;
    if (field instanceof HTMLElement && root?.contains(field)) field.blur();
    scene.chosen = null;
  }

  /**
   * Somebody was inside before it was on the page, so it was made a moment ago. Writing starts with
   * its first number then, wherever it was put.
   */
  let isNew = board.inside === id;

  // ——— larger ———

  function grow(item: Item, rows: number, cols: number) {
    const { cells } = item.literal!;
    writeCells(object, item, resized(cells, cells.length + rows, cells[0].length + cols));
  }
  const canGrow = ({ literal }: Item, rows: number, cols: number): boolean =>
    literal !== null &&
    (literal.as === 'matrix' || (literal.as === 'column' ? cols === 0 : rows === 0)) &&
    canBe(literal.cells.length + rows, literal.cells[0].length + cols);

  /** All of a small matrix in words, for those who cannot see it. */
  function inWords({ name, grid, problem }: Item): string {
    if (!grid) return problem ?? '';
    const { rows, cols, d } = grid;
    const size = `${name ?? 'Matrix'}, ${rows} by ${cols}`;
    if (rows * cols > 64) return size;
    const row = (r: number) => Array.from({ length: cols }, (_, c) => numberText(d[r * cols + c], 4)).join(', ');
    return `${size}: ${Array.from({ length: rows }, (_, r) => row(r)).join('; ')}`;
  }
</script>

<!-- the keyboard has the field over the chosen cell -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  class="cells"
  bind:this={root}
  style:cursor
  onpointerdowncapture={press}
  onpointermove={move}
  onpointerup={lift}
  onpointercancel={lift}
  onpointerleave={away}
  onclick={click}
>
  <div class="body" data-body></div>
  <Canvas box={object} {paint} />
  <Canvas box={object} paint={paintAbove} />
  <div class="above" style:scale={scene.zoom}>
    {#each scene.items as item, i (item.row.id)}
      {const spot = $derived(scene.layout.spots[i])}
      <div
        class="caption"
        data-body
        style:left="{spot.caption.x}px"
        style:top="{spot.caption.y}px"
        style:font-size="{item.size}px"
        style:color={item.what.color ? cssColor(item.what.color) : undefined}
      >
        {@html markup(item.caption, true)}
      </div>
      <div
        class={['grid', { written: item.literal }]}
        data-body={item.literal ? undefined : ''}
        role="img"
        aria-label={inWords(item)}
        style:left="{spot.x}px"
        style:top="{spot.y}px"
        style:width="{spot.w}px"
        style:height="{spot.h}px"
      >
        {#if item.problem}<p>{item.problem}</p>{:else if item.isLate && !item.grid}<p>…</p>{/if}
      </div>
      {#if inside && canGrow(item, 0, 1)}
        <button
          type="button"
          class="grow"
          style:left="{spot.x + spot.w + 3}px"
          style:top="{spot.y + spot.h / 2 - 12}px"
          onclick={() => grow(item, 0, 1)}
        >
          <Add size="16" strokeWidth={1.75} /><span class="hidden">Add a column</span>
        </button>
      {/if}
      {#if inside && canGrow(item, 1, 0)}
        <button
          type="button"
          class="grow"
          style:left="{spot.x + spot.w / 2 - 12}px"
          style:top="{spot.y + spot.h + 3}px"
          onclick={() => grow(item, 1, 0)}
        >
          <Add size="16" strokeWidth={1.75} /><span class="hidden">Add a row</span>
        </button>
      {/if}
    {:else}
      <div class="empty">{@html markup('A=[1,2;3,4]', true)}</div>
    {/each}
    {#if inside}<Entry bind:this={entry} {object} {scene} />{/if}
  </div>
  {#if said}
    <Bubble near={said.near} size={object} under={said.under}>
      {#each said.says as [what, is], i (i)}
        <span class="what" style:color={said.color && i === said.says.length - 1 ? cssColor(said.color) : undefined}>
          {@html markup(what, false)}
        </span>
        <span>{@html markup(`{}${is}`, false)}</span>
      {/each}
    </Bubble>
  {/if}
</div>

<style>
  .cells {
    position: relative;
    width: 100%;
    height: 100%;
    color: var(--ink);
    font-family: var(--font-board);
    user-select: none;
    -webkit-user-select: none;
  }

  .body {
    position: absolute;
    inset: 0;
  }

  .above {
    position: absolute;
    inset: 0 auto auto 0;
    transform-origin: 0 0;
  }

  .caption {
    position: absolute;
    line-height: 1.2;
    white-space: nowrap;
    translate: -50% 0;
  }

  .grid {
    position: absolute;
    display: grid;
    place-items: center;
    touch-action: none;
  }

  .grid p {
    margin: 0;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.3;
    text-align: center;
  }

  .empty {
    position: absolute;
    top: 36px;
    left: 16px;
    color: var(--faint);
    font-size: 20px;
    white-space: nowrap;
  }

  .what {
    text-align: right;
  }

  .grow {
    position: absolute;
    display: grid;
    width: 24px;
    height: 24px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: var(--muted);
  }

  .grow:hover {
    background: var(--raised);
    color: var(--ink);
  }

  .hidden {
    position: absolute;
    overflow: hidden;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
  }

  @media (pointer: coarse) {
    .grow::after {
      position: absolute;
      inset: -5px;
      content: '';
    }
  }
</style>
