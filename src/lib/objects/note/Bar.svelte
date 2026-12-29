<!-- @component How the words in a note look: those that are selected, or all of them. -->
<script lang="ts">
  import Bold from '@lucide/svelte/icons/bold';
  import Highlighter from '@lucide/svelte/icons/highlighter';
  import Italic from '@lucide/svelte/icons/italic';
  import List from '@lucide/svelte/icons/list';
  import Numbered from '@lucide/svelte/icons/list-ordered';
  import Style from '@lucide/svelte/icons/a-large-small';
  import Underline from '@lucide/svelte/icons/underline';
  import { board } from '../../board/current.svelte';
  import type { Color, NoteObject } from '../../board/types';
  import { clampNoteSize, NOTE_SIZE_MAX, NOTE_SIZE_MIN } from '../../ui/actions';
  import ColorDots from '../../ui/ColorDots.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import { written } from '../../ui/keys';
  import Popover from '../../ui/Popover.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import { apply, formatNow } from './apply';
  import { heading, highlight, list, toggle } from './commands';

  let { object }: { object: NoteObject } = $props();

  const format = $derived(formatNow(object));
  let style = $state<HTMLElement>();
  let marker = $state<HTMLElement>();
  let open = $state<'style' | 'marker' | null>(null);

  const MARKERS: readonly Color[] = ['yellow', 'green', 'blue', 'pink', 'orange', 'purple'];
  const HEADINGS = [
    { value: 0, label: 'Text' },
    { value: 1, label: 'Title' },
    { value: 2, label: 'Heading' }
  ] as const;
  const FONTS = [
    { value: 'serif', label: 'Serif' },
    { value: 'sans', label: 'Sans' },
    { value: 'hand', label: 'Hand' }
  ] as const;

  const flip = (which: 'style' | 'marker') => (open = open === which ? null : which);

  /** Dots, then numbers, then none again. */
  function nextList() {
    const next = { none: 'bullet_list', bullet_list: 'ordered_list', ordered_list: null } as const;
    apply(object, 'List', list(next[format.list ?? 'none']));
  }
  function mark(color: Color) {
    apply(object, 'Highlight', highlight(format.highlight === color ? null : color));
    open = null;
  }

  const sizeStep = (s: number) => (s < 24 ? 2 : s < 64 ? 4 : 8);
  function setNoteSize(next: number) {
    const size = clampNoteSize(next);
    if (size === object.size) return;
    board.update<NoteObject>(object.id, { size }, 'Change size');
  }
  function commitSizeInput(el: HTMLInputElement) {
    const parsed = Number(el.value.trim());
    if (Number.isFinite(parsed) && parsed > 0) setNoteSize(parsed);
    el.value = String(Math.round(object.size));
  }
</script>

<span bind:this={style}>
  <IconButton
    icon={Style}
    label="Heading and font"
    expanded={open === 'style'}
    onclick={() => flip('style')}
  />
</span>
<div class="sizer" role="group" aria-label="Text size">
  <button
    type="button"
    class="step"
    aria-label="Smaller text"
    disabled={object.size <= NOTE_SIZE_MIN}
    onmousedown={(e) => e.preventDefault()}
    onclick={() => setNoteSize(object.size - sizeStep(object.size))}
  >−</button>
  <input
    class="size-input"
    type="text"
    inputmode="numeric"
    aria-label="Text size ({NOTE_SIZE_MIN}–{NOTE_SIZE_MAX})"
    value={Math.round(object.size)}
    onchange={(e) => commitSizeInput(e.currentTarget)}
    onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        commitSizeInput(e.currentTarget);
        e.currentTarget.blur();
      } else if (e.key === 'Escape') {
        e.currentTarget.value = String(Math.round(object.size));
        e.currentTarget.blur();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setNoteSize(object.size + (e.shiftKey ? 8 : sizeStep(object.size)));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setNoteSize(object.size - (e.shiftKey ? 8 : sizeStep(object.size)));
      }
    }}
  />
  <button
    type="button"
    class="step"
    aria-label="Larger text"
    disabled={object.size >= NOTE_SIZE_MAX}
    onmousedown={(e) => e.preventDefault()}
    onclick={() => setNoteSize(object.size + sizeStep(object.size))}
  >+</button>
</div>
<IconButton
  icon={Bold}
  label="Bold"
  keys={written('mod+b')}
  pressed={format.strong}
  onclick={() => apply(object, 'Bold', toggle('strong'))}
/>
<IconButton
  icon={Italic}
  label="Italic"
  keys={written('mod+i')}
  pressed={format.em}
  onclick={() => apply(object, 'Italic', toggle('em'))}
/>
<IconButton
  icon={Underline}
  label="Underline"
  keys={written('mod+u')}
  pressed={format.underline}
  onclick={() => apply(object, 'Underline', toggle('underline'))}
/>
<span bind:this={marker}>
  <IconButton
    icon={Highlighter}
    label="Highlight"
    pressed={format.highlight !== null}
    tint={format.highlight ?? undefined}
    onclick={() => flip('marker')}
  />
</span>
<IconButton
  icon={format.list === 'ordered_list' ? Numbered : List}
  label="List"
  pressed={format.list !== null}
  onclick={nextList}
/>

{#if open === 'style' && style}
  <Popover anchor={style} side="top" label="Heading and font" onclose={() => (open = null)}>
    <div class="choices">
      <Segmented
        label="Heading"
        options={HEADINGS}
        value={format.heading}
        onchange={(level) => apply(object, 'Heading', heading(level === format.heading ? 0 : level))}
      />
      <Segmented
        label="Font"
        options={FONTS}
        value={object.font}
        onchange={(font) => board.update<NoteObject>(object.id, { font }, 'Change font')}
      />
    </div>
  </Popover>
{:else if open === 'marker' && marker}
  <Popover anchor={marker} side="top" label="Highlight" onclose={() => (open = null)}>
    <div class="choices">
      <ColorDots label="Highlight" colors={MARKERS} value={format.highlight} onpick={mark} />
    </div>
  </Popover>
{/if}

<style>
  span {
    display: inline-flex;
  }

  .choices {
    display: grid;
    gap: 8px;
    padding: 8px;
  }

  .sizer {
    display: inline-flex;
    align-items: center;
    height: 28px;
    margin: 0 2px;
    border-radius: var(--r-s);
  }

  .step {
    display: grid;
    width: 24px;
    height: 28px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: var(--muted);
    font-size: 15px;
    line-height: 1;
  }

  @media (hover: hover) {
    .step:hover {
      background: var(--raised);
      color: var(--ink);
    }
  }

  .size-input {
    width: 34px;
    height: 24px;
    padding: 0 2px;
    border: 1px solid transparent;
    border-radius: var(--r-s);
    background: none;
    color: var(--ink);
    font: 500 12px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .size-input:hover,
  .size-input:focus {
    border-color: var(--line-strong);
    outline: none;
    background: var(--raised);
  }

  @media (pointer: coarse) {
    .sizer {
      height: 44px;
    }
    .step {
      min-width: 44px;
      height: 44px;
    }
    .size-input {
      width: 42px;
      height: 36px;
      font-size: 16px;
    }
  }
</style>
