<!-- @component Starts and stops a number that moves by itself. As large as the text around it asks. -->
<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';

  let { playing, onclick }: { playing: boolean; onclick: () => void } = $props();
</script>

<button
  type="button"
  aria-label={playing ? 'Pause' : 'Play'}
  {onclick}
  onmousedown={(e) => e.preventDefault()}
>
  {#if playing}
    <Pause size="1.3em" strokeWidth={1.75} />
  {:else}
    <Play size="1.3em" strokeWidth={1.75} />
  {/if}
</button>

<style>
  button {
    display: inline-grid;
    width: 2.3em;
    height: 2.3em;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: var(--muted);
    font-size: inherit;
  }

  @media (hover: hover) {
    button:hover {
      background: var(--raised);
      color: var(--ink);
    }
  }

  @media (pointer: coarse) {
    button {
      width: 3em;
      height: 3em;
    }
  }
</style>
