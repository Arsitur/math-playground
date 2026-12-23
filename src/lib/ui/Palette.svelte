<!--
@component Finds everything: what can be done, what can be put on the board, and every word that
is written on it. Typing narrows it down, arrows move, Enter chooses.
-->
<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import type { Component } from 'svelte';
  import { board } from '../board/current.svelte';
  import { findKind } from '../objects/registry';
  import { showAll } from './actions';
  import { allCommands, keysOf, possible, type Command } from './commands';
  import Dialog from './Dialog.svelte';
  import { fuzzy, plain } from './fuzzy';
  import { shown } from './keys';

  let { onclose }: { onclose: () => void } = $props();

  interface Row {
    key: string;
    text: string;
    hint?: string;
    keys?: string;
    icon?: Component<{ size?: number | string; strokeWidth?: number | string }>;
    /** Which letters to stress. */
    at: number[];
    score: number;
    section: 'Actions' | 'On this board';
    run: () => void;
  }

  /** More than this nobody reads. */
  const MOST_WORDS = 30;

  let query = $state('');
  let chosen = $state(0);
  let list = $state<HTMLElement>();

  // read once: the board does not change while this is open
  const commands = allCommands().filter((c) => !c.quiet && possible(c));
  const words = board.order.flatMap((id) => {
    const object = board.objects.get(id)!;
    const kind = findKind(object.type);
    const text = kind?.words?.(object).replace(/\s+/g, ' ').trim();
    return text ? [{ id, text, icon: kind!.icon }] : [];
  });

  const rows = $derived.by((): Row[] => {
    const found: Row[] = [];
    for (const command of commands) {
      const match = best(command);
      if (match) found.push(match);
    }
    found.sort((a, b) => b.score - a.score);
    if (!query.trim()) return found;
    const texts: Row[] = [];
    for (const { id, text, icon } of words) {
      const match = fuzzy(query, text);
      if (!match) continue;
      const cut = excerpt(text, match.at);
      texts.push({
        key: `object ${id}`,
        text: cut.text,
        at: cut.at,
        score: match.score,
        icon,
        section: 'On this board',
        run: () => {
          board.tool = 'select';
          board.select([id]);
          showAll([id]);
        }
      });
    }
    texts.sort((a, b) => b.score - a.score);
    return [...found, ...texts.slice(0, MOST_WORDS)];
  });

  function best(command: Command): Row | null {
    const { label, hint, id, icon, run } = command;
    const match = fuzzy(query, label);
    // found by its other words it is less likely what was meant
    const other = match ? null : fuzzy(query, `${label} ${hint ?? ''}`);
    if (!match && !other) return null;
    return {
      key: id,
      text: label,
      hint,
      keys: keysOf(id),
      icon,
      at: match?.at ?? [],
      score: match?.score ?? other!.score - 10,
      section: 'Actions',
      run
    };
  }

  /** The part of a long text around the first match. */
  function excerpt(text: string, at: readonly number[]): { text: string; at: number[] } {
    const first = at[0] ?? 0;
    const from = text.length <= 70 || first < 40 ? 0 : text.lastIndexOf(' ', first - 20) + 1;
    const lead = from > 0 ? '… ' : '';
    return {
      text: lead + text.slice(from, from + 90),
      at: at.map((i) => i - from + lead.length).filter((i) => i >= 0)
    };
  }

  /** The text in pieces, those that match marked. */
  function pieces(text: string, at: readonly number[]): { text: string; hit: boolean }[] {
    const hits = new Set(at);
    const parts: { text: string; hit: boolean }[] = [];
    [...text].forEach((letter, i) => {
      const hit = hits.has(i);
      const last = parts.at(-1);
      if (last && last.hit === hit) last.text += letter;
      else parts.push({ text: letter, hit });
    });
    return parts;
  }

  $effect(() => {
    void plain(query);
    chosen = 0;
  });

  $effect(() => {
    list?.querySelector(`[data-row="${chosen}"]`)?.scrollIntoView({ block: 'nearest' });
  });

  function go(row: Row | undefined) {
    if (!row) return;
    onclose();
    row.run();
  }

  function key(e: KeyboardEvent) {
    if (e.isComposing) return;
    const n = rows.length;
    if (e.key === 'ArrowDown') chosen = n ? (chosen + 1) % n : 0;
    else if (e.key === 'ArrowUp') chosen = n ? (chosen - 1 + n) % n : 0;
    else if (e.key === 'PageDown') chosen = Math.min(chosen + 8, Math.max(n - 1, 0));
    else if (e.key === 'PageUp') chosen = Math.max(chosen - 8, 0);
    else if (e.key === 'Enter') go(rows[chosen]);
    else return;
    e.preventDefault();
  }
</script>

<Dialog title="Find anything" width={600} bare {onclose}>
  <div class="palette">
    <div class="field">
      <Search size={18} strokeWidth={1.75} />
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:value={query}
        onkeydown={key}
        autofocus
        placeholder="Find an action, or words on this board"
        aria-label="Find anything"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={rows.length > 0 ? `row-${chosen}` : undefined}
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="go"
      />
    </div>
    <div class="list" id="palette-list" role="listbox" aria-label="Results" bind:this={list}>
      {#each rows as row, i (row.key)}
        {#if query.trim() && row.section !== rows[i - 1]?.section && rows.at(-1)?.section !== 'Actions'}
          <h3 role="presentation">{row.section}</h3>
        {/if}
        {const Icon = $derived(row.icon)}
        <button
          type="button"
          role="option"
          id="row-{i}"
          data-row={i}
          aria-selected={i === chosen}
          tabindex="-1"
          onclick={() => go(row)}
          onpointermove={() => (chosen = i)}
        >
          <span class="icon">{#if Icon}<Icon size={17} strokeWidth={1.75} />{/if}</span>
          <span class="text">
            {#each pieces(row.text, row.at) as piece, k (k)}
              {#if piece.hit}<b>{piece.text}</b>{:else}{piece.text}{/if}
            {/each}
            {#if row.hint}<span class="hint">{row.hint}</span>{/if}
          </span>
          {#if row.keys}
            <span class="keys">
              {#each shown(row.keys) as part, k (k)}<kbd>{part}</kbd>{/each}
            </span>
          {/if}
        </button>
      {:else}
        <p>Nothing found. Try fewer letters.</p>
      {/each}
    </div>
  </div>
</Dialog>

<style>
  .palette {
    display: flex;
    flex-direction: column;
    height: min(460px, calc(var(--room, 100dvh) - 48px));
  }

  .field {
    display: flex;
    flex: none;
    gap: 12px;
    align-items: center;
    padding: 0 16px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
  }

  input {
    flex: 1;
    min-width: 0;
    height: 52px;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--ink);
    font-size: 16px;
  }

  input::placeholder {
    color: var(--faint);
    opacity: 1;
  }

  .list {
    flex: 1;
    padding: 6px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  h3 {
    margin: 0;
    padding: 10px 10px 4px;
    color: var(--faint);
    font-size: 12.5px;
    font-weight: 500;
  }

  button {
    display: flex;
    gap: 12px;
    align-items: center;
    width: 100%;
    min-height: 36px;
    padding: 5px 10px;
    border: 0;
    border-radius: 8px;
    background: none;
    text-align: left;
  }

  button[aria-selected='true'] {
    background: var(--raised);
  }

  .icon {
    display: grid;
    flex: none;
    width: 18px;
    color: var(--muted);
    place-items: center;
  }

  .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hint {
    margin-left: 8px;
    color: var(--faint);
  }

  b {
    color: var(--accent);
    font-weight: inherit;
  }

  .keys {
    display: flex;
    flex: none;
    gap: 3px;
  }

  kbd {
    min-width: 20px;
    padding: 0 5px;
    border: 1px solid var(--line);
    border-radius: 5px;
    color: var(--muted);
    font: 12px/18px var(--font-ui);
    text-align: center;
  }

  button[aria-selected='true'] kbd {
    border-color: var(--line-strong);
  }

  p {
    margin: 0;
    padding: 24px 12px;
    color: var(--muted);
    text-align: center;
  }

  @media (pointer: coarse) {
    button {
      min-height: 46px;
    }

    .keys {
      display: none;
    }
  }
</style>
