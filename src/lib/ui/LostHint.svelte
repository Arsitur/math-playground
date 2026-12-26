<!-- @component Quiet pill that appears only when you pan or zoom away from all board content. -->
<script lang="ts">
  import LocateFixed from '@lucide/svelte/icons/locate-fixed';
  import { board } from '../board/current.svelte';
  import { overlaps } from '../board/geometry';
  import { showAll } from './actions';
  import { written } from './keys';
  import { run } from './commands';

  const lost = $derived.by(() => {
    if (!board.loaded || board.order.length === 0 || board.past !== null) return false;
    const view = board.camera.view;
    for (const o of board.objects.values()) {
      if (o.type === 'thread') continue;
      if (overlaps(o, view)) return false;
    }
    return true;
  });
</script>

{#if lost}
  <div class="lost floating">
    <button type="button" class="primary" onclick={() => showAll()}>
      <LocateFixed size={15} strokeWidth={1.75} />
      <span>Back to content</span>
      <kbd>{written('shift+1')}</kbd>
    </button>
    <button type="button" class="alt" onclick={() => run('jump-last')}>
      Last item <kbd>{written('shift+3')}</kbd>
    </button>
  </div>
{/if}

<style>
  .lost {
    position: fixed;
    bottom: calc(82px + env(safe-area-inset-bottom));
    left: 50%;
    z-index: 18;
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 4px;
    translate: -50% 0;
    animation: appear var(--fast);
  }

  button {
    display: inline-flex;
    gap: 7px;
    align-items: center;
    height: 32px;
    padding: 0 11px;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    color: var(--ink);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }

  .alt {
    color: var(--muted);
  }

  button:hover {
    background: var(--raised);
    color: var(--ink);
  }

  kbd {
    padding: 0 5px;
    border: 1px solid var(--line);
    border-radius: 5px;
    color: var(--faint);
    font: 11px/18px var(--font-ui);
  }

  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
</style>
