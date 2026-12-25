<!-- @component What can be done with a table from the bar above it. -->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/clipboard-copy';
  import Changes from '@lucide/svelte/icons/triangle';
  import { board } from '../../board/current.svelte';
  import type { TableObject } from '../../board/types';
  import { latexToText } from '../../math/parse';
  import { copyNumbers } from '../../ui/clipboard';
  import IconButton from '../../ui/IconButton.svelte';
  import { tabbed } from './cells';
  import { Scene } from './scene.svelte';

  let { object }: { object: TableObject } = $props();

  function copy() {
    const { columns } = new Scene(() => object);
    const heads = [object.name, ...columns.map(({ what }) => latexToText(what.src))];
    const rows = object.values.map((x, i) => [x, ...columns.map(({ results }) => results[i])]);
    void copyNumbers(tabbed([heads, ...rows]));
  }
</script>

<IconButton
  icon={Changes}
  label="Changes from row to row"
  pressed={object.changes === true}
  onclick={() =>
    board.update<TableObject>(
      object.id,
      { changes: object.changes ? undefined : true },
      'Show the changes'
    )}
/>
<IconButton icon={Copy} label="Copy the numbers" onclick={copy} />
