<!--
  @component What the board says about a line of math: quiet, to its right. Knows nothing about
  the board; it draws a `Reading` and passes on what is clicked.
-->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Closer from '@lucide/svelte/icons/chevrons-down-up';
  import Cross from '@lucide/svelte/icons/x';
  import Unknown from '@lucide/svelte/icons/circle-question-mark';
  import { untrack } from 'svelte';
  import type { Reading } from '../../math/world-types';
  import { answersOf, lateIn, type How, type Mood } from './answer';
  import { ruler } from './measure.svelte';
  import { markup } from './render';
  import { sentence } from './sentence';
  import { sparkline } from './values';

  interface Props {
    reading: Reading;
    /** The line is being typed: say nothing about what the next key may change. */
    typing?: boolean;
    /** In the middle of a sentence: only the result. */
    compact?: boolean;
    /** The line ends with `=` already. */
    asked?: boolean;
    /** The line as it is written, in LaTeX. What would only repeat it is left out. */
    src?: string;
    /** How wide it can be, in letters of the line. As wide as it needs when left out. */
    room?: number;
    /** What a name without a value means somewhere else on the board. */
    elsewhere?: How['elsewhere'];
    /** Adds a line above this one. Without it nothing is offered. */
    onadd?: (latex: string) => void;
  }
  let { reading, typing = false, compact = false, asked = false, src, room, elsewhere, onadd }: Props = $props();

  /**
   * How long something has to stay the same before it is said (ms). Longer than the time between
   * two keys, or what is left of a step while a number is played. That there is something to wait
   * for is said sooner: before the page has no time for it any more.
   */
  const CALM = { typing: 300, moving: 600, late: 150 };
  let calm = $state.raw<ReadonlySet<string>>(new Set(untrack(() => lateIn(reading))));
  $effect(() => {
    const late = lateIn(reading);
    if (late.every((text) => untrack(() => calm).has(text))) return;
    const wait = setTimeout(
      () => (calm = new Set(late)),
      CALM[reading.late ? 'late' : typing ? 'typing' : 'moving']
    );
    return () => clearTimeout(wait);
  });

  /** Answers are a little smaller than what they are about. */
  const SIZE = 0.82;
  const fits = (latex: string) =>
    room === undefined || (ruler.sizeOf(latex, 20).w / 20 + 1.1) * SIZE <= room;
  const bits = $derived(
    answersOf(reading, { typing, compact, asked, calm, src, elsewhere }).flatMap((bit) => {
      const { shorter = [] } = bit.k === 'math' ? bit : {};
      if (bit.k !== 'math' || !(bit.spare || shorter.length) || fits(bit.latex)) return [bit];
      const latex = shorter.find(fits) ?? shorter.at(-1);
      return latex === undefined ? [] : [{ ...bit, latex }];
    })
  );

  /** All of it is about how things were before something has changed. */
  const isOld = $derived(!!reading.late && bits.every(({ k }) => k !== 'soon'));

  const isMatrix = (latex: string) => latex.includes('\\begin');

  const SPARK = { w: 56, h: 14 };
  const MOODS = { yes: Check, no: Cross, closer: Closer, unknown: Unknown };
</script>

{#snippet mark(mood: Mood)}
  {#if mood === 'partly'}
    <span class="half"></span>
  {:else}
    {const Icon = $derived(MOODS[mood])}
    <span class="mood"><Icon size="1em" strokeWidth={2.25} /></span>
  {/if}
{/snippet}

{#snippet words(say: string)}
  <span>
    {#each sentence(say, src) as { text, isName }, i (i)}{#if isName}<i>{text}</i>{:else}{text}{/if}{/each}
  </span>
{/snippet}

{#if bits.length > 0}
  <span class={['reading', isOld && 'old']} style:font-size="{SIZE}em" aria-busy={reading.late}>
    {#each bits as bit, i (i)}
      {#if bit.k === 'number'}
        <span class="number">{#if bit.sign}{bit.sign}&nbsp;{/if}{bit.text}</span>
      {:else if bit.k === 'math'}
        <!-- what comes and goes with the numbers must not push the lines below around -->
        <span>
          {#if bit.sign}{bit.sign}&nbsp;{/if}{@html markup(bit.latex, !compact && !bit.exact)}
        </span>
      {:else if bit.k === 'text'}
        <span>{bit.text}</span>
      {:else if bit.k === 'aside'}
        <span class="aside">{@render words(bit.text)}</span>
      {:else if bit.k === 'soon'}
        <span class="aside">…</span>
      {:else if bit.k === 'guess'}
        <span class="aside">looks like {@html markup(bit.latex, isMatrix(bit.latex))}</span>
      {:else if bit.k === 'spark'}
        <svg class="spark" viewBox="-1 -1 {SPARK.w + 2} {SPARK.h + 2}" aria-hidden="true">
          <path d={sparkline(bit.data, SPARK.w, SPARK.h)} />
        </svg>
      {:else if bit.k === 'verdict'}
        <span class={['verdict', bit.is]} title={compact ? bit.say : undefined}>
          {@render mark(bit.is)}{#if !compact}{@render words(bit.say)}{/if}
        </span>
      {:else if bit.k === 'problem'}
        <span class="problem" title={compact ? bit.say : undefined}>
          <span class="dot"></span>{#if !compact}{@render words(bit.say)}{/if}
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
    line-height: inherit;
    white-space: nowrap;
    user-select: text;
    -webkit-user-select: text;
    cursor: text;
  }

  .old {
    opacity: 0.45;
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

  /* whole sentences go on in the next line where somebody has set the width */
  .verdict > :last-child,
  .problem > :last-child,
  .aside {
    white-space: normal;
  }

  /* beside the first line of what is said */
  .mood {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    height: 1lh;
  }

  .yes .mood {
    color: var(--c-green);
  }
  .no .mood {
    color: var(--c-red);
  }
  .closer .mood {
    color: var(--c-blue);
  }

  /* sometimes true, sometimes not */
  .half {
    width: 0.62em;
    height: 0.62em;
    align-self: flex-start;
    margin-top: calc((1lh - 0.62em) / 2);
    border: 0.09em solid var(--c-yellow);
    border-radius: 50%;
    background: linear-gradient(90deg, var(--c-yellow) 50%, transparent 50%);
  }

  .dot {
    width: 0.38em;
    height: 0.38em;
    align-self: flex-start;
    margin-top: calc((1lh - 0.38em) / 2);
    border-radius: 50%;
    background: var(--c-red);
  }

  .missing {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3em 0.5em;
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
    white-space: nowrap;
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
