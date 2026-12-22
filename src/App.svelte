<script lang="ts">
  import { theme } from './lib/theme/theme.svelte';
</script>

<main>
  <h1>Math playground</h1>
  <button onclick={() => theme.toggle()}>{theme.name}</button>
</main>
