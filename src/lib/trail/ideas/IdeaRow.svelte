<!--
@component One idea in the list: how it is marked, what it is called, what it says, and the way
that led to it.

- `now`: the present, which moves on while the list is open
- `flat`: not under the idea that it lies in, so that one is named
- `onmark`: when it can be marked right here
-->
<script lang="ts">
  import Heading from '@lucide/svelte/icons/heading';
  import Frame from '@lucide/svelte/icons/frame';
  import Way from '@lucide/svelte/icons/waypoints';
  import type { ThreadObject } from '../../board/types';
  import { MOODS } from '../../objects/idea/moods';
  import { cssColor } from '../../theme/theme.svelte';
  import { ago } from '../../ui/ago';
  import Menu from '../../ui/Menu.svelte';
  import { tip } from '../../ui/tip.svelte';
  import { piecesOf } from '../pieces';
  import Words from '../Words.svelte';
  import type { Found, Mood } from './index-of';

  interface Props {
    found: Found;
    now: number;
    flat?: boolean;
    chosen?: boolean;
    onopen: () => void;
    onway: () => void;
    onpoint?: (id: string | null) => void;
    onmark?: (mood: Mood) => void;
  }
  let { found, now, flat = false, chosen = false, onopen, onway, onpoint, onmark }: Props = $props();

  /** Deeper than this there would be no room left for words. */
  const DEEPEST = 4;

  const { entry, title, line } = $derived(found);
  const mood = $derived(MOODS.find(({ value }) => value === entry.mood));
  const Icon = $derived(mood?.icon ?? (entry.mood === null ? Heading : Frame));
  const said = $derived(mood?.label ?? (entry.mood === null ? 'Note' : 'Not marked'));
  const depth = $derived(flat ? 0 : Math.min(entry.depth, DEEPEST));

  let mark = $state<HTMLElement>();
  let marking = $state(false);

  const items = $derived([
    ...MOODS.map(({ value, label, icon }) => ({
      label,
      icon,
      checked: entry.mood === value,
      run: () => onmark?.(entry.mood === value ? 'none' : value)
    }))
  ]);
</script>

<li
  class={{ chosen }}
  style:--depth={depth}
  onpointerenter={(e) => e.pointerType !== 'touch' && onpoint?.(entry.id)}
  onpointerleave={() => onpoint?.(null)}
>
  {#if onmark && entry.mood !== null}
    <button
      type="button"
      class="mark"
      bind:this={mark}
      style:color={mood ? cssColor(mood.color) : undefined}
      aria-label="{said}. Mark it"
      aria-haspopup="menu"
      aria-expanded={marking}
      onclick={() => (marking = !marking)}
      onmousedown={(e) => e.preventDefault()}
      {@attach tip(said)}
    >
      <Icon size={16} strokeWidth={mood ? 2 : 1.75} />
    </button>
  {:else}
    <span class="mark" style:color={mood ? cssColor(mood.color) : undefined} role="img" aria-label={said}>
      <Icon size={16} strokeWidth={mood ? 2 : 1.75} />
    </span>
  {/if}
  <button
    type="button"
    class="open"
    data-entry
    onclick={onopen}
    onfocus={() => onpoint?.(entry.id)}
    onblur={() => onpoint?.(null)}
    onmousedown={(e) => e.preventDefault()}
  >
    <span class={['title', { nameless: title.length === 0 }]}>
      {#if title.length > 0}<Words pieces={title} />{:else}No title{/if}
    </span>
    <span class="below">
      {#if line}<span class="line"><Words pieces={line} /></span>{/if}
      <span class="when">{ago(entry.born, now)}</span>
    </span>
    {#if flat && entry.within}
      <span class="when">in <Words pieces={piecesOf(entry.within)} /></span>
    {/if}
  </button>
  <button
    type="button"
    class="way"
    aria-label="How did I get here?"
    onclick={onway}
    onmousedown={(e) => e.preventDefault()}
    {@attach tip('How did I get here?')}
  >
    <Way size={16} strokeWidth={1.75} />
  </button>
</li>

{#if marking && mark}
  <Menu {items} anchor={mark} label="Mark it as" onclose={() => (marking = false)} />
{/if}

<style>
  li {
    position: relative;
    display: flex;
    align-items: flex-start;
    margin-left: calc(var(--depth) * 18px);
    border-radius: var(--r-m);
    transition: background-color var(--fast);
    content-visibility: auto;
    contain-intrinsic-height: auto 58px;
  }

  @media (hover: hover) {
    li:hover {
      background: var(--raised);
    }
  }

  li:focus-within,
  .chosen {
    background: var(--raised);
  }

  button {
    border: 0;
    background: none;
  }

  .mark {
    display: grid;
    flex: none;
    width: 30px;
    height: 34px;
    padding: 0;
    border-radius: var(--r-s);
    color: var(--faint);
    place-items: center;
  }

  .open {
    display: grid;
    flex: 1;
    gap: 1px;
    min-width: 0;
    padding: 6px 6px 7px 2px;
    text-align: left;
  }

  .open:focus-visible {
    outline: none;
  }

  .title,
  .line {
    overflow: hidden;
    font-family: var(--font-board);
    white-space: nowrap;
    mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent);
  }

  .title {
    font-size: 16.5px;
    font-weight: 500;
    line-height: 1.4;
  }

  .nameless {
    color: var(--faint);
  }

  .below {
    display: flex;
    gap: 10px;
    align-items: baseline;
    justify-content: space-between;
  }

  .line {
    flex: 1;
    min-width: 0;
    color: var(--muted);
    font-size: 14.5px;
    line-height: 1.45;
  }

  .when {
    flex: none;
    overflow: hidden;
    color: var(--faint);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .way {
    display: grid;
    flex: none;
    width: 30px;
    height: 34px;
    padding: 0;
    border-radius: var(--r-s);
    color: var(--muted);
    place-items: center;
  }

  @media (hover: hover) {
    .way {
      opacity: 0;
    }

    li:hover .way,
    li:focus-within .way {
      opacity: 1;
    }

    .way:hover,
    button.mark:hover {
      color: var(--ink);
    }
  }

  @media (pointer: coarse) {
    .mark,
    .way {
      width: 38px;
      height: 44px;
    }
  }
</style>
