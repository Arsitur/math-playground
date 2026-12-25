<!-- @component What can be done with matrices from the bar above them. -->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/clipboard-copy';
  import Numbers from '@lucide/svelte/icons/hash';
  import { board } from '../../board/current.svelte';
  import type { CellsObject } from '../../board/types';
  import { copyNumbers } from '../../ui/clipboard';
  import IconButton from '../../ui/IconButton.svelte';
  import { toast } from '../../ui/toasts.svelte';
  import { tabbed } from '../table/cells';
  import { Scene } from './scene.svelte';

  let { object }: { object: CellsObject } = $props();

  /** All of them, one below the other, as a spreadsheet takes them. */
  function copy() {
    const { items } = new Scene(() => object, true);
    if (items.some(({ isLate }) => isLate)) return toast('This takes too long to work out.');
    const grids = items.flatMap(({ grid }) => (grid ? [grid] : []));
    const text = grids
      .map(({ rows, cols, d }) =>
        tabbed(Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => d[r * cols + c])))
      )
      .join('\n\n');
    void copyNumbers(text);
  }
</script>

<IconButton
  icon={Numbers}
  label="Numbers in the cells"
  pressed={object.numbers}
  onclick={() =>
    board.update<CellsObject>(object.id, { numbers: !object.numbers }, 'Numbers in the cells')}
/>
<IconButton icon={Copy} label="Copy the numbers" onclick={copy} />
