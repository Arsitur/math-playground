<!--
@component The lines of math of an object that shows things. There is always an empty one at the
end to write in. A line that lives in a note is the same line here: changing it changes the note.

- `rows`, `onchange(rows, label)`: the rows, and what to do when they change
- `looks(row)`: ways to draw it, when there are several
- `hint`: stands in the empty line, in LaTeX
- `plain`: rows without colours, for objects that do not draw them
-->
<script lang="ts">
  import Hidden from '@lucide/svelte/icons/eye-off';
  import Visible from '@lucide/svelte/icons/eye';
  import Remove from '@lucide/svelte/icons/x';
  import { tick } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import { newId } from '../../board/ids';
  import type { BoardObject, Color, MathRow } from '../../board/types';
  import type { Look } from '../../draw/plane';
  import { cssColor } from '../../theme/theme.svelte';
  import ColorDots from '../../ui/ColorDots.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import type { Exit } from '../../ui/math/field';
  import MathLine from '../../ui/math/MathLine.svelte';
  import ReadingView from '../../ui/math/ReadingView.svelte';
  import { markup } from '../../ui/math/render';
  import Popover from '../../ui/Popover.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import { kindOf } from '../registry';
  import { written } from '../show';
  import { newRow, withRow } from './rows';

  interface Props {
    rows: readonly MathRow[];
    onchange: (rows: MathRow[], label: string) => void;
    looks?: (row: MathRow) => readonly Look[];
    hint?: string;
    plain?: boolean;
  }
  let { rows, onchange, looks, hint, plain = false }: Props = $props();

  /** The empty line at the end becomes a row with the first thing written in it. */
  let next = $state(newId());
  const all = $derived<MathRow[]>([...rows, { id: next, src: '' }]);

  const fields: Record<string, ReturnType<typeof MathLine> | undefined> = $state({});
  let writing = $state<string | null>(null);

  /** What a row shows: a line from somewhere else, or its own. */
  function shown(row: MathRow): { id: string; src: string; owner?: BoardObject; color?: Color } {
    // answers about the row change when the other line does, or comes back
    live.read(row.id);
    const from = row.ref === undefined ? null : written(row.ref);
    if (!from) return { id: row.id, src: row.src, color: row.color };
    const { owner, line } = from;
    const color = row.chosen ? row.color : ((line.color as Color | undefined) ?? row.color);
    return { id: line.id, src: line.src, owner, color };
  }

  /** Starts writing in the empty line at the end. */
  export function focus(): void {
    fields[next]?.focus();
  }

  function write(row: MathRow, src: string) {
    const { owner, id } = shown(row);
    if (owner) {
      const patch = kindOf(owner).setLine?.(owner, id, src);
      if (patch) board.update(owner.id, patch as Partial<BoardObject>, 'Write');
      return;
    }
    if (row.id === next) {
      if (!src.trim()) return;
      onchange([...rows, newRow(rows, { id: next, src })], 'Write');
      next = newId();
      return;
    }
    onchange(withRow(rows, row.id, { src }), 'Write');
  }

  const change = (row: MathRow, patch: Partial<MathRow>, label: string) =>
    onchange(withRow(rows, row.id, patch), label);

  function remove(row: MathRow) {
    onchange(
      rows.filter((r) => r.id !== row.id),
      'Remove a line'
    );
  }

  async function goTo(i: number, at: 'start' | 'end') {
    await tick();
    const row = all[i];
    if (row) fields[row.id]?.focus(at);
  }

  function add(at: number, ...sources: string[]) {
    let made = [...rows];
    sources.forEach((src, k) => made.splice(at + k, 0, newRow(made, { src })));
    onchange(made, 'Write');
  }

  function enter(i: number) {
    // there is an empty one already
    if (all[i + 1] && !all[i + 1].src.trim()) return void goTo(i + 1, 'end');
    add(i + 1, '');
    void goTo(i + 1, 'end');
  }

  function exit(i: number, way: Exit) {
    if (way === 'up' || way === 'left' || way === 'previous') void goTo(i - 1, 'end');
    else if (way !== 'escape') void goTo(i + 1, way === 'right' ? 'start' : 'end');
  }

  function done(row: MathRow) {
    writing = null;
    // a line that was emptied is not worth keeping
    if (row.id !== next && row.ref === undefined && !row.src.trim()) remove(row);
  }

  let styling = $state<{ id: string; at: Element } | null>(null);
  const styled = $derived(rows.find((row) => row.id === styling?.id));
  const ways = $derived(styled ? (looks?.(styled) ?? []) : []);
</script>

<ul>
  {#each all as row, i (row.id)}
    {const isNew = $derived(row.id === next)}
    {const what = $derived(shown(row))}
    <li class={{ off: row.hidden, fresh: isNew }}>
      {#if !plain}
        {#if isNew}
          <span class="dot none"></span>
        {:else}
          <button
            type="button"
            class="dot"
            aria-label="How it is drawn"
            aria-expanded={styling?.id === row.id}
            style:color={cssColor(what.color)}
            onclick={(e) => (styling = styling?.id === row.id ? null : { id: row.id, at: e.currentTarget })}
          ></button>
        {/if}
      {/if}
      <div class="what">
        <div class="formula">
          {#if isNew && hint && writing !== next}
            <span class="hint">{@html markup(hint, true)}</span>
          {/if}
          <MathLine
            bind:this={fields[row.id]}
            id={what.id}
            src={what.src}
            reading={false}
            onsee={() => {}}
            onchange={(src) => write(row, src)}
            onenter={() => enter(i)}
            onexit={(way) => exit(i, way)}
            ondeleteempty={() => {
              if (!isNew) remove(row);
              void goTo(Math.max(0, i - 1), 'end');
            }}
            onlines={(rest) => add(i + 1, ...rest)}
            onfocus={() => (writing = row.id)}
            onblur={() => done(row)}
          />
        </div>
        {#if !isNew}
          <div class="reading">
            <ReadingView
              reading={live.read(row.id)}
              typing={writing === row.id}
              src={what.src}
              onadd={(latex) => add(i, latex)}
            />
          </div>
        {/if}
      </div>
      {#if !isNew}
        <div class="acts">
          {#if !plain}
            <IconButton
              small
              icon={row.hidden ? Hidden : Visible}
              label={row.hidden ? 'Show' : 'Hide'}
              onclick={() => change(row, { hidden: row.hidden ? undefined : true }, 'Hide a line')}
            />
          {/if}
          <IconButton small icon={Remove} label="Remove" onclick={() => remove(row)} />
        </div>
      {/if}
    </li>
  {/each}
</ul>

{#if styling && styled}
  <Popover anchor={styling.at} label="How it is drawn" onclose={() => (styling = null)}>
    <div class="style">
      <ColorDots
        wrap
        value={shown(styled).color ?? null}
        onpick={(color) => change(styled, { color, chosen: true }, 'Recolour')}
      />
      {#if ways.length > 1}
        <Segmented
          label="Drawn as"
          options={ways.map(({ as, label }) => ({ value: as ?? '', label }))}
          value={styled.as ?? ''}
          onchange={(as) =>
            change(styled, { as: (as || undefined) as MathRow['as'] }, 'Draw it differently')}
        />
      {/if}
    </div>
  </Popover>
{/if}

<style>
  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0 -8px;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: start;
    gap: 6px;
    padding: 5px 4px 5px 8px;
    border-radius: var(--r-s);
  }

  @media (hover: hover) {
    li:not(.fresh):hover {
      background: var(--raised);
    }
  }

  .dot {
    position: relative;
    width: 14px;
    height: 14px;
    margin-top: 7px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: currentColor;
  }

  /* small to look at, large enough to hit */
  .dot::after {
    position: absolute;
    inset: -9px;
    content: '';
  }

  .off .dot {
    background: none;
    box-shadow: inset 0 0 0 2px currentColor;
  }

  .dot.none {
    background: none;
    box-shadow: inset 0 0 0 1.5px var(--line-strong);
  }

  .off .what {
    opacity: 0.45;
  }

  .formula {
    position: relative;
    min-height: 28px;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 2px 0;
    font-family: var(--font-board);
    font-size: 18px;
    scrollbar-width: none;
  }

  .hint {
    position: absolute;
    color: var(--faint);
    pointer-events: none;
  }

  /* everywhere in the row is a place to start writing */
  .formula :global(.line) {
    min-width: 100%;
  }

  .formula :global(.line > .formula) {
    min-width: 100%;
  }

  .reading {
    font-size: 15px;
  }

  .reading :global(.reading) {
    white-space: normal;
  }

  .acts {
    display: flex;
  }

  @media (hover: hover) {
    .acts {
      opacity: 0;
    }

    li:hover .acts,
    li:focus-within .acts,
    .off .acts {
      opacity: 1;
    }
  }

  .style {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 10px;
  }
</style>
