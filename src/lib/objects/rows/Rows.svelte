<!--
@component The lines of math of an object that shows things. There is always an empty one at the
end to write in. A line that lives in a note is the same line here: changing it changes the note.

- `rows`, `onchange(rows, label)`: the rows, and what to do when they change
- `looks(row)`: ways to draw it, when there are several
- `hint`: stands in the empty line, in LaTeX
- `plain`: only the lines, for objects that show what comes out by themselves and in no colour
- `unseen(line)`: why there is nothing to see of it, when it says nothing about that itself
-->
<script lang="ts">
  import Hidden from '@lucide/svelte/icons/eye-off';
  import Visible from '@lucide/svelte/icons/eye';
  import Play from '@lucide/svelte/icons/play';
  import Remove from '@lucide/svelte/icons/x';
  import Square from '@lucide/svelte/icons/square';
  import { tick } from 'svelte';
  import { newId } from '../../board/ids';
  import type { MathRow } from '../../board/types';
  import type { Look } from '../../draw/plane';
  import { cssColor } from '../../theme/theme.svelte';
  import ColorDots from '../../ui/ColorDots.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import type { Exit } from '../../ui/math/field';
  import MathLine from '../../ui/math/MathLine.svelte';
  import { markup } from '../../ui/math/render';
  import Popover from '../../ui/Popover.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import { newRow, withRow } from './rows';
  import { shownBy, writeIn } from './shown';
  import type { Unseen } from './unseen';

  interface Props {
    rows: readonly MathRow[];
    onchange: (rows: MathRow[], label: string) => void;
    looks?: (row: MathRow) => readonly Look[];
    hint?: string;
    plain?: boolean;
    unseen?: (line: string) => Unseen | undefined;
    audio?: (row: MathRow) => { playing: boolean; toggle: () => void } | null;
  }
  let { rows, onchange, looks, hint, plain = false, unseen, audio }: Props = $props();

  /** The empty line at the end becomes a row with the first thing written in it. */
  let next = $state(newId());
  const all = $derived<MathRow[]>([...rows, { id: next, src: '' }]);

  const fields: Record<string, ReturnType<typeof MathLine> | undefined> = $state({});
  let writing = $state<string | null>(null);

  /** Starts writing in the empty line at the end, as soon as it is there. */
  export async function focus(): Promise<void> {
    await tick();
    fields[next]?.focus();
  }

  function fresh(among: readonly MathRow[], init: Partial<MathRow>): MathRow {
    const { color, ...row } = newRow(among, init);
    return plain ? row : { ...row, color };
  }

  function write(row: MathRow, src: string) {
    const what = shownBy(row);
    const { owner } = what;
    if (owner) return writeIn({ ...what, owner }, src);
    if (row.id === next) {
      if (!src.trim()) return;
      onchange([...rows, fresh(rows, { id: next, src })], 'Write');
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
    sources.forEach((src, k) => made.splice(at + k, 0, fresh(made, { src })));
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

<ul class={{ plain }}>
  {#each all as row, i (row.id)}
    {const isNew = $derived(row.id === next)}
    {const what = $derived(shownBy(row))}
    {const why = $derived(isNew || row.hidden || writing === row.id ? undefined : unseen?.(row.id))}
    {const sound = $derived(isNew || row.hidden ? null : (audio?.(row) ?? null))}
    <li class={{ off: row.hidden, fresh: isNew, playing: !!sound?.playing }}>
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
        <div class="line">
          {#if isNew && hint && writing !== next}
            <span class="hint">{@html markup(hint, true)}</span>
          {/if}
          <MathLine
            bind:this={fields[row.id]}
            id={what.id}
            src={what.src}
            reading={isNew || plain ? false : 'below'}
            offers={false}
            onadd={(latex) => add(i, latex)}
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
        {#if why}
          <p>
            {why.say}
            {#if why.show}<button type="button" class="show" onclick={why.show}>Show</button>{/if}
          </p>
        {/if}
      </div>
      {#if !isNew}
        <div class="acts">
          {#if sound}
            <span class={{ sound: true, on: sound.playing }}>
              <IconButton
                small
                icon={sound.playing ? Square : Play}
                label={sound.playing ? 'Stop audio' : 'Listen to wave'}
                pressed={sound.playing}
                onclick={sound.toggle}
              />
            </span>
          {/if}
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
        value={shownBy(styled).color ?? null}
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
    padding: 2px 4px 2px 8px;
    border-radius: var(--r-s);
  }

  .plain > li {
    grid-template-columns: minmax(0, 1fr) auto;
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

  .line {
    position: relative;
    min-height: 32px;
    font-family: var(--font-board);
    font-size: 18px;
  }

  p {
    margin: 0 0 4px;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.4;
  }

  .show {
    position: relative;
    margin-left: 4px;
    padding: 1px 7px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-s);
    background: transparent;
    color: var(--ink);
    font: inherit;
    transition: background var(--fast);
  }

  /* small to look at, large enough to hit */
  .show::after {
    content: '';
    position: absolute;
    inset: -6px -4px;
  }

  .show:hover {
    background: var(--raised);
  }

  .hint {
    position: absolute;
    padding: 2px 0;
    color: var(--faint);
    pointer-events: none;
  }

  /* everywhere in the row is a place to start writing */
  .line :global([data-line]) {
    width: 100%;
  }

  /* a formula that is too long can be moved, and what is said about it stays in its place */
  .line :global([data-line] > .formula) {
    width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 2px 0;
    scrollbar-width: none;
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
    .off .acts,
    .playing .acts {
      opacity: 1;
    }
  }

  .sound.on :global(button[aria-pressed='true']) {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .style {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 10px;
  }
</style>
