<!--
@component The layers of a network as a drawing: every layer in between can get one more neuron or
one fewer, and its last one takes the layer away.

- `layers`: neurons per layer, inputs and outputs included
- `onchange(layers)`
-->
<script lang="ts">
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import IconButton from '../../ui/IconButton.svelte';
  import { tip } from '../../ui/tip.svelte';
  import { MOST } from './change';

  let { layers, onchange }: { layers: readonly number[]; onchange: (layers: number[]) => void } =
    $props();

  const hidden = $derived(layers.slice(1, -1));
  const inputs = $derived(layers[0]);
  const outputs = $derived(layers[layers.length - 1]);

  /** Room for the neurons of a layer, in CSS pixels. */
  const ROOM = 60;
  const gapOf = (neurons: number) => Math.min(10, ROOM / neurons);

  const set = (next: number[]) => onchange([inputs, ...next, outputs]);
  const more = (k: number) => set(hidden.map((n, i) => (i === k ? n + 1 : n)));
  const fewer = (k: number) =>
    set(hidden[k] === 1 ? hidden.toSpliced(k, 1) : hidden.map((n, i) => (i === k ? n - 1 : n)));
</script>

{#snippet neurons(count: number)}
  {const gap = $derived(gapOf(count))}
  <svg width="16" height={ROOM} aria-hidden="true">
    {#each { length: Math.min(count, ROOM) }, k}
      <circle cx="8" cy={ROOM / 2 + (k - (count - 1) / 2) * gap} r={Math.max(0.8, gap * 0.36)} />
    {/each}
  </svg>
{/snippet}

<div class="layers">
  <span class="end" {@attach tip(inputs === 1 ? 'One input: x' : 'The inputs: x and y')}>
    {@render neurons(inputs)}
    <span>{inputs}</span>
  </span>
  {#each hidden as count, k (k)}
    <div class="layer" role="group" aria-label="Layer {k + 1}: {count} neurons">
      <IconButton
        icon={Plus}
        label="One more neuron"
        small
        disabled={count >= MOST.neurons}
        onclick={() => more(k)}
      />
      {@render neurons(count)}
      <span>{count}</span>
      <IconButton
        icon={Minus}
        label={count === 1 ? 'Take this layer away' : 'One neuron fewer'}
        small
        onclick={() => fewer(k)}
      />
    </div>
  {/each}
  {#if hidden.length < MOST.hidden}
    <div class="new">
      <IconButton
        icon={Plus}
        label="One more layer"
        small
        onclick={() => set([...hidden, hidden.at(-1) ?? 4])}
      />
    </div>
  {/if}
  <span class="end" {@attach tip('What comes out')}>
    {@render neurons(outputs)}
    <span>{outputs}</span>
  </span>
</div>

<style>
  .layers {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .layer,
  .end {
    display: grid;
    justify-items: center;
    font-variant-numeric: tabular-nums;
  }

  .layer {
    border-radius: var(--r-m);
    background: var(--raised);
  }

  .end {
    min-width: 20px;
    color: var(--muted);
  }

  .new {
    border: 1px dashed var(--line-strong);
    border-radius: var(--r-m);
  }

  circle {
    fill: var(--muted);
  }

  .layer circle {
    fill: var(--ink);
  }
</style>
