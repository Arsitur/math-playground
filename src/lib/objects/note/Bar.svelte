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
</script>

<span bind:this={style}>
  <IconButton
    icon={Style}
    label="Heading and font"
    expanded={open === 'style'}
    onclick={() => flip('style')}
  />
</span>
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
</style>
