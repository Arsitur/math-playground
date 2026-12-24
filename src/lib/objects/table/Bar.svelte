<!-- @component What can be done with a table from the bar above it. -->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/clipboard-copy';
  import Changes from '@lucide/svelte/icons/triangle';
  import { board } from '../../board/current.svelte';
  import type { TableObject } from '../../board/types';
  import { latexToText } from '../../math/parse';
  import IconButton from '../../ui/IconButton.svelte';
  import { toast } from '../../ui/toasts.svelte';
  import { tabbed } from './cells';
  import { Scene } from './scene.svelte';

  let { object }: { object: TableObject } = $props();

  async function copy() {
    const { columns } = new Scene(() => object);
    const heads = [object.name, ...columns.map(({ what }) => latexToText(what.src))];
    const rows = object.values.map((x, i) => [x, ...columns.map(({ results }) => results[i])]);
    try {
      await navigator.clipboard.writeText(tabbed([heads, ...rows]));
      toast({ text: 'The numbers are on the clipboard.' });
    } catch {
      toast({ text: 'This browser does not let the page copy.', tone: 'problem' });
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
