<!--
@component All ideas in one place: those of this board, and of every other one. A click goes to
one, and from each there is the way that led to it.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { board, keeper, openBoard } from '../../board/current.svelte';
  import type { IdeaObject } from '../../board/types';
  import { MOODS } from '../../objects/idea/moods';
  import { cssColor } from '../../theme/theme.svelte';
  import { attempt } from '../../ui/actions';
  import { ago } from '../../ui/ago';
  import Panel from '../../ui/Panel.svelte';
  import SearchField from '../../ui/SearchField.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import { shell } from '../../ui/shell.svelte';
  import { openedBeside } from '../../ui/stack';
  import { tip } from '../../ui/tip.svelte';
  import { boxesOf, lookAt, lookAtAll } from '../view';
  import { walk } from '../way/walk.svelte';
  import { elsewhere } from './all.svelte';
  import IdeaRow from './IdeaRow.svelte';
  import { countMoods, indexOf, searchIn, type Entry, type Mood } from './index-of';
  import { lit } from './Lights.svelte';

  let where = $state<'here' | 'all'>('here');
  let query = $state('');
  let mood = $state<Mood | null>(null);
  let list = $state<HTMLElement>();

  const close = () => (shell.left = null);
  $effect(() => openedBeside(close));

  let ticks = $state(0);
  const now = $derived.by(() => {
    void [ticks, board.log.steps];
    return Date.now();
  });
  onMount(() => {
    const clock = setInterval(() => ticks++, 30_000);
    return () => {
      clearInterval(clock);
      lit.ids = [];
    };
  });

  // a finished change may have changed them, or another board was opened
  const here = $derived.by(() => {
    void [board.log.steps, board.id];
    return indexOf(board.objects.values());
  });

  $effect(() => {
    if (where === 'here') return;
    // the open board is not among them, and it may be another one now
    void board.id;
    void attempt(() => elsewhere.read());
  });
  $effect(() => {
    const before = keeper.onListed;
    keeper.onListed = () => {
      before?.();
      if (where === 'all') void attempt(() => elsewhere.read());
    };
    return () => (keeper.onListed = before);
  });

  const everywhere = $derived(
    where === 'here' ? here.entries : [here, ...elsewhere.boards.map((b) => b.index)].flatMap((i) => i.entries)
  );
  const counts = $derived(countMoods(everywhere));
  // the last one with a mark may have lost it
  const marked = $derived(mood !== null && counts.has(mood) ? mood : null);
  const flat = $derived(query.trim() !== '' || marked !== null);

  const pick = (entries: readonly Entry[]) =>
    searchIn(marked === null ? entries : entries.filter((e) => e.mood === marked), query);
  const found = $derived(pick(here.entries));
  const others = $derived(
    where === 'here'
      ? []
      : elsewhere.boards
          .map((stored) => ({ stored, found: pick(stored.index.entries) }))
          .filter(({ found }) => found.length > 0)
  );
  const nothing = $derived(found.length === 0 && others.length === 0);

  function visit(id: string) {
    board.tool = 'select';
    board.select([id]);
    lookAt(id);
  }

  const go = (to: string, id: string, then: (id: string) => void) =>
    attempt(async () => {
      await openBoard(to);
      if (board.id === to && board.objects.has(id)) then(id);
    });

  function mark(id: string, mood: Mood) {
    board.update<IdeaObject>(id, { mood }, 'Mark idea');
  }

  function chooseLoose() {
    board.tool = 'select';
    board.select(here.loose);
    if (boxesOf(here.loose).length > 0) lookAtAll(here.loose);
  }

  /** The arrows go through the list, from the field at the top on. */
  function key(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.isComposing) return;
    const all = [...(list?.querySelectorAll<HTMLElement>('[data-entry]') ?? [])];
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[Math.max(0, Math.min(all.length - 1, at + step))].focus();
    e.preventDefault();
    e.stopPropagation();
  }

  function first(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.isComposing) {
      if (found.length > 0) visit(found[0].entry.id);
      else if (others.length > 0) {
        const { stored, found } = others[0];
        void go(stored.id, found[0].entry.id, visit);
      }
    } else if (e.key === 'Escape' && query) query = '';
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<Panel label="Ideas" left keys="esc" onclose={close}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="all" bind:this={list} onkeydown={key}>
    <div class="top">
      <Segmented
        label="Which boards"
        options={[
          { value: 'here', label: 'This board' },
          { value: 'all', label: 'All boards' }
        ]}
        value={where}
        onchange={(value) => (where = value)}
      />
      <div class="search">
        <SearchField bind:value={query} label="Search ideas" focused onkeydown={first} />
      </div>
      {#if [...counts.keys()].some((mood) => mood !== 'none')}
        <div class="moods" role="group" aria-label="Show only">
          {#each MOODS as { value, label, icon: Icon, color } (value)}
            {const n = $derived(counts.get(value) ?? 0)}
            {#if n > 0}
              <button
                type="button"
                class={{ pressed: marked === value }}
                style:--mood={cssColor(color)}
                aria-pressed={marked === value}
                aria-label="{label}: {n}"
                onclick={() => (mood = marked === value ? null : value)}
                onmousedown={(e) => e.preventDefault()}
                {@attach tip(label)}
              >
                <Icon size={15} strokeWidth={2} />{n}
              </button>
            {/if}
          {/each}
        </div>
      {/if}
    </div>

    {#if where === 'all' && found.length > 0}
      <h3>{board.name || 'Untitled'}<span>open now</span></h3>
    {/if}
    <ul>
      {#each found as f (f.entry.id)}
        <IdeaRow
          found={f}
          {now}
          {flat}
          chosen={board.selection.includes(f.entry.id)}
          onopen={() => visit(f.entry.id)}
          onway={() => walk.start(f.entry.id)}
          onpoint={(id) => (lit.ids = id === null ? [] : [id])}
          onmark={(mood) => mark(f.entry.id, mood)}
        />
      {/each}
    </ul>
    {#if !flat && here.loose.length > 0}
      <button
        type="button"
        class="loose"
        onclick={chooseLoose}
        onpointerenter={(e) => e.pointerType !== 'touch' && (lit.ids = here.loose)}
        onpointerleave={() => (lit.ids = [])}
        onmousedown={(e) => e.preventDefault()}
      >
        {here.loose.length === 1 ? '1 loose thought' : `${here.loose.length} loose thoughts`}
      </button>
    {/if}
    {#each others as { stored, found } (stored.id)}
      <h3>{stored.name || 'Untitled'}<span>{ago(stored.changed, now)}</span></h3>
      <ul>
        {#each found as f (f.entry.id)}
          <IdeaRow
            found={f}
            {now}
            {flat}
            onopen={() => go(stored.id, f.entry.id, visit)}
            onway={() => go(stored.id, f.entry.id, (id) => walk.start(id))}
          />
        {/each}
      </ul>
    {/each}

    {#if nothing}
      <p>
        {#if where === 'all' && elsewhere.reading}
          Reading your boards…
        {:else if flat}
          Nothing like that here.
        {:else}
          No ideas {where === 'here' ? 'on this board ' : ''}yet. Select what belongs together and
          press <kbd>I</kbd>, or start a note with a heading.
        {/if}
      </p>
    {/if}
  </div>
</Panel>

<style>
  .all {
    display: grid;
    min-width: 0;
  }

  .top {
    display: grid;
    gap: 10px;
    padding-bottom: 10px;
  }

  .search {
    display: flex;
  }

  .moods {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .moods button {
    display: flex;
    gap: 5px;
    align-items: center;
    height: 28px;
    padding: 0 10px 0 8px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: none;
    color: var(--muted);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    transition:
      border-color var(--fast),
      color var(--fast);
  }

  .moods button :global(svg) {
    color: var(--mood);
  }

  .moods .pressed {
    border-color: var(--mood);
    color: var(--ink);
  }

  @media (hover: hover) {
    .moods button:hover {
      color: var(--ink);
    }

    .loose:hover {
      background: var(--raised);
      color: var(--ink);
    }
  }

  ul {
    margin: 0 -8px;
    padding: 0;
    list-style: none;
  }

  h3 {
    display: flex;
    gap: 8px;
    align-items: baseline;
    justify-content: space-between;
    margin: 14px 0 2px;
    font-size: 12.5px;
    font-weight: 600;
  }

  h3 span {
    flex: none;
    color: var(--faint);
    font-weight: 400;
  }

  .top + h3 {
    margin-top: 2px;
  }

  .loose {
    justify-self: start;
    margin: 6px -8px 0;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    color: var(--muted);
    font-size: 12.5px;
  }

  p {
    margin: 4px 0 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.55;
  }

  kbd {
    padding: 1px 5px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    font: inherit;
    font-size: 11.5px;
  }

  @media (pointer: coarse) {
    .moods button {
      height: 38px;
      border-radius: 19px;
    }

    .loose {
      min-height: 44px;
    }
  }
</style>
