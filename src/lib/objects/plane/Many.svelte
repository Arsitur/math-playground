<!-- @component What several planes can have in common: the range of an axis, or their scale. -->
<script lang="ts">
  import Across from '@lucide/svelte/icons/move-horizontal';
  import Upright from '@lucide/svelte/icons/move-vertical';
  import Scale from '@lucide/svelte/icons/proportions';
  import type { PlaneObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { areTied, LABELS, toggleTie, type Shared } from './ties';

  let { objects }: { objects: readonly PlaneObject[] } = $props();

  const WAYS: readonly { key: Shared; icon: typeof Scale }[] = [
    { key: 'scale', icon: Scale },
    { key: 'x', icon: Across },
    { key: 'y', icon: Upright }
  ];
</script>

{#each WAYS as { key, icon } (key)}
  <IconButton
    {icon}
    label={LABELS[key]}
    pressed={areTied(objects, key)}
    onclick={() => toggleTie(objects, key)}
  />
{/each}
