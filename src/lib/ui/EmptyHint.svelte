<!-- @component One quiet line on a board with nothing on it yet. -->
<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../board/current.svelte';
  import { surface } from '../board/surface';

  const coarse = new MediaQuery('pointer: coarse');
  const empty = $derived(
    board.loaded && board.order.length === 0 && board.past === null && !surface()?.dragging
  );
</script>

{#if empty}
  <p>
    {coarse.current ? 'Double-tap' : 'Double-click'} anywhere and write <span>dx = 0.001</span>
  </p>
{/if}

<style>
  p {
    position: fixed;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.45em;
    align-content: center;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 0 32px;
    color: var(--faint);
    font: 500 24px/1.6 var(--font-board);
    text-align: center;
    text-wrap: balance;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
    animation: appear 400ms ease-out;
  }

  span {
    color: var(--muted);
    white-space: nowrap;
  }

  @keyframes appear {
    from {
      opacity: 0;
    }
  }
</style>
