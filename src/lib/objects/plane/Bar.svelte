<!-- @component What can be done with a plane from the bar above it. -->
<script lang="ts">
  import Fit from '@lucide/svelte/icons/scan';
  import type { PlaneObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { fitPlane } from './fit';

  let { object }: { object: PlaneObject } = $props();
</script>

<IconButton icon={Fit} label="Fit" onclick={() => fitPlane(object)} />
