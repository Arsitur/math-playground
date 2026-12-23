<!--
@component Short messages above the toolbar. There is one for the whole app, in `App.svelte`;
show something in it with `toast('Copied')` from `toasts.svelte.ts`.
-->
<script lang="ts">
  import { toasts } from './toasts.svelte';
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each toasts.list as item (item.id)}
    <div
      class={['toast floating', { problem: item.tone === 'problem' }]}
      role={item.tone === 'problem' ? 'alert' : 'presentation'}
      onpointerenter={() => toasts.hold(item.id)}
      onpointerleave={() => toasts.release(item.id)}
    >
      <span>{item.text}</span>
      {#if item.action}
        {const action = $derived(item.action)}
        <button
          type="button"
          onclick={() => {
            toasts.close(item.id);
            action.run();
          }}
          onmousedown={(e) => e.preventDefault()}
        >
          {action.label}
        </button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 0;
    bottom: calc(76px + env(safe-area-inset-bottom));
    left: 0;
    z-index: 50;
    display: grid;
    gap: 8px;
    justify-items: center;
    padding: 0 16px;
    pointer-events: none;
  }

  .toast {
    display: flex;
    gap: 6px;
    align-items: center;
    max-width: 480px;
    min-height: 40px;
    padding: 4px 6px 4px 14px;
    font-size: 13.5px;
    pointer-events: auto;
    animation: rise var(--calm);
  }

  .toast span {
    padding-right: 8px;
  }

  .problem span {
    position: relative;
    padding-left: 16px;
  }

  /* in the middle of the first line */
  .problem span::before {
    position: absolute;
    top: calc(0.7em - 3.5px);
    left: 0;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--c-red);
    content: '';
  }

  button {
    min-height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-m);
    background: var(--raised);
    font-weight: 500;
    white-space: nowrap;
  }

  @media (pointer: coarse) {
    .toast {
      min-height: 52px;
    }

    button {
      min-height: 44px;
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
</style>
