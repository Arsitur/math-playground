<!-- @component What is on the number lines, what the first one runs over, and what to look at. -->
<script lang="ts">
  import Fit from '@lucide/svelte/icons/scan';
  import { onMount } from 'svelte';
  import { board } from '../../board/current.svelte';
  import type { MapsObject, MathRow } from '../../board/types';
  import Button from '../../ui/Button.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Switch from '../../ui/Switch.svelte';
  import Rows from '../rows/Rows.svelte';
  import { fitted, isFitted, withMode, withRows, withSame } from './changes';

  let { object }: { object: MapsObject } = $props();

  let rows: ReturnType<typeof Rows>;

  const update = (patch: Partial<MapsObject>, label: string) =>
    board.update<MapsObject>(object.id, patch, label);

  onMount(() => {
    // lines that were just made are there to be written on
    if (object.rows.length === 0 && matchMedia('(pointer: fine)').matches) rows.focus();
  });

  const MODES = [
    { value: 'point', label: 'A point' },
    { value: 'neighbours', label: 'A step' },
    { value: 'all', label: 'All points' }
  ] as const;

  const setRows = (rows: MathRow[], label: string) => update(withRows(object, rows), label);

  function setName(text: string) {
    const name = text.trim();
    if (name && name !== object.name) update({ name }, 'Rename the first line');
  }

  function setEnd(k: 0 | 1, x: number) {
    const range: [number, number] = k ? [object.range[0], x] : [x, object.range[1]];
    if (range[1] > range[0]) update({ range }, 'Change the range');
  }
</script>

<Rows bind:this={rows} rows={object.rows} onchange={setRows} hint="h=x^2" />

<section>
  <div class="range">
    <input
      class="name"
      value={object.name}
      aria-label="Name of the first line"
      spellcheck="false"
      autocapitalize="off"
      onchange={(e) => setName(e.currentTarget.value)}
    />
    <NumberField value={object.range[0]} label="{object.name} from" onchange={(x) => setEnd(0, x)} />
    <span class="to">to</span>
    <NumberField value={object.range[1]} label="{object.name} to" onchange={(x) => setEnd(1, x)} />
  </div>
  <Segmented
    label="What to look at"
    options={MODES}
    value={object.mode}
    onchange={(mode) => update(withMode(object, mode), 'Look at something else')}
  />
  <Switch
    label="Same scale for all"
    on={object.same !== undefined}
    onchange={(on) => update(withSame(on), 'Same scale for all')}
  />
  {#if !isFitted(object)}
    <Button icon={Fit} onclick={() => update(fitted(object), 'Fit')}>Fit the numbers</Button>
  {/if}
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

  .range {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .to {
    color: var(--muted);
  }

  .name {
    width: 34px;
    height: 28px;
    padding: 0 4px;
    border: 1px solid transparent;
    border-radius: var(--r-s);
    background: none;
    font: italic 17px/1 var(--font-board);
    text-align: center;
  }

  .name:hover {
    border-color: var(--line-strong);
  }

  @media (pointer: coarse) {
    .name {
      height: 40px;
    }
  }
</style>
