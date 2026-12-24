<!-- @component Learning from the bar above a network: play or pause, one step, start over. -->
<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import Again from '@lucide/svelte/icons/rotate-ccw';
  import Step from '@lucide/svelte/icons/step-forward';
  import type { NetObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { learning } from './learning.svelte';

  let { object }: { object: NetObject } = $props();

  const isOn = $derived(learning.isOn(object.id));
</script>

<IconButton
  icon={isOn ? Pause : Play}
  label={isOn ? 'Pause' : 'Learn'}
  onclick={() => learning.toggle(object.id)}
/>
<IconButton icon={Step} label="One step" onclick={() => learning.step(object.id)} />
<IconButton
  icon={Again}
  label="Start over with new weights"
  onclick={() => learning.startOver(object.id)}
/>
