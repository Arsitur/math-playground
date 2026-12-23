<!--
  @component What the board says about a line of math: quiet, to its right. Knows nothing about
  the board; it draws a `Reading` and passes on what is clicked.
-->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Closer from '@lucide/svelte/icons/chevrons-down-up';
  import Cross from '@lucide/svelte/icons/x';
  import Partly from '@lucide/svelte/icons/equal-approximately';
  import Unknown from '@lucide/svelte/icons/circle-question-mark';
  import type { Component } from 'svelte';
  import type { Reading } from '../../math/world-types';
  import { answersOf } from './answer';
  import { markup } from './render';
  import { sparkline } from './values';

  interface Props {
    reading: Reading;
    /** The line is being typed: say nothing about what the next key may change. */
    typing?: boolean;
    /** In the middle of a sentence: only the result. */
    compact?: boolean;
    /** The line ends with `=` already. */
    asked?: boolean;
    /** Adds a line above this one. Without it nothing is offered. */
    onadd?: (latex: string) => void;
  }
  let { reading, typing = false, compact = false, asked = false, onadd }: Props = $props();

  const bits = $derived(answersOf(reading, { typing, compact, asked }));

  const SPARK = { w: 56, h: 14 };
  const MOODS = { yes: Check, no: Cross, partly: Partly, closer: Closer, unknown: Unknown };
</script>

{#snippet mood(Icon: Component<{ size?: number | string; strokeWidth?: number | string }>)}
  <span class="mood"><Icon size="1em" strokeWidth={2.25} /></span>
{/snippet}

{#if bits.length > 0}
  <span class="reading">
    {#each bits as bit, i (i)}
      {#if bit.k === 'number'}
        <span class="number">{#if bit.sign}{bit.sign}&nbsp;{/if}{bit.text}</span>
      {:else if bit.k === 'math'}
        <span class="math">{#if bit.sign}{bit.sign}&nbsp;{/if}{@html markup(bit.latex, !compact)}</span>
      {:else if bit.k === 'text'}
        <span>{bit.text}</span>
      {:else if bit.k === 'aside'}
        <span class="aside">{bit.text}</span>
      {:else if bit.k === 'spark'}
        <svg class="spark" viewBox="-1 -1 {SPARK.w + 2} {SPARK.h + 2}" aria-hidden="true">
          <path d={sparkline(bit.data, SPARK.w, SPARK.h)} />
        </svg>
      {:else if bit.k === 'verdict'}
        <span class={['verdict', bit.is]} title={compact ? bit.say : undefined}>
          {@render mood(MOODS[bit.is])}{#if !compact}{bit.say}{/if}
        </span>
      {:else if bit.k === 'problem'}
        <span class="problem" title={compact ? bit.say : undefined}>
          <span class="dot"></span>{#if !compact}{bit.say}{/if}
        </span>
      {:else}
        <span class="missing">
          <span>
            {#each bit.names as name, n (name)}{n === 0 ? '' : n === bit.names.length - 1 ? ' and ' : ', '}{@html markup(name, false)}{/each}
            {bit.say}
          </span>
          {#if onadd}
            {#each bit.offers as offer (offer)}
              <button type="button" class="offer" onclick={() => onadd(offer)}>
                {@html markup(offer, false)}
              </button>
            {/each}
          {/if}
        </span>
      {/if}
    {/each}
  </span>
{/if}

<style>
  .reading {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 0.7em;
    color: var(--muted);
    font-family: var(--font-board);
    font-size: 0.82em;
    line-height: inherit;
    white-space: nowrap;
    user-select: text;
    -webkit-user-select: text;
    cursor: text;
  }

  .number {
    font-variant-numeric: lining-nums;
  }

  .aside {
    color: var(--faint);
  }

  .reading :global(.ML__latex) {
    user-select: text;
    -webkit-user-select: text;
  }

  .spark {
    width: 4em;
    height: 1.15em;
    align-self: center;
    overflow: visible;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    stroke-linejoin: round;
    stroke-linecap: round;
  }

  .verdict,
  .problem {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35em;
  }

  .mood {
    display: inline-flex;
    align-self: center;
  }

  .yes .mood {
    color: var(--c-green);
  }
  .no .mood {
    color: var(--c-red);
  }
  .partly .mood {
    color: var(--c-yellow);
  }
  .closer .mood {
    color: var(--c-blue);
  }

  .dot {
    width: 0.38em;
    height: 0.38em;
    border-radius: 50%;
    background: var(--c-red);
    align-self: center;
  }

  .missing {
    display: inline-flex;
    align-items: baseline;
    gap: 0.5em;
  }

  .offer {
    position: relative;
    padding: 0 0.5em;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-s);
    background: transparent;
    color: var(--ink);
    font: inherit;
    line-height: 1.5;
    transition: background var(--fast);
  }

  /* small to look at, large enough to hit */
  .offer::after {
    content: '';
    position: absolute;
    inset: -4px -2px;
  }

  .offer:hover {
    background: var(--raised);
  }

  @media (pointer: coarse) {
    .offer::after {
      inset: -10px -3px;
    }
  }
</style>
