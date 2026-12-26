<!--
@component All boards, as cards.

- `query`: only those whose name fits these words
-->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy-plus';
  import Download from '@lucide/svelte/icons/download';
  import More from '@lucide/svelte/icons/ellipsis';
  import FolderInput from '@lucide/svelte/icons/folder-input';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Shapes from '@lucide/svelte/icons/shapes';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { onMount, tick } from 'svelte';
  import { board, keeper } from '../board/current.svelte';
  import { duplicateBoard, listBoards, renameBoard } from '../board/library';
  import type { Card } from '../board/persist';
  import { saveBoardAsExample } from '../examples/user';
  import { attempt, saveAsFile, showBoard } from './actions';
  import { ago } from './ago';
  import BoardSketch from './BoardSketch.svelte';
  import { fuzzy } from './fuzzy';
  import IconButton from './IconButton.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { shell } from './shell.svelte';
  import { toast } from './toasts.svelte';

  let { query }: { query: string } = $props();

  /** Null until they have been read. */
  let cards = $state.raw<Card[] | null>(null);
  let renaming = $state<string | null>(null);
  let menu = $state.raw<{ card: Card; anchor: Element } | null>(null);
  let list = $state<HTMLElement>();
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
    const clock = setInterval(() => (now = Date.now()), 30_000);
    return () => {
      keeper.onListed = null;
      clearInterval(clock);
    };
  });

  /** Opens the one that fits best. */
  export function openFirst() {
    if (found[0]) void showBoard(found[0].id);
  }

  async function rename(id: string) {
    renaming = id;
    await tick();
    const field = list?.querySelector<HTMLInputElement>('.card input');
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
    {
      label: 'Copy to Examples',
      icon: Shapes,
      run: () =>
        void attempt(async () => {
          const id = await saveBoardAsExample(card.id);
          if (id) toast(`Copied "${card.name}" to My examples.`);
        })
    },
    {
      label: 'Move to Examples',
      icon: FolderInput,
      run: () =>
        void attempt(async () => {
          const id = await saveBoardAsExample(card.id, { removeBoard: true });
          if (id) {
            toast(`Moved "${card.name}" to My examples.`);
            await read();
          }
        })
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

{#if cards && cards.length === 0}
  <p class="empty">No boards yet. A new one is saved as soon as you write on it.</p>
{:else if cards && found.length === 0}
  <p class="empty">No board is called "{query.trim()}".</p>
{/if}

<ul bind:this={list}>
  {#each found as card (card.id)}
    <li class={['card', { current: card.id === board.id }]}>
      <button
        type="button"
        class="sketch"
        aria-label="Open {card.name}"
        onclick={() => void showBoard(card.id)}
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

  /* the name below it opens the board as well */
  .card {
    position: relative;
  }

  .sketch::after {
    position: absolute;
    inset: 0;
    content: '';
  }

  .about > :global(button),
  .about input {
    position: relative;
    z-index: 1;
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
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px 12px;
    }
  }
</style>
