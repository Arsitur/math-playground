<!-- @component What can be done with a space from the bar above it. -->
<script lang="ts">
  import Fit from '@lucide/svelte/icons/scan';
  import type { SpaceObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { fitSpace } from './fit';

  let { object }: { object: SpaceObject } = $props();
</script>

<IconButton icon={Fit} label="Fit" onclick={() => fitSpace(object)} />
