<!-- @component What a line comes to as its nudge gets smaller and smaller, and where that ends. -->
<script lang="ts">
  import type { Sweep } from '../../math/world-types';
  import { numberText } from './numbers';
  import { markup } from './render';
  import { nameLatex } from '../../math/parse';

  let { sweep }: { sweep: Sweep } = $props();

  const DIGITS = 8;
  const values = $derived(sweep.rows.map((r) => numberText(r.value, DIGITS)));
  /** Digits before the point, so that the points stand under one another. */
  const whole = (text: string) => text.split('.')[0].length;
  const widest = $derived(Math.max(...values.map(whole)));
  const limit = $derived(sweep.limit === undefined ? null : numberText(sweep.limit, DIGITS));

  /** How much of a number has settled: the digits it shares with the row below it. */
  function settled(i: number): [firm: string, loose: string] {
    const text = values[i];
    const next = values[i + 1];
    if (next === undefined) return [text, ''];
    let same = 0;
    while (same < text.length && text[same] === next[same]) same++;
    return [text.slice(0, same), text.slice(same)];
  }
</script>

<div class="sweep">
  <table>
    <thead>
      <tr>
        <th scope="col">{@html markup(nameLatex(sweep.name), false)}</th>
        <th scope="col">value</th>
      </tr>
    </thead>
    <tbody>
      {#each sweep.rows as { nudge }, i (nudge)}
        {const [firm, loose] = $derived(settled(i))}
        <tr>
          <td>{numberText(nudge)}</td>
          <td style:padding-left="{widest - whole(values[i])}ch"
            >{firm}<span class="loose">{loose}</span></td
          >
        </tr>
      {/each}
    </tbody>
  </table>
  <p>
    {#if limit !== null}
      It settles on <strong>{limit}</strong>{#if sweep.hint && sweep.hint.text !== limit}, which
        looks like {@html markup(sweep.hint.latex, false)}{/if}.
    {:else}
      It does not settle on one number.
    {/if}
  </p>
</div>

<style>
  .sweep {
    min-width: 220px;
    max-width: 320px;
    padding: 6px 10px 8px;
    color: var(--ink);
    font: 14px/1.5 var(--font-ui);
    white-space: normal;
    user-select: text;
    -webkit-user-select: text;
    cursor: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    padding: 3px 0;
    text-align: left;
  }

  th {
    color: var(--muted);
    font-weight: 400;
  }

  th:first-child,
  td:first-child {
    padding-right: 28px;
  }

  thead th {
    border-bottom: 1px solid var(--line);
  }

  /* what still changes from row to row */
  .loose {
    color: var(--faint);
  }

  p {
    margin: 8px 0 0;
    padding-top: 8px;
    border-top: 1px solid var(--line);
    color: var(--muted);
  }

  strong {
    color: var(--ink);
    font-weight: 500;
  }
</style>
