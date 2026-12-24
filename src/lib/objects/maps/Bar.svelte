<!-- @component What can be done with number lines from the bar above them. -->
<script lang="ts">
  import Again from '@lucide/svelte/icons/iteration-cw';
  import Fit from '@lucide/svelte/icons/scan';
  import { board } from '../../board/current.svelte';
  import type { MapsObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { applyAgain, canApply } from './apply';
  import { fitted, isFitted } from './changes';

  let { object }: { object: MapsObject } = $props();
</script>

<IconButton
  icon={Again}
  label="Apply it again"
  disabled={!canApply(object)}
  onclick={() => applyAgain(object)}
/>
{#if !isFitted(object)}
  <IconButton
    icon={Fit}
    label="Fit"
    onclick={() => board.update<MapsObject>(object.id, fitted(object), 'Fit')}
  />
{/if}
