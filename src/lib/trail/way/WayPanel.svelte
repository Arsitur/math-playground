<!-- @component How did I get here? The stations of the way, what ties them, and what came of it. -->
<script lang="ts">
  import Back from '@lucide/svelte/icons/chevron-left';
  import Next from '@lucide/svelte/icons/chevron-right';
  import Whole from '@lucide/svelte/icons/scan';
  import { board } from '../../board/current.svelte';
  import { ago } from '../../ui/ago';
  import IconButton from '../../ui/IconButton.svelte';
  import Panel from '../../ui/Panel.svelte';
  import { openedBeside } from '../../ui/stack';
  import Glimpse from '../Glimpse.svelte';
  import { piecesOf } from '../pieces';
  import WordsOf from '../Words.svelte';
  import { sayNext, sayWhy } from './say';
  import { walk, words } from './walk.svelte';
  import type { Step } from './way';

  const { steps, next, at } = $derived(walk);
  let list = $state<HTMLElement>();

  $effect(() => openedBeside(() => walk.stop()));

  // what it was about may be deleted, or another board opened, or somebody wants to draw
  $effect(() => {
    if (steps.length === 0 || board.tool !== 'select') walk.leave();
  });

  $effect(() => {
    if (at === null) return;
    list?.querySelector(`[data-station="${at}"]`)?.scrollIntoView({ block: 'nearest' });
  });

  /** The lines of a station that others on the way came from. */
  const linesOf = (step: Step): ReadonlySet<string> => {
    const lines = new Set<string>();
    for (const { why } of steps) {
      for (const w of why) {
        if (w.from === step.id && 'lines' in w) for (const line of w.lines) lines.add(line);
      }
    }
    return lines;
  };
  const since = (id: string): string => ago(board.get(id)?.born ?? Date.now());
</script>

<Panel label="How did I get here?" left keys="esc" onclose={() => walk.stop()}>
  <ol bind:this={list}>
    {#each steps as step, i (step.id)}
      {const why = $derived(sayWhy(step, steps, words))}
      <li
        class={{ guess: step.guess, now: at === i, ahead: at !== null && i > at, last: i === steps.length - 1 }}
      >
        <button
          type="button"
          data-station={i}
          aria-current={at === i ? 'step' : undefined}
          onclick={() => walk.go(i)}
          onmousedown={(e) => e.preventDefault()}
        >
          <span class="disc">{i + 1}</span>
          <span class="about">
            <Glimpse id={step.id} lines={linesOf(step)} />
            <span class="why">
              {#if why}<WordsOf pieces={piecesOf(why)} />{', '}{/if}{since(step.id)}
            </span>
          </span>
        </button>
      </li>
    {/each}
  </ol>
  {#if steps.length === 1}
    <p>
      Nothing on this board led here. To remember what did, tie two things together: pick the arrow
      and draw from one to the other.
    </p>
  {/if}
  {#if next.length > 0}
    <h3>And then?</h3>
    <ul>
      {#each next as step (step.id)}
        <li>
          <button
            type="button"
            onclick={() => walk.start(step.id)}
            onmousedown={(e) => e.preventDefault()}
          >
            <span class="about">
              <Glimpse id={step.id} />
              <span class="why">
                <WordsOf pieces={piecesOf(sayNext(step, words))} />, {since(step.id)}
              </span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#snippet foot()}
    <div class="foot">
      <IconButton
        icon={Back}
        label="Back"
        keys="left"
        small
        disabled={steps.length < 2}
        onclick={() => walk.step(-1)}
      />
      <span aria-live="polite">{at === null ? 'The whole way' : `${at + 1} of ${steps.length}`}</span>
      <IconButton
        icon={Next}
        label="Next"
        keys="right"
        small
        disabled={steps.length < 2}
        onclick={() => walk.step(1)}
      />
      <span class="gap"></span>
      <IconButton
        icon={Whole}
        label="Show the whole way"
        small
        disabled={at === null}
        onclick={() => walk.go(null)}
      />
    </div>
  {/snippet}
</Panel>

<style>
  ol,
  ul {
    margin: 0 -10px;
    padding: 0;
    list-style: none;
  }

  li {
    position: relative;
  }

  button {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    width: 100%;
    padding: 9px 10px;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    text-align: left;
    transition: background-color var(--fast);
  }

  @media (hover: hover) {
    button:hover {
      background: var(--raised);
    }
  }

  .now button {
    background: var(--raised);
  }

  .disc {
    z-index: 1;
    display: grid;
    flex: none;
    width: 21px;
    height: 21px;
    margin-top: 1px;
    border: 1.5px solid var(--accent);
    border-radius: 50%;
    background: var(--accent);
    color: var(--paper);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    place-items: center;
    transition:
      background-color var(--calm),
      border-color var(--calm),
      color var(--calm);
  }

  .guess .disc {
    background: var(--surface);
    color: var(--accent);
  }

  .ahead .disc {
    border-color: var(--faint);
    background: var(--surface);
    color: var(--muted);
  }

  /* the way, from disc to disc */
  ol li:not(.last)::after {
    position: absolute;
    top: 20px;
    bottom: -12px;
    left: 19.75px;
    width: 1.5px;
    background: var(--accent);
    content: '';
    opacity: 0.55;
    pointer-events: none;
  }

  ol li.now:not(.last)::after,
  ol li.ahead:not(.last)::after {
    background: var(--faint);
  }

  .about {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 3px;
  }

  .why {
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.4;
  }

  .why :global(.formula) {
    font-size: 1.12em;
  }

  .guess .why {
    color: var(--faint);
  }

  h3 {
    margin: 14px 0 4px;
    color: var(--muted);
    font-size: 12.5px;
    font-weight: 500;
  }

  p {
    margin: 8px 0 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }

  .foot {
    display: flex;
    gap: 4px;
    align-items: center;
    padding: 5px 8px;
    color: var(--muted);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }

  .foot > span[aria-live] {
    min-width: 88px;
    text-align: center;
  }

  .gap {
    flex: 1;
  }
</style>
