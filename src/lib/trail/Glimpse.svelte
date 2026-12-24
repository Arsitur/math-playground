<!--
@component What a thing on the board is, in a list: the first words of it, typeset, and for
whatever is drawn a tiny picture of it.

- `lines`: the lines of math in it that are of interest
-->
<script lang="ts">
  import { board } from '../board/current.svelte';
  import type { ObjectType } from '../board/types';
  import { MOODS } from '../objects/idea/moods';
  import { findKind } from '../objects/registry';
  import { cssColor } from '../theme/theme.svelte';
  import { excerpt, oneLine } from '../ui/excerpt';
  import { saidBy } from './glimpse';
  import Words from './Words.svelte';

  interface Props {
    id: string;
    lines?: ReadonlySet<string>;
  }
  let { id, lines }: Props = $props();

  /** Said in words alone. Everything else with a view of its own is shown. */
  const WRITTEN: ReadonlySet<ObjectType> = new Set<ObjectType>(['note', 'idea', 'thread']);
  /** The picture is no larger than this, in CSS pixels. */
  const W = 104;
  const H = 72;

  const object = $derived(board.get(id));
  const kind = $derived(object && findKind(object.type));
  const mood = $derived(object?.type === 'idea' ? MOODS.find((m) => m.value === object.mood) : undefined);
  const View = $derived(object && !WRITTEN.has(object.type) ? kind?.view : undefined);
  const k = $derived(object ? Math.min(W / object.w, H / object.h, 0.5) : 1);
  const said = $derived(object ? saidBy(object, lines, View ? 1 : 2) : []);
</script>

{#if object}
  <span class="glimpse">
    {#if View}
      <span class="picture" style:width="{object.w * k}px" style:height="{object.h * k}px" inert>
        <span class="whole" style:width="{object.w}px" style:height="{object.h}px" style:scale={k}>
          <svelte:boundary>
            <View {object} />
            {#snippet failed()}{/snippet}
          </svelte:boundary>
        </span>
      </span>
    {/if}
    <span class="said">
      {#if object.type === 'idea'}
        <span class="line title">
          {#if mood}
            {const Icon = $derived(mood.icon)}
            <span class="mood" style:color={cssColor(mood.color)}><Icon size={15} strokeWidth={2} /></span>
          {/if}
          {object.title || 'An idea without a title'}
        </span>
      {:else}
        {#each said as text, i (i)}
          <span class="line"><Words pieces={excerpt(oneLine(text), [])} /></span>
        {:else}
          <span class="line kind">{kind?.label ?? 'Something'}</span>
        {/each}
      {/if}
    </span>
  </span>
{/if}

<style>
  .glimpse {
    display: flex;
    gap: 10px;
    align-items: center;
    min-width: 0;
  }

  .picture {
    position: relative;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--paper);
    box-sizing: content-box;
  }

  .whole {
    position: absolute;
    top: 0;
    left: 0;
    display: block;
    transform-origin: 0 0;
    contain: strict;
    pointer-events: none;
  }

  /* there for whoever is in the real one */
  .whole :global([data-grab]),
  .whole :global(.readout) {
    display: none;
  }

  .said {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 2px;
    font: 500 16px/1.4 var(--font-board);
  }

  /* a formula cannot be broken, so it fades out where there is no more room */
  .line {
    overflow: hidden;
    white-space: nowrap;
    mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent);
  }

  .title {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .mood {
    display: flex;
  }

  .kind {
    color: var(--muted);
  }
</style>
