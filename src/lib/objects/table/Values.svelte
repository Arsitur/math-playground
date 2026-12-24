<!--
@component The rows of a table, with the first column to write in. A cell is chosen first: then the
arrows go from one to the next, and a number on the board that it is about becomes this one. A
second click, or simply typing, writes in it.
-->
<script lang="ts">
  import Add from '@lucide/svelte/icons/plus';
  import Remove from '@lucide/svelte/icons/x';
  import { flushSync, tick, type Snippet } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import type { TableObject } from '../../board/types';
  import { widthOf } from '../../ui/math/numbers';
  import type { Cell } from './cells';
  import { next, withoutValue, withValues } from './changes';
  import { roomFor, type Room, type Scene } from './scene.svelte';
  import { readCell, readMany, readText, sourceOf, textOf, type Read } from './values';

  interface Props {
    object: TableObject;
    scene: Scene;
    /** Draws a number so that its point stands under the others. */
    number: Snippet<[cell: Cell, room: Room]>;
    /** Somebody is here: what can be added is shown. */
    busy: boolean;
    /** The other cells of a row, and those of the row that says where everything goes. */
    results: Snippet<[i: number]>;
    ends: Snippet;
  }
  let { object, scene, number, busy, results, ends }: Props = $props();

  const values = $derived(object.values);
  const room = $derived(roomFor(scene.inputs));
  const coming = $derived(next(object));
  const comingText = $derived(coming && readText(coming));

  let body: HTMLElement;
  const fieldAt = (i: number) => body.querySelectorAll('input')[i] as HTMLInputElement | undefined;
  /** The cell that has the keyboard. The one after the last value is the next one. */
  let chosen = $state<number | null>(null);
  let writing = $state(false);
  let draft = $state('');
  /** What is written is no number. */
  let wrong = $state(false);

  const change = (patch: Partial<TableObject>, label: string) =>
    board.update<TableObject>(object.id, patch, label);

  /** Goes to a value, or to the empty cell after the last one. */
  export async function choose(i: number): Promise<void> {
    await tick();
    const at = Math.max(0, Math.min(i, values.length));
    const field = fieldAt(at);
    field?.focus({ preventScroll: true });
    // the empty cell has become the next one while it had the keyboard
    if (chosen !== at && document.activeElement === field) came(at);
  }

  function came(i: number) {
    chosen = i;
    const { given, present } = scene;
    // the whole board looks at this one now
    if (!given.tune || i >= values.length || i === present) return;
    const gesture = board.gesture(`Change ${object.name}`, { joins: `table ${object.id}` });
    live.tune(given.tune, values[i], gesture);
    gesture.commit();
  }

  // ——— writing ———

  function write(i: number, text?: string) {
    draft = text ?? (i < values.length ? sourceOf(values[i], object.typed) : '');
    wrong = false;
    flushSync(() => (writing = true));
    const field = fieldAt(i);
    if (text === undefined) field?.select();
    else field?.setSelectionRange(text.length, text.length);
  }

  /** Takes what is written into the table. How many cells that filled, and 0 for no number. */
  function take(i: number): number {
    if (!writing) return 1;
    if (!draft.trim()) {
      stop();
      if (i < values.length) remove(i);
      return 1;
    }
    const read = readCell(draft);
    if (!read.length) {
      wrong = true;
      return 0;
    }
    stop();
    const [{ value, typed }, more] = read;
    const same = !more && value === values[i] && typed === object.typed?.[String(value)];
    if (!same) put(i, read);
    return read.length;
  }

  function stop() {
    writing = wrong = false;
    draft = '';
  }

  const put = (i: number, read: readonly Read[]) =>
    change(withValues(object, i, read), i < values.length ? 'Change a value' : 'Add a value');
  const remove = (i: number) => change(withoutValue(object, i), 'Remove a row');

  function goOn() {
    if (coming) put(values.length, [coming]);
  }

  function key(e: KeyboardEvent, i: number) {
    if (e.isComposing) return;
    const isLast = i === values.length;
    const { key } = e;
    const step = key === 'Enter' || key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
    if (step) {
      e.preventDefault();
      if (!writing && isLast && key === 'Enter') {
        goOn();
        return void choose(values.length);
      }
      const filled = take(i);
      if (filled) void choose(step > 0 ? i + filled : i - 1);
    } else if (writing) {
      if (key === 'Escape') {
        e.preventDefault();
        stop();
      } else if (key === 'Backspace' && !draft && !isLast) {
        e.preventDefault();
        stop();
        remove(i);
        void choose(i - 1);
      }
    } else if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      if (isLast) return void choose(i - 1);
      remove(i);
      void choose(i);
    } else if (key === 'F2') {
      e.preventDefault();
      write(i);
    } else if (/^Arrow/.test(key)) e.preventDefault();
    else if (key.length === 1 && key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      write(i, key);
    }
  }

  function left(i: number) {
    if (!take(i)) stop();
    if (chosen === i) chosen = null;
  }

  // ——— pressing ———

  /** What was pressed last: whether it had the keyboard before, and by what. */
  let pressed = { again: false, by: 'mouse' };

  function click(e: MouseEvent, i: number) {
    if (!pressed.again || writing) return;
    if (pressed.by !== 'touch') return write(i);
    // the keys on the screen only come for a field that gets the focus
    const field = e.currentTarget as HTMLInputElement;
    field.blur();
    chosen = i;
    write(i);
    field.focus();
    field.select();
  }

  function paste(e: ClipboardEvent, i: number) {
    const read = readMany(e.clipboardData?.getData('text/plain') ?? '');
    if (writing && read.length < 2) return;
    e.preventDefault();
    e.stopPropagation();
    if (!read.length) return;
    stop();
    put(i, read);
    void choose(i + read.length);
  }

  function copy(e: ClipboardEvent, i: number) {
    if (writing || i >= values.length) return;
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData?.setData('text/plain', sourceOf(values[i], object.typed));
  }
</script>

{#snippet field(i: number, text: string)}
  <input
    class={{ writing: writing && chosen === i }}
    style:min-width={writing && chosen === i ? `${widthOf(draft) + 1.3}em` : undefined}
    value={writing && chosen === i ? draft : text}
    readonly={!(writing && chosen === i)}
    placeholder={i === values.length ? (comingText ?? '') : ''}
    aria-label={i < values.length ? `${object.name}, row ${i + 1}` : `Next value of ${object.name}`}
    aria-invalid={wrong && chosen === i}
    inputmode="text"
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    data-escape={writing && chosen === i ? '' : undefined}
    onpointerdown={(e) => (pressed = { again: chosen === i, by: e.pointerType })}
    onclick={(e) => click(e, i)}
    onfocus={() => came(i)}
    onblur={() => left(i)}
    oninput={(e) => {
      draft = e.currentTarget.value;
      wrong = false;
    }}
    onkeydown={(e) => key(e, i)}
    onpaste={(e) => paste(e, i)}
    oncopy={(e) => copy(e, i)}
  />
{/snippet}

<tbody bind:this={body}>
  {#each values as value, i (i)}
    <tr class={{ present: i === scene.present }}>
      <th scope="row" class={{ chosen: chosen === i && !writing }}>
        {@render number(scene.inputs[i], room)}
        {@render field(i, textOf(value, object.typed))}
        <button type="button" class="remove before" tabindex="-1" onclick={() => remove(i)}>
          <Remove size="14" strokeWidth={1.75} /><span class="hidden">Remove this row</span>
        </button>
      </th>
      {@render results(i)}
    </tr>
  {/each}
  <tr class={{ still: !busy && !scene.hasEnds }}>
    <th scope="row" class={{ chosen: chosen === values.length && !writing }}>
      {#if busy}<span class="coming">{comingText}</span>
      {:else if scene.hasEnds}<span class="coming">⋮</span>{/if}
      {@render field(values.length, '')}
      {#if coming && busy}
        <button
          type="button"
          class="go"
          tabindex="-1"
          onmousedown={(e) => e.preventDefault()}
          onclick={goOn}
        >
          <Add size="16" strokeWidth={1.75} /><span class="hidden">Go on with {comingText}</span>
        </button>
      {/if}
    </th>
  </tr>
  {#if scene.hasEnds}
    <tr class="ends">
      <th scope="row">→&thinsp;{scene.goal}</th>
      {@render ends()}
    </tr>
  {/if}
</tbody>

<style>
  th {
    font-weight: 400;
  }

  input {
    position: absolute;
    inset: 1px;
    width: calc(100% - 2px);
    padding: 0 4px;
    border: 0;
    border-radius: var(--r-s);
    background: var(--raised);
    color: inherit;
    font: inherit;
    text-align: center;
    opacity: 0;
    cursor: cell;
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

  /* chosen, and what is typed replaces it */
  .chosen {
    border-radius: var(--r-s);
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }

  /* one band behind the whole row: cells of their own would show where they meet */
  .present > th::before {
    position: absolute;
    z-index: -1;
    inset: 0 auto 0 0;
    width: var(--whole);
    border-radius: var(--r-s);
    background: color-mix(in srgb, var(--accent) 13%, transparent);
    content: '';
  }

  .coming {
    color: var(--faint);
  }

  .still > th {
    border-right-color: transparent !important;
  }

  .ends > :global(*) {
    height: auto;
    padding-block: 5px;
  }

  .before {
    top: 3px;
    right: 100%;
  }

  @media (hover: hover) {
    tr:hover > th > .before {
      opacity: 1;
    }
  }

  .chosen > .before {
    opacity: 1;
  }

  .go {
    position: absolute;
    top: 3px;
    left: calc(100% + 6px);
    display: grid;
    width: 24px;
    height: 24px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: var(--muted);
  }

  .go:hover {
    background: var(--raised);
    color: var(--ink);
  }

  @media (pointer: coarse) {
    .go::after,
    .before::after {
      position: absolute;
      inset: -8px;
      content: '';
    }
  }
</style>
