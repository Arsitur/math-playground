<!-- @component One quiet line on a board with nothing on it yet, and the way to the examples. -->
<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../board/current.svelte';
  import { surface } from '../board/surface';
  import { linkTo } from './address';

  const coarse = new MediaQuery('pointer: coarse');
  const empty = $derived(
    board.loaded && board.order.length === 0 && board.past === null && !surface()?.dragging
  );
</script>

{#if empty}
  <div>
    <p>
      {coarse.current ? 'Double-tap' : 'Double-click'} anywhere and write <span>dx = 0.001</span>
    </p>
    <div class="links">
      <a href={linkTo({ k: 'example', id: 'quick-tour' })}>60-second tour</a>
      <span class="sep">·</span>
      <a href={linkTo({ k: 'examples' })}>browse examples</a>
    </div>
  </div>
{/if}

<style>
  div {
    position: fixed;
    inset: 0;
    z-index: 5;
    display: grid;
    align-content: center;
    justify-items: center;
    padding: 0 32px;
    color: var(--faint);
    font: 500 24px/1.6 var(--font-board);
    text-align: center;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
    animation: appear 400ms ease-out;
  }

  p {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.45em;
    justify-content: center;
    margin: 0;
    text-wrap: balance;
  }

  a {
    padding: 4px 12px;
    border-radius: var(--r-s);
    color: inherit;
    font-size: 17px;
    text-decoration: none;
    pointer-events: auto;
  }

  @media (hover: hover) {
    a:hover {
      color: var(--ink);
    }
  }

  @media (pointer: coarse) {
    a {
      padding: 9px 16px;
    }
  }

  .links {
    position: static;
    display: flex;
    gap: 4px;
    align-items: center;
    padding: 0;
  }

  .sep {
    color: var(--faint);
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
