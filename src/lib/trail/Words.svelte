<!-- @component Words with typeset formulas among them. What was searched for is marked. -->
<script lang="ts">
  import type { Piece } from '../ui/excerpt';
  import { drawn } from './pieces';

  let { pieces }: { pieces: readonly Piece[] } = $props();
</script>

<!-- spaces between these tags would be spaces in the text -->
{#each pieces as { text, math, hit }, i (i)}{const html = $derived(math ? drawn(text) : null)}{#if html !== null}<span class={['formula', { hit }]}>{@html html}</span>{:else}<span class={{ hit }}>{text}</span>{/if}{/each}

<style>
  .hit {
    color: var(--accent);
  }

  .formula {
    white-space: nowrap;
  }
</style>
