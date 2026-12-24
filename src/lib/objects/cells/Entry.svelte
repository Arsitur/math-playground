<!--
@component The one field in a picture of matrices. It lies over the chosen cell and has the keyboard:
the arrows go from cell to cell, also through what was worked out. Where numbers are written out,
typing puts another one there.
-->
<script lang="ts">
  import { flushSync, tick } from 'svelte';
  import type { CellsObject } from '../../board/types';
  import { latexToText } from '../../math/parse';
  import { numberText, widthOf } from '../../ui/math/numbers';
  import { writeCells } from './changes';
  import { blockFrom } from './entry';
  import { withBlock } from './literal';
  import type { Place, Scene } from './scene.svelte';

  let { object, scene }: { object: CellsObject; scene: Scene } = $props();

  let field = $state<HTMLInputElement>();
  let writing = $state(false);
  let draft = $state('');
  /** What is written cannot be read. */
  let wrong = $state(false);

  const place = $derived(scene.chosen && scene.has(scene.chosen) ? scene.chosen : null);
  const item = $derived(place && scene.items[place.at]);
  const spot = $derived(place && scene.layout.spots[place.at]);

  export const isWriting = (): boolean => writing;

  /** Goes to a cell. What is being written in another one is taken first, if it can be. */
  export async function choose(next: Place): Promise<void> {
    if (!take()) stop();
    scene.chosen = next;
    await tick();
    field?.focus({ preventScroll: true });
  }

  /** Starts writing in the chosen cell: from nothing, or in what stands there. */
  export function write(text?: string): void {
    if (!place || !item?.literal) return;
    draft = text ?? latexToText(item.literal.cells[place.r][place.c]);
    wrong = false;
    // the keys on the screen only come for a field that can be written in when it gets the focus
    const isThere = document.activeElement === field;
    if (isThere && matchMedia('(pointer: coarse)').matches) field?.blur();
    flushSync(() => (writing = true));
    field?.focus({ preventScroll: true });
    if (text === undefined) field?.select();
    else field?.setSelectionRange(text.length, text.length);
  }

  /** Puts what is written into the matrix. How many columns that filled, and 0 when it cannot be read. */
  function take(): number {
    if (!writing || !place || !item?.literal) return 1;
    const block = draft.trim() ? blockFrom(draft) : [['0']];
    wrong = !block;
    if (!block) return 0;
    stop();
    writeCells(object, item, withBlock(item.literal, [place.r, place.c], block));
    return Math.max(...block.map((row) => row.length));
  }

  function stop() {
    writing = wrong = false;
    draft = '';
  }

  /** The next cell in some direction. Sideways it goes on in the next matrix. */
  function beside({ at, r, c }: Place, down: number, right: number): Place | null {
    const next = { at, r: r + down, c: c + right };
    if (scene.has(next) || down) return scene.has(next) ? next : null;
    const { sizes } = scene;
    let other = at + right;
    while (sizes[other] && !sizes[other].rows) other += right;
    if (!sizes[other]) return null;
    return { at: other, r: Math.min(r, sizes[other].rows - 1), c: right > 0 ? 0 : sizes[other].cols - 1 };
  }

  /** The next cell for somebody who fills them one after the other, down the columns or along the rows. */
  function after({ at, r, c }: Place, way: 'down' | 'along', turn: 1 | -1): Place | null {
    const { rows, cols } = scene.sizes[at];
    const k = (way === 'down' ? c * rows + r : r * cols + c) + turn;
    if (k < 0 || k >= rows * cols) return null;
    const [r2, c2] = way === 'down' ? [k % rows, Math.floor(k / rows)] : [Math.floor(k / cols), k % cols];
    return { at, r: r2, c: c2 };
  }

  const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1]
  };

  function key(e: KeyboardEvent) {
    if (e.isComposing || !place) return;
    const { key } = e;
    const arrow = ARROWS[key];
    // from now on it is about the chosen cell, and not about where the pointer was left
    scene.pointed = null;
    if (key === 'Enter' || key === 'Tab') {
      const way = key === 'Tab' ? 'along' : 'down';
      const turn = e.shiftKey ? -1 : 1;
      // behind the last one there is something else on the page
      if (way === 'along' && !writing && !after(place, way, turn)) return;
      e.preventDefault();
      const from = place;
      const filled = take();
      // `1 2 3` has filled three of them; the next row begins where this one did
      const last = way === 'along' && turn > 0 ? { ...from, c: from.c + filled - 1 } : from;
      const next = filled ? after(last, way, turn) : null;
      if (next) void choose(next);
    } else if (arrow && !(writing && arrow[1])) {
      // while writing, left and right move the caret
      e.preventDefault();
      const next = beside(place, ...arrow);
      if (take() && next) void choose(next);
    } else if (writing) {
      if (key !== 'Escape') return;
      e.preventDefault();
      stop();
    } else if (!item?.literal) return;
    else if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      writeCells(object, item, withBlock(item.literal, [place.r, place.c], [['0']]));
    } else if (key === 'F2') {
      e.preventDefault();
      write();
    } else if (key.length === 1 && key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      write(key);
    }
  }

  function paste(e: ClipboardEvent) {
    const block = blockFrom(e.clipboardData?.getData('text/plain') ?? '');
    const isOne = block?.length === 1 && block[0].length === 1;
    if (writing && (!block || isOne)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!block || !place || !item?.literal) return;
    stop();
    writeCells(object, item, withBlock(item.literal, [place.r, place.c], block));
  }

  const value = $derived(item?.grid && place ? item.grid.d[place.r * item.grid.cols + place.c] : NaN);

  function copy(e: ClipboardEvent) {
    if (writing || !place) return;
    e.preventDefault();
    e.stopPropagation();
    const text = item?.literal ? latexToText(item.literal.cells[place.r][place.c]) : String(value);
    e.clipboardData?.setData('text/plain', text);
  }

  const label = $derived.by(() => {
    if (!place || !item) return '';
    const where = `${item.name ?? 'Matrix'}, row ${place.r + 1}, column ${place.c + 1}`;
    return writing ? where : `${where}: ${numberText(value, 5)}`;
  });
  /** Letters as large as the others in the matrix, and never too small to write with. */
  const size = $derived(Math.max((place && scene.texts[place.at]?.size) || 0, 15 / Math.max(1, scene.zoom)));
  const wide = $derived(spot ? Math.max(spot.cell.w, (widthOf(draft) + 1.2) * size) : 0);
  const high = $derived(spot ? Math.max(spot.cell.h, 1.5 * size) : 0);
</script>

{#if place && spot}
  <input
    bind:this={field}
    class={{ writing }}
    style:left="{spot.x + (place.c + 0.5) * spot.cell.w}px"
    style:top="{spot.y + (place.r + 0.5) * spot.cell.h}px"
    style:width="{writing ? wide : spot.cell.w}px"
    style:height="{writing ? high : spot.cell.h}px"
    style:font-size="{size}px"
    value={draft}
    readonly={!writing}
    aria-label={label}
    aria-invalid={wrong}
    inputmode="text"
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    data-escape={writing ? '' : undefined}
    onblur={() => {
      if (!take()) stop();
    }}
    oninput={(e) => {
      draft = e.currentTarget.value;
      wrong = false;
    }}
    onkeydown={key}
    onpaste={paste}
    oncopy={copy}
  />
{/if}

<style>
  input {
    position: absolute;
    box-sizing: border-box;
    padding: 0;
    border: 0;
    border-radius: var(--r-s);
    background: var(--surface);
    color: var(--ink);
    font-family: var(--font-board);
    text-align: center;
    opacity: 0;
    translate: -50% -50%;
    cursor: inherit;
  }

  input:focus {
    outline: none;
  }

  input.writing {
    z-index: 1;
    outline: 1.5px solid var(--accent);
    opacity: 1;
    cursor: text;
  }

  input[aria-invalid='true'] {
    outline-color: var(--c-red);
  }
</style>
