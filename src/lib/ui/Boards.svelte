<!--
@component All boards, as cards.

- `query`: only those whose name or tags fit these words
-->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy-plus';
  import Download from '@lucide/svelte/icons/download';
  import More from '@lucide/svelte/icons/ellipsis';
  import FolderInput from '@lucide/svelte/icons/folder-input';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Pin from '@lucide/svelte/icons/pin';
  import PinOff from '@lucide/svelte/icons/pin-off';
  import Shapes from '@lucide/svelte/icons/shapes';
  import Tag from '@lucide/svelte/icons/tag';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { onMount, tick } from 'svelte';
  import { board, keeper } from '../board/current.svelte';
  import {
    duplicateBoard,
    listBoards,
    renameBoard,
    sanitizeTags,
    setBoardTags,
    togglePinBoard
  } from '../board/library';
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
  let editingTags = $state<string | null>(null);
  let tagCancelled = false;
  let selectedTag = $state<string | null>(null);
  let menu = $state.raw<{ card: Card; anchor: Element } | null>(null);
  let list = $state<HTMLElement>();
  let now = $state(Date.now());

  const tagCounts = $derived.by(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const card of cards ?? []) {
      const seen = new Set<string>();
      for (const tag of card.tags ?? []) {
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const existing = counts.get(key);
        if (existing) existing.count++;
        else counts.set(key, { label: tag, count: 1 });
      }
    }
    return [...counts.entries()]
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  const activeTag = $derived(
    selectedTag && tagCounts.some((t) => t.key === selectedTag) ? selectedTag : null
  );

  const activeTagLabel = $derived(
    activeTag ? (tagCounts.find((t) => t.key === activeTag)?.label ?? activeTag) : null
  );

  const found = $derived.by(() => {
    if (!cards) return [];
    const filtered = activeTag
      ? cards.filter((card) => (card.tags ?? []).some((t) => t.toLowerCase() === activeTag))
      : cards;
    const q = query.trim();
    if (!q) return filtered;
    return filtered
      .map((card) => {
        const nameMatch = fuzzy(q, card.name);
        const tags = card.tags ?? [];
        const tagText = tags.join(' ');
        const tagMatch = tags.length > 0 ? fuzzy(q, tagText) : null;
        const combinedMatch = tags.length > 0 ? fuzzy(q, `${card.name} ${tagText}`) : null;
        const match = nameMatch ?? tagMatch ?? combinedMatch;
        if (!match) return null;
        const score = nameMatch ? nameMatch.score + 4 : tagMatch ? tagMatch.score + 2 : match.score;
        return { card, score };
      })
      .filter((r): r is { card: Card; score: number } => r !== null)
      .sort(
        (a, b) =>
          b.score - a.score ||
          (b.card.pinned === true ? 1 : 0) - (a.card.pinned === true ? 1 : 0) ||
          b.card.changed - a.card.changed
      )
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
    editingTags = null;
    renaming = id;
    await tick();
    const field = list?.querySelector<HTMLInputElement>('.card input.rename-input');
    field?.focus();
    field?.select();
  }

  function renamed(card: Card, name: string) {
    renaming = null;
    const next = name.trim().slice(0, 120);
    if (next && next !== card.name) void attempt(() => renameBoard(card.id, next)).then(read);
  }

  async function editTags(id: string) {
    renaming = null;
    tagCancelled = false;
    editingTags = id;
    await tick();
    const field = list?.querySelector<HTMLInputElement>('.card input.tags-input');
    field?.focus();
    field?.select();
  }

  function tagsSaved(card: Card, raw: string) {
    const cancelled = tagCancelled;
    tagCancelled = false;
    editingTags = null;
    if (cancelled) return;
    const next = sanitizeTags(raw.split(','));
    const prev = card.tags ?? [];
    const same = next.length === prev.length && next.every((t, i) => t === prev[i]);
    if (!same) void attempt(() => setBoardTags(card.id, next)).then(read);
  }

  const itemsFor = (card: Card): (MenuItem | 'line')[] => [
    {
      label: card.pinned ? 'Unpin' : 'Pin',
      icon: card.pinned ? PinOff : Pin,
      run: () => void attempt(() => togglePinBoard(card.id)).then(read)
    },
    {
      label: 'Edit tags',
      icon: Tag,
      run: () => void editTags(card.id)
    },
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

{#if cards && tagCounts.length > 0}
  <div class="filters" role="group" aria-label="Filter boards by tag">
    <button
      type="button"
      class={['chip', { active: activeTag === null }]}
      aria-pressed={activeTag === null}
      onclick={() => (selectedTag = null)}
    >
      <span>All</span>
      <span class="count">{cards.length}</span>
    </button>
    {#each tagCounts as tag (tag.key)}
      <button
        type="button"
        class={['chip', { active: activeTag === tag.key }]}
        aria-pressed={activeTag === tag.key}
        onclick={() => (selectedTag = activeTag === tag.key ? null : tag.key)}
      >
        <span>{tag.label}</span>
        <span class="count">{tag.count}</span>
      </button>
    {/each}
  </div>
{/if}

{#if cards && cards.length === 0}
  <p class="empty">No boards yet. A new one is saved as soon as you write on it.</p>
{:else if cards && found.length === 0}
  {#if query.trim() && activeTagLabel}
    <p class="empty">No board matches "{query.trim()}" in "{activeTagLabel}".</p>
  {:else if query.trim()}
    <p class="empty">No board matches "{query.trim()}".</p>
  {:else}
    <p class="empty">No boards tagged "{activeTagLabel}".</p>
  {/if}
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
              class="rename-input"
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
            <span class="name-row">
              {#if card.pinned}
                <span class="pin-badge" title="Pinned" aria-label="Pinned">
                  <Pin size={12} strokeWidth={2} />
                </span>
              {/if}
              <span class="name">{card.name}</span>
            </span>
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
      {#if editingTags === card.id}
        <input
          class="tags-input"
          data-escape
          value={(card.tags ?? []).join(', ')}
          placeholder="Add tags separated by commas"
          aria-label="Tags for {card.name}"
          autocomplete="off"
          spellcheck="false"
          onblur={(e) => tagsSaved(card, e.currentTarget.value)}
          onkeydown={(e) => {
            if (e.key === 'Escape') {
              tagCancelled = true;
              e.currentTarget.blur();
            } else if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
            e.stopPropagation();
          }}
        />
      {:else if card.tags && card.tags.length > 0}
        <div class="tags">
          {#each card.tags as tag (tag.toLowerCase())}
            <button
              type="button"
              class={['tag-pill', { active: activeTag === tag.toLowerCase() }]}
              onclick={() =>
                (selectedTag = activeTag === tag.toLowerCase() ? null : tag.toLowerCase())}
            >
              {tag}
            </button>
          {/each}
        </div>
      {/if}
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
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin: 0 0 18px;
  }

  .chip {
    display: inline-flex;
    gap: 5px;
    align-items: center;
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--paper);
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1;
    transition:
      border-color var(--fast),
      color var(--fast),
      background-color var(--fast);
  }

  .chip .count {
    color: var(--faint);
    font-size: 11.5px;
  }

  @media (hover: hover) {
    .chip:hover {
      border-color: var(--line-strong);
      color: inherit;
    }
  }

  .chip.active {
    border-color: var(--accent);
    background: var(--raised);
    color: inherit;
  }

  .chip.active .count {
    color: var(--muted);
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
  .about input,
  .tags button,
  .tags-input {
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

  .name-row {
    display: flex;
    gap: 5px;
    align-items: center;
    min-width: 0;
  }

  .pin-badge {
    display: inline-flex;
    flex: none;
    color: var(--faint);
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

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 6px 0 0 2px;
  }

  .tag-pill {
    padding: 1px 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.5;
    transition:
      border-color var(--fast),
      color var(--fast),
      background-color var(--fast);
  }

  @media (hover: hover) {
    .tag-pill:hover {
      border-color: var(--line-strong);
      color: inherit;
    }
  }

  .tag-pill.active {
    border-color: var(--accent);
    background: var(--raised);
    color: inherit;
  }

  .tags-input {
    width: 100%;
    margin: 6px 0 0;
    padding: 3px 6px;
    border: 1px solid var(--accent);
    border-radius: var(--r-s);
    outline: none;
    background: var(--paper);
    font-size: 12.5px;
  }

  @media (max-width: 640px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px 12px;
    }
  }
</style>
