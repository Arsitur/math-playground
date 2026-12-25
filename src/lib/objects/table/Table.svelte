<!--
@component The same question for many numbers. The first column holds the numbers, and every other
one a line of math and what it comes to for each of them. A click in a cell writes in it, from
outside as well. Nobody writes in the results: they are what the table is moved by.
-->
<script lang="ts">
  import Add from '@lucide/svelte/icons/plus';
  import Remove from '@lucide/svelte/icons/x';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { board } from '../../board/current.svelte';
  import { newId } from '../../board/ids';
  import type { MathRow, Point, TableObject } from '../../board/types';
  import { nameLatex } from '../../math/parse';
  import { cssColor } from '../../theme/theme.svelte';
  import type { Exit } from '../../ui/math/field';
  import MathLine from '../../ui/math/MathLine.svelte';
  import { numberText, widthOf } from '../../ui/math/numbers';
  import { markup } from '../../ui/math/render';
  import { newRow, withRow } from '../rows/rows';
  import { shownBy, writeIn } from '../rows/shown';
  import { settled, type Cell } from './cells';
  import { withName } from './changes';
  import { roomFor, Scene, type Column, type Room } from './scene.svelte';
  import { nameFrom } from './show';
  import Values from './Values.svelte';

  let { object }: { object: TableObject } = $props();

  // svelte-ignore state_referenced_locally
  const { id } = object;
  const scene = new Scene(() => object);
  onDestroy(() => scene.stop());
  const inside = $derived(board.inside === id);
  const selected = $derived(board.selection.length === 1 && board.selection[0] === id);
  let over = $state(false);
  /** Somebody is here: what can be added to it is shown. */
  const busy = $derived(over || inside || selected);

  let root: HTMLElement;
  let values = $state<ReturnType<typeof Values>>();
  const heads: Record<string, ReturnType<typeof MathLine> | undefined> = $state({});

  const change = (patch: Partial<TableObject>, label: string) => board.update<TableObject>(id, patch, label);

  // ——— the lines of math at the top ———

  /** The empty head at the end becomes a column with the first thing written in it. */
  let next = $state(newId());
  const all = $derived<MathRow[]>([...object.rows, { id: next, src: '' }]);
  const setRows = (rows: MathRow[], label: string) => change({ rows }, label);
  /** Without a colour of its own: nothing here is drawn. */
  const column = (init: Partial<MathRow>): MathRow => {
    const { color: _, ...row } = newRow([], init);
    return row;
  };

  function write(row: MathRow, src: string) {
    const what = shownBy(row);
    const { owner } = what;
    if (owner) return writeIn({ ...what, owner }, src);
    if (row.id !== next) return setRows(withRow(object.rows, row.id, { src }), 'Write');
    if (!src.trim()) return;
    setRows([...object.rows, column({ id: next, src })], 'Write');
    next = newId();
  }

  /** Somebody has stopped writing in a head. */
  function done(row: MathRow) {
    if (row.id === next) return;
    // a column without a question is not worth keeping
    if (row.ref === undefined && !shownBy(row).src.trim()) return remove(row);
    // and the first question says what the table is about
    const about = object.rows.length === 1 ? nameFrom(object, row.id) : null;
    if (about) change(about, 'Write');
  }

  const remove = (row: MathRow) =>
    setRows(
      object.rows.filter((r) => r.id !== row.id),
      'Remove a column'
    );

  function add(at: number, ...sources: string[]) {
    const rows = [...object.rows];
    rows.splice(at, 0, ...sources.map((src) => column({ src })));
    setRows(rows, 'Write');
  }

  async function goTo(i: number, at: 'start' | 'end' = 'end') {
    await tick();
    const row = all[i];
    if (row) heads[row.id]?.focus(at);
  }

  function exit(i: number, way: Exit) {
    if (way === 'left' || way === 'previous') void goTo(i - 1);
    else if (way === 'right' || way === 'next') void goTo(i + 1, way === 'right' ? 'start' : 'end');
    else if (way === 'down') void values?.choose(0);
    else if (way === 'escape') board.leave();
  }

  function setName(field: HTMLInputElement) {
    const name = field.value.trim();
    if (/^\p{L}+(_\w+)?$/u.test(name)) {
      if (name !== object.name) change(withName(object, name), 'Rename the first column');
    } else field.value = object.name;
  }

  // ——— what stands in the columns ———

  /** Undefined where nothing stands, because its column is still being written. */
  const plain = (cell: Cell | undefined): string =>
    cell?.k === 'number' ? cell.whole + cell.rest : cell?.k === 'text' ? cell.text : '';
  const wide = $derived(scene.columns.map(({ cells }) => roomFor(cells)));
  const wideChanges = $derived(scene.columns.map(({ changes }) => roomFor(changes)));

  /** Digits that the next number has as well have settled, in a column that goes somewhere. */
  function firm({ cells, end }: Column, i: number): number {
    const text = plain(cells[i]);
    if (!end || end === 'later') return text.length;
    return settled(text, cells[i + 1] && plain(cells[i + 1]));
  }

  const changeOf = ({ name }: Column) => `\\Delta${name ? nameLatex(name) : ''}`;

  // ——— coming and going ———

  onMount(() => {
    const watch = new ResizeObserver(([{ borderBoxSize }]) => {
      const [{ inlineSize: w, blockSize: h }] = borderBoxSize;
      // nothing to say about a table that is not on the page
      if (w > 0 && board.objects.has(id)) board.measured(id, { w, h });
    });
    watch.observe(root);
    // a table that was just made is there to be written on
    const isNew = object.rows.length === 0 && board.selection.includes(id);
    if (isNew && matchMedia('(pointer: fine)').matches) void goTo(0);
    return () => watch.disconnect();
  });

  $effect(() => {
    if (!inside) return untrack(leave);
    untrack(() => {
      if (!root.contains(document.activeElement)) begin(board.insideAt);
    });
  });

  function leave() {
    const field = document.activeElement;
    if (field instanceof HTMLElement && root?.contains(field)) field.blur();
  }

  /** Somebody has gone inside without pointing at something that can be written in. */
  function begin(at: Point | null) {
    if (!object.rows.length) return void goTo(0);
    const rows = [...root.querySelectorAll('tbody tr')];
    const y = at && board.camera.toScreen(at).y;
    const found = y === null ? -1 : rows.findIndex((row) => row.getBoundingClientRect().bottom > y);
    void values?.choose(found >= 0 ? found : scene.present);
  }
</script>

{#snippet number(cell: Cell, { before, after }: Room, firm = Infinity)}
  {#if cell.k === 'number'}
    {const text = $derived(cell.whole + cell.rest)}
    <span
      class={['number', { old: cell.isOld }]}
      style:min-width="{before + after}em"
      style:padding-left="{before - widthOf(cell.whole)}em"
      >{text.slice(0, firm)}{#if firm < text.length}<span class="loose">{text.slice(firm)}</span
        >{/if}</span
    >
  {:else if cell.k === 'text'}<span class={{ old: cell.isOld }}>{cell.text}</span>
  {:else if cell.k === 'soon'}<span class="soon" title="This is still being worked out.">…</span>
  {:else if cell.k === 'never'}<span class="never">too slow</span>
  {:else}<span class={['none', { old: cell.isOld }]}>–</span>{/if}
{/snippet}

<!-- the pointer only decides what is offered; everything can be reached with the keyboard -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={['table', { busy }]}
  style:--whole="{object.w}px"
  bind:this={root}
  onpointerenter={(e) => (over = e.pointerType !== 'touch')}
  onpointerleave={() => (over = false)}
  onfocusin={() => board.enter(id)}
>
  <table>
    <thead>
      <tr>
        <th scope="col" class="name" style:color={cssColor(scene.given.color)}>
          <span>{@html markup(nameLatex(object.name), true)}</span>
          <input
            value={object.name}
            aria-label="Name of the first column"
            spellcheck="false"
            autocapitalize="off"
            autocomplete="off"
            data-escape
            onfocus={(e) => e.currentTarget.select()}
            onchange={(e) => setName(e.currentTarget)}
            onkeydown={(e) => {
              if (e.key === 'Escape') e.currentTarget.value = object.name;
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
          />
        </th>
        {#each all as row, i (row.id)}
          {const isNew = $derived(row.id === next)}
          {const what = $derived(shownBy(row))}
          <th scope="col" class={{ new: isNew }} data-grab>
            {#if isNew}
              <!-- the first one shows by an example what goes there -->
              <span class="hint">
                {#if object.rows.length}<Add size="16" strokeWidth={1.75} />
                {:else}{@html markup(`${nameLatex(object.name)}^2`, true)}{/if}
              </span>
            {/if}
            <MathLine
              bind:this={heads[row.id]}
              id={what.id}
              src={what.src}
              color={what.color}
              bare
              onchange={(src) => write(row, src)}
              onenter={() => goTo(i + 1)}
              onexit={(way) => exit(i, way)}
              ondeleteempty={() => {
                if (!isNew) remove(row);
                void goTo(Math.max(0, i - 1));
              }}
              onlines={(rest) => add(i + 1, ...rest)}
              onblur={() => done(row)}
            />
            {#if !isNew}
              <button type="button" class="remove above" tabindex="-1" onclick={() => remove(row)}>
                <Remove size="14" strokeWidth={1.75} /><span class="hidden">Remove this column</span>
              </button>
            {/if}
          </th>
          {#if object.changes && !isNew}
            <th scope="col" class="change">
              {#if scene.columns[i]}{@html markup(changeOf(scene.columns[i]), true)}{/if}
            </th>
          {/if}
        {/each}
      </tr>
    </thead>
    <Values bind:this={values} {object} {scene} {number} {busy}>
      {#snippet results(i: number)}
        {#each scene.columns as column, k (column.row.id)}
          {#if column.problem !== null}
            {#if i === 0}
              <td class="problem" data-body rowspan={object.values.length} colspan={object.changes ? 2 : 1}>
                {column.problem}
              </td>
            {/if}
          {:else}
            <td data-body>{#if column.cells[i]}{@render number(column.cells[i], wide[k], firm(column, i))}{/if}</td>
            {#if object.changes}
              <td class="change" data-body>
                {#if column.changes[i]}
                  <span class="between">{@render number(column.changes[i], wideChanges[k])}</span>
                {/if}
              </td>
            {/if}
          {/if}
        {/each}
      {/snippet}
      {#snippet ends()}
        {#each scene.columns as { row, end } (row.id)}
          <td colspan={object.changes ? 2 : 1} data-body>
            {#if end && end !== 'later'}
              <span class="end">→&thinsp;{numberText(end.value, 7)}</span>
              {#if end.hint}
                <span class="like">looks like {@html markup(end.hint.latex, false)}</span>
              {/if}
            {/if}
          </td>
        {/each}
      {/snippet}
    </Values>
  </table>
</div>

<style>
  .table {
    --rule: color-mix(in srgb, var(--ink) 36%, transparent);
    width: max-content;
    isolation: isolate;
    color: var(--ink);
    font-family: var(--font-board);
    font-size: 18px;
    line-height: 1.2;
    user-select: none;
    -webkit-user-select: none;
  }

  table {
    border-collapse: collapse;
  }

  table :global(:is(th, td)) {
    position: relative;
    height: 30px;
    padding: 0 16px;
    font-weight: 400;
    text-align: center;
    white-space: nowrap;
  }

  thead th {
    z-index: 0;
    height: 40px;
    padding-block: 6px;
    vertical-align: baseline;
    border-bottom: 1.5px solid var(--rule);
  }

  table :global(tr > :first-child) {
    border-right: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
  }

  /* a click anywhere in the cell writes in it */
  thead :global(.line:not(.writing)) {
    position: static;
  }

  thead :global(.line:not(.writing) > .formula)::before {
    position: absolute;
    z-index: -1;
    inset: 0;
    cursor: text;
    content: '';
  }

  .number {
    display: inline-block;
    box-sizing: border-box;
    text-align: left;
  }

  /* what still changes from row to row */
  .loose {
    color: var(--muted);
  }

  .none,
  .soon {
    color: var(--faint);
  }

  .never {
    color: var(--muted);
    font-size: 15px;
  }

  /* how it was before something has changed: the new one takes longer */
  .old {
    opacity: 0.4;
  }

  .problem {
    max-width: 190px;
    color: var(--muted);
    font-size: 15px;
    white-space: normal;
  }

  .end {
    display: block;
  }

  .like {
    display: block;
    color: var(--muted);
    font-size: 14px;
  }

  /* what happens from one number to the next stands between them */
  .change {
    padding-left: 0 !important;
    color: var(--muted);
    font-size: 15px;
  }

  .between {
    display: inline-block;
    translate: 0 15px;
  }

  /* the name is typeset until somebody writes in it */
  .name input {
    position: absolute;
    inset: 4px;
    width: calc(100% - 8px);
    min-width: 40px;
    border: 0;
    border-radius: var(--r-s);
    background: var(--raised);
    font: italic 18px/1 var(--font-board);
    text-align: center;
    opacity: 0;
  }

  .name input:focus {
    outline: none;
    opacity: 1;
  }

  .new {
    min-width: 58px;
  }

  .new :global(.formula) {
    min-width: 26px;
  }

  .hint {
    position: absolute;
    top: 50%;
    left: 16px;
    display: grid;
    color: var(--faint);
    opacity: 0;
    translate: 0 -50%;
    pointer-events: none;
    transition: opacity var(--fast);
  }

  .busy .new:not(:focus-within) .hint {
    opacity: 1;
  }

  table :global(.remove) {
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
    opacity: 0;
    transition: opacity var(--fast);
  }

  table :global(.remove:hover) {
    background: var(--raised);
    color: var(--ink);
  }

  .above {
    bottom: 100%;
    left: 50%;
    translate: -50% 0;
  }

  @media (hover: hover) {
    th:hover > .remove {
      opacity: 1;
    }
  }

  th:focus-within > .remove {
    opacity: 1;
  }

  table :global(.hidden) {
    position: absolute;
    overflow: hidden;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
  }
</style>
