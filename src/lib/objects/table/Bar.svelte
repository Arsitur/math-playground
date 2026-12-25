<!-- @component What can be done with a table from the bar above it. -->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/clipboard-copy';
  import Changes from '@lucide/svelte/icons/triangle';
  import { board } from '../../board/current.svelte';
  import type { TableObject } from '../../board/types';
  import { latexToText } from '../../math/parse';
  import { copyNumbers } from '../../ui/clipboard';
  import IconButton from '../../ui/IconButton.svelte';
  import { toast } from '../../ui/toasts.svelte';
  import { tabbed } from './cells';
  import { Scene } from './scene.svelte';

  let { object }: { object: TableObject } = $props();

  async function copy() {
    const { columns } = new Scene(() => object, true);
    const heads = [object.name, ...columns.map(({ what }) => latexToText(what.src))];
    // what was there before something has changed is not true any more
    const now = columns.map(({ results }) => results.map(({ value, is }) => (is ? undefined : value)));
    const rows = object.values.map((x, i) => [x, ...now.map((values) => values[i])]);
    await copyNumbers(tabbed([heads, ...rows]));
    if (columns.some(({ results }) => results.some(({ is }) => is))) {
      toast('Some of the numbers take too long to work out. They are left out.');
    }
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
