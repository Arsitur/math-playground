<!-- @component Filled or not, dashed or not. -->
<script lang="ts">
  import Dashed from '@lucide/svelte/icons/square-dashed';
  import Fill from '@lucide/svelte/icons/paint-bucket';
  import { board } from '../../board/current.svelte';
  import type { ShapeObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';

  let { object }: { object: ShapeObject } = $props();

  const closed = $derived(object.kind === 'rect' || object.kind === 'ellipse');
</script>

{#if closed}
  <IconButton
    icon={Fill}
    label="Filled"
    pressed={object.fill}
    onclick={() => board.update<ShapeObject>(object.id, { fill: !object.fill }, 'Fill')}
  />
{/if}
<IconButton
  icon={Dashed}
  label="Dashed"
  pressed={object.dash}
  onclick={() => board.update<ShapeObject>(object.id, { dash: !object.dash }, 'Dash')}
/>
