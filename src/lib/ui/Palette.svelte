<!--
@component Finds everything: what can be done, what can be put on the board, every word that is
written on it, and the examples. Typing narrows it down, arrows move, Enter chooses.
-->
<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import Shapes from '@lucide/svelte/icons/shapes';
  import { onMount, type Component } from 'svelte';
  import { board } from '../board/current.svelte';
  import { findKind } from '../objects/registry';
  import { showAll, showExample } from './actions';
  import { allCommands, keysOf, possible, type Command } from './commands';
  import Dialog from './Dialog.svelte';
  import { excerpt, oneLine, type Piece } from './excerpt';
  import { fuzzy, plain } from './fuzzy';
  import { shown } from './keys';
  import { markup } from './math/render';

  let { onclose }: { onclose: () => void } = $props();

  interface Row {
    key: string;
    /** What it says, with the letters that were searched for marked. */
    text: Piece[];
    hint?: string;
    keys?: string;
    icon?: Component<{ size?: number | string; strokeWidth?: number | string }>;
    score: number;
    section: 'Actions' | 'On this board' | 'Examples';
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
    const text = oneLine(kind?.words?.(object) ?? '');
    return text ? [{ id, text, icon: kind!.icon }] : [];
  });

  /** The examples, as things that can be opened. They come a moment later. */
  let examples = $state.raw<Command[]>([]);
  onMount(async () => {
    const { SHELVES } = await import('../examples').catch(() => ({ SHELVES: [] }));
    examples = SHELVES.flatMap((shelf) => shelf.examples).map(({ id, title, topic }) => ({
      id: `example ${id}`,
      label: title,
      hint: topic,
      icon: Shapes,
      run: () => void showExample(id)
    }));
  });

  const rows = $derived.by((): Row[] => {
    const found = among(commands, 'Actions');
    if (!query.trim()) return found;
    const texts: Row[] = [];
    for (const { id, text, icon } of words) {
      const match = fuzzy(query, text);
      if (!match) continue;
      texts.push({
        key: `object ${id}`,
        text: excerpt(text, match.at),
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
    return [...found, ...texts.slice(0, MOST_WORDS), ...among(examples, 'Examples')];
  });

  const among = (commands: readonly Command[], section: Row['section']): Row[] =>
    commands.flatMap((command) => best(command, section) ?? []).sort((a, b) => b.score - a.score);

  function best(command: Command, section: Row['section']): Row | null {
    const { label, hint, id, icon, run } = command;
    const match = fuzzy(query, label);
    // found by its other words it is less likely what was meant
    const other = match ? null : fuzzy(query, `${label} ${hint ?? ''}`);
    if (!match && !other) return null;
    return {
      key: id,
      text: excerpt(label, match?.at ?? []),
      hint,
      keys: keysOf(id),
      icon,
      score: match?.score ?? other!.score - 10,
      section,
      run
    };
  }

  $effect(() => {
    void plain(query);
    chosen = 0;
  });

  $effect(() => {
    list?.querySelector(`[data-row="${chosen}"]`)?.scrollIntoView({ block: 'nearest' });
  });

  /** A formula as HTML, or null when it cannot be drawn: anything may stand on the board. */
  function drawn(latex: string): string | null {
    try {
      return markup(latex, false);
    } catch {
      return null;
    }
  }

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
            {#each row.text as { text, math, hit }, k (k)}
              {const html = $derived(math ? drawn(text) : null)}
              {#if html}<span class={{ hit }}>{@html html}</span>
              {:else if hit}<span class="hit">{text}</span>{:else}{text}{/if}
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

  .hit {
    color: var(--accent);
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
