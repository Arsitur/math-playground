<!-- @component All boards, as cards. Covers the open one while it is shown. -->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy-plus';
  import Download from '@lucide/svelte/icons/download';
  import More from '@lucide/svelte/icons/ellipsis';
  import Moon from '@lucide/svelte/icons/moon';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Plus from '@lucide/svelte/icons/plus';
  import Search from '@lucide/svelte/icons/search';
  import Sun from '@lucide/svelte/icons/sun';
  import Trash from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import X from '@lucide/svelte/icons/x';
  import { onMount, tick } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { board, keeper, openBoard } from '../board/current.svelte';
  import { duplicateBoard, listBoards, renameBoard } from '../board/library';
  import type { Card } from '../board/persist';
  import { theme } from '../theme/theme.svelte';
  import { attempt, saveAsFile } from './actions';
  import { ago } from './ago';
  import BoardSketch from './BoardSketch.svelte';
  import Button from './Button.svelte';
  import { run } from './commands';
  import { fuzzy } from './fuzzy';
  import IconButton from './IconButton.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { shell } from './shell.svelte';
  import { opened } from './stack';

  const narrow = new MediaQuery('max-width: 640px');

  /** Null until they have been read. */
  let cards = $state.raw<Card[] | null>(null);
  let query = $state('');
  let renaming = $state<string | null>(null);
  let menu = $state.raw<{ card: Card; anchor: Element } | null>(null);
  let page: HTMLElement;
  let now = $state(Date.now());

  const found = $derived.by(() => {
    if (!cards || !query.trim()) return cards ?? [];
    return cards
      .map((card) => ({ card, match: fuzzy(query, card.name) }))
      .filter((r) => r.match !== null)
      .sort((a, b) => b.match!.score - a.match!.score)
      .map((r) => r.card);
  });

  async function read() {
    await attempt(async () => {
      cards = await listBoards();
      now = Date.now();
    });
    cards ??= [];
  }

  onMount(() => {
    void keeper.flush().then(read);
    keeper.onListed = () => void read();
    const gone = opened(close);
    const clock = setInterval(() => (now = Date.now()), 30_000);
    page.focus();
    return () => {
      keeper.onListed = null;
      clearInterval(clock);
      gone();
    };
  });

  function close() {
    if (board.loaded) shell.boards = false;
  }

  const open = (id: string) =>
    attempt(async () => {
      if (id !== board.id) await openBoard(id);
      shell.boards = false;
    });

  async function rename(id: string) {
    renaming = id;
    await tick();
    const field = page.querySelector<HTMLInputElement>('.card input');
    field?.focus();
    field?.select();
  }

  function renamed(card: Card, name: string) {
    renaming = null;
    const next = name.trim().slice(0, 120);
    if (next && next !== card.name) void attempt(() => renameBoard(card.id, next)).then(read);
  }

  const itemsFor = (card: Card): (MenuItem | 'line')[] => [
    { label: 'Rename', icon: Pencil, run: () => void rename(card.id) },
    {
      label: 'Duplicate',
      icon: Copy,
      run: () => void attempt(() => duplicateBoard(card.id)).then(read)
    },
    { label: 'Export', icon: Download, run: () => void attempt(() => saveAsFile(card.id)) },
    'line',
    {
      label: 'Delete',
      icon: Trash,
      danger: true,
      run: () => (shell.deleting = { id: card.id, name: card.name })
    }
  ];

  const things = (n: number) => (n === 0 ? 'Empty' : n === 1 ? '1 thing' : `${n} things`);
</script>

<div class="page" bind:this={page} role="dialog" aria-label="All boards" tabindex="-1">
  <div class="inner">
    <header>
      <h1>Boards</h1>
      <label class="search">
        <Search size={16} strokeWidth={1.75} />
        <input
          type="search"
          bind:value={query}
          placeholder="Search"
          aria-label="Search boards by name"
          autocomplete="off"
          spellcheck="false"
          onkeydown={(e) => e.key === 'Enter' && found[0] && void open(found[0].id)}
        />
      </label>
      <div class="actions">
        {#if narrow.current}
          <IconButton icon={Upload} label="Import board" onclick={() => run('board.import')} />
        {:else}
          <Button icon={Upload} onclick={() => run('board.import')}>Import</Button>
        {/if}
        <Button tone="strong" icon={Plus} onclick={() => run('board.new')}>New board</Button>
      </div>
      <div class="corner">
        <IconButton
          icon={theme.name === 'night' ? Sun : Moon}
          label={theme.name === 'night' ? 'Switch to paper' : 'Switch to night'}
          onclick={() => theme.toggle()}
        />
        {#if board.loaded}
          <IconButton icon={X} label="Back to the board" keys="esc" onclick={close} />
        {/if}
      </div>
    </header>

    {#if cards && cards.length === 0}
      <p class="empty">No boards yet. A new one is saved as soon as you write on it.</p>
    {:else if cards && found.length === 0}
      <p class="empty">No board is called "{query.trim()}".</p>
    {/if}

    <ul>
      {#each found as card (card.id)}
        <li class={['card', { current: card.id === board.id }]}>
          <button
            type="button"
            class="sketch"
            aria-label="Open {card.name}"
            onclick={() => void open(card.id)}
          >
            <BoardSketch sketch={card.sketch} />
          </button>
          <div class="about">
            <div class="words">
              {#if renaming === card.id}
                <input
                  data-escape
                  value={card.name}
                  maxlength="120"
                  aria-label="Name of the board"
                  autocomplete="off"
                  spellcheck="false"
                  onblur={(e) => renamed(card, e.currentTarget.value)}
                  onkeydown={(e) => {
                    if (e.key === 'Escape') e.currentTarget.value = card.name;
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                    e.stopPropagation();
                  }}
                />
              {:else}
                <span class="name">{card.name}</span>
              {/if}
              <span class="when">{ago(card.changed, now)}, {things(card.count).toLowerCase()}</span>
            </div>
            <IconButton
              icon={More}
              label="More about {card.name}"
              small
              expanded={menu?.card.id === card.id}
              onclick={(e) => (menu = menu ? null : { card, anchor: e.currentTarget })}
            />
          </div>
        </li>
      {/each}
    </ul>
  </div>
</div>

{#if menu}
  <Menu
    items={itemsFor(menu.card)}
    anchor={menu.anchor}
    align="end"
    label={menu.card.name}
    onclose={() => (menu = null)}
  />
{/if}

<style>
  .page {
    position: fixed;
    inset: 0;
    z-index: 40;
    overflow-y: auto;
    outline: none;
    background: var(--surface);
    -webkit-overflow-scrolling: touch;
    animation: appear var(--fast);
  }

  .inner {
    max-width: 1240px;
    margin: 0 auto;
    padding: calc(28px + env(safe-area-inset-top)) calc(32px + env(safe-area-inset-right))
      calc(48px + env(safe-area-inset-bottom)) calc(32px + env(safe-area-inset-left));
  }

  header {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 16px;
    align-items: center;
    margin-bottom: 28px;
  }

  h1 {
    margin: 0;
    font: 500 30px/1.2 var(--font-board);
  }

  .search {
    display: flex;
    flex: 0 1 260px;
    gap: 8px;
    align-items: center;
    min-width: 140px;
    height: 34px;
    margin-left: auto;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    color: var(--faint);
  }

  .search:focus-within {
    border-color: var(--accent);
  }

  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--ink);
    appearance: none;
  }

  .search input::placeholder {
    color: var(--faint);
    opacity: 1;
  }

  .search input::-webkit-search-cancel-button {
    appearance: none;
  }

  .actions,
  .corner {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .corner {
    gap: 2px;
    margin-right: -7px;
  }

  .empty {
    margin: 12vh 0;
    color: var(--muted);
    font-size: 15px;
    text-align: center;
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 28px 20px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sketch {
    display: block;
    width: 100%;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: none;
    aspect-ratio: 3 / 2;
    transition: border-color var(--fast);
  }

  @media (hover: hover) {
    .sketch:hover {
      border-color: var(--line-strong);
    }
  }

  .current .sketch {
    border-color: var(--accent);
  }

  .about {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 0 0 2px;
  }

  .words {
    display: grid;
    flex: 1;
    min-width: 0;
  }

  .name {
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .when {
    color: var(--muted);
    font-size: 12.5px;
  }

  .about input {
    min-width: 0;
    margin: -3px -6px;
    padding: 2px 5px;
    border: 1px solid var(--accent);
    border-radius: var(--r-s);
    outline: none;
    background: var(--paper);
    font-weight: 500;
  }

  @media (max-width: 640px) {
    .inner {
      padding-right: 16px;
      padding-left: 16px;
    }

    header {
      gap: 14px 6px;
      margin-bottom: 22px;
    }

    /* the title and the corner fill the first row, the rest goes below them */
    h1 {
      flex: 1 0 calc(100% - 110px);
    }

    .corner {
      order: 1;
    }

    .search {
      flex: 1 1 100px;
      order: 2;
      min-width: 0;
      height: 44px;
      margin: 0;
    }

    .actions {
      gap: 6px;
      order: 3;
    }

    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px 12px;
    }
  }

  @media (pointer: coarse) {
    .search {
      height: 44px;
    }

    .search input {
      font-size: 16px;
    }
  }

  @keyframes appear {
    from {
      opacity: 0;
    }
  }
</style>
