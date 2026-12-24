<!-- @component What the trail adds around the board: its panels at the left, and the strip of time. -->
<script lang="ts">
  import { shell } from '../ui/shell.svelte';
  import IdeasPanel from './ideas/IdeasPanel.svelte';
  import { film } from './time/film.svelte';
  import Strip from './time/Strip.svelte';
  import WayPanel from './way/WayPanel.svelte';
</script>

{#if shell.left === 'way'}<WayPanel />{:else if shell.left === 'ideas'}<IdeasPanel />{/if}
{#if film.on}<Strip />{/if}
