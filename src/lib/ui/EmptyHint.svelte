<!-- @component Minimal starting hint on an empty board (no calculus-only prompt, clean on iPad). -->
<script lang="ts">
  import { board } from '../board/current.svelte';
  import { surface } from '../board/surface';
  import { linkTo } from './address';
  import { run } from './commands';
  import { isIPad, written } from './keys';

  const ipad = isIPad();
  const empty = $derived(
    board.loaded && board.order.length === 0 && board.past === null && !surface()?.dragging
  );
</script>

{#if empty}
  <div>
    {#if !ipad}
      <p>Write, sketch, or paste an AI diagram with <span>{written('mod+v')}</span></p>
    {/if}
    <div class="links">
      <a href={linkTo({ k: 'example', id: 'quick-tour' })}>60-second tour</a>
      <span class="sep">·</span>
      <a href={linkTo({ k: 'examples' })}>browse examples</a>
      {#if !ipad}
        <span class="sep">·</span>
        <button type="button" onclick={() => run('settings')}>paste AI diagram</button>
      {/if}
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
    font: 500 22px/1.6 var(--font-board);
    text-align: center;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
    animation: appear 400ms ease-out;
  }

  p {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.4em;
    justify-content: center;
    margin: 0 0 2px;
    text-wrap: balance;
  }

  a,
  button {
    padding: 4px 10px;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: inherit;
    font: 500 16px/1.4 var(--font-board);
    text-decoration: none;
    pointer-events: auto;
    cursor: pointer;
  }

  @media (hover: hover) {
    a:hover,
    button:hover {
      color: var(--ink);
    }
  }

  @media (pointer: coarse) {
    a,
    button {
      padding: 9px 14px;
      font-size: 18px;
    }
  }

  .links {
    position: static;
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    align-items: center;
    justify-content: center;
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
