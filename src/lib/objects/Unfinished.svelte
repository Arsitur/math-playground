<!--
@component A small note in the corner of a drawing that is not finished yet, or that takes too long.
Below it when there is no free corner.
-->
<script lang="ts">
  import type { Unfinished } from './studio.svelte';

  let { what, isBelow = false }: { what: Unfinished | undefined; isBelow?: boolean } = $props();

  /** Nobody wonders where something is before this (ms). */
  const WONDER = 600;
  const WORDS = { soon: 'Drawing…', roughly: 'Drawn roughly', partly: 'Drawn in part', never: 'Too slow to draw' };

  let isLate = $state(false);
  $effect(() => {
    if (what !== 'soon') return;
    const timer = setTimeout(() => (isLate = true), WONDER);
    return () => {
      clearTimeout(timer);
      isLate = false;
    };
  });
</script>

{#if what && (what !== 'soon' || isLate)}<p class={{ below: isBelow }}>{WORDS[what]}</p>{/if}

<style>
  p {
    position: absolute;
    right: 8px;
    bottom: 6px;
    margin: 0;
    padding: 1px 6px;
    border-radius: var(--r-s);
    background: var(--paper);
    color: var(--muted);
    font: 12px/1.5 var(--font-ui);
    pointer-events: none;
  }
  .below {
    top: 100%;
    bottom: auto;
  }
</style>
