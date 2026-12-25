<!-- @component Which matrices are shown, how large those are that are written out, and their colours. -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { board } from '../../board/current.svelte';
  import type { CellsObject } from '../../board/types';
  import { markup } from '../../ui/math/render';
  import NumberField from '../../ui/NumberField.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Switch from '../../ui/Switch.svelte';
  import Rows from '../rows/Rows.svelte';
  import { wordsFrom, wordsText, withWords, writeCells } from './changes';
  import { canBe, MOST, resized } from './literal';
  import { Scene, type Item } from './scene.svelte';

  let { object }: { object: CellsObject } = $props();

  const scene = new Scene(() => object);
  onDestroy(() => scene.stop());
  const written = $derived(scene.items.filter(({ literal }) => literal));
  const shown = $derived(scene.items.filter(({ grid }) => grid));

  const update = (patch: Partial<CellsObject>, label: string) =>
    board.update<CellsObject>(object.id, patch, label);

  const SCALES = [
    { value: 'signed', label: 'Around zero' },
    { value: 'range', label: 'Low to high' }
  ] as const;

  function setSize(item: Item, rows: number, cols: number) {
    const [m, n] = [rows, cols].map((x) => Math.min(MOST, Math.max(1, Math.round(x))));
    if (item.literal && canBe(m, n)) writeCells(object, item, resized(item.literal.cells, m, n));
  }

  const SIDES = [
    { side: 'rows', label: 'Words along the rows', hint: 'the, cat, sat' },
    { side: 'cols', label: 'Words along the columns', hint: 'x, y, z' }
  ] as const;
</script>

<Rows rows={object.rows} onchange={(rows, label) => update({ rows }, label)} hint="A=[1,2;3,4]" plain />

<section>
  {#each written as item (item.row.id)}
    {const { cells, as } = $derived(item.literal!)}
    {const [m, n] = $derived([cells.length, cells[0].length])}
    {const name = $derived(item.name ?? 'Matrix')}
    <div class="size">
      <span class="name">{@html markup(item.name ? item.caption : '\\text{Size}', false)}</span>
      {#if as !== 'row'}
        <NumberField value={m} label="Rows of {name}" onchange={(x) => setSize(item, x, n)} />
      {/if}
      {#if as === 'matrix'}<span class="by">×</span>{/if}
      {#if as !== 'column'}
        <NumberField value={n} label="Columns of {name}" onchange={(x) => setSize(item, m, x)} />
      {/if}
    </div>
  {/each}
  <Segmented
    label="What the colours show"
    options={SCALES}
    value={object.scale}
    onchange={(scale) => update({ scale }, 'Colour it differently')}
  />
  <Switch
    label="Numbers in the cells"
    on={object.numbers}
    onchange={(numbers) => update({ numbers }, 'Numbers in the cells')}
  />
  {#if shown.length > 1 || object.same}
    <Switch
      label="Same colours for all"
      on={object.same === true}
      onchange={(on) => update({ same: on || undefined }, 'Same colours for all')}
    />
  {/if}
  {#each SIDES as { side, label, hint } (side)}
    <label>
      <span>{label}</span>
      <input
        value={wordsText(object.labels?.[side])}
        placeholder={hint}
        spellcheck="false"
        autocomplete="off"
        onchange={(e) => update(withWords(object, side, wordsFrom(e.currentTarget.value)), label)}
        onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  {/each}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }

  .size {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .name {
    min-width: 34px;
    font: 17px/1 var(--font-board);
  }

  .by {
    color: var(--muted);
  }

  label {
    display: grid;
    gap: 4px;
    margin-top: 4px;
  }

  label span {
    color: var(--muted);
    font-size: 13px;
  }

  label input {
    height: 30px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: var(--r-s);
    background: var(--raised);
  }

  label input:hover {
    border-color: var(--line-strong);
  }

  label input::placeholder {
    color: var(--faint);
  }

  @media (pointer: coarse) {
    label input {
      height: 40px;
    }
  }
</style>
