<!-- @component Bottom left: how close one is looking. Left out where fingers do it better. -->
<script lang="ts">
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import { board } from '../board/current.svelte';
  import { findCommand, keysOf, possible, run } from './commands';
  import IconButton from './IconButton.svelte';
  import Menu from './Menu.svelte';
  import { tip } from './tip.svelte';

  let button = $state<HTMLElement>();
  let open = $state(false);

  const percent = $derived(Math.round(board.camera.z * 100));
  const item = (id: string, label: string) => ({
    label,
    keys: keysOf(id),
    disabled: !possible(findCommand(id)!),
    run: () => run(id)
  });
</script>

<div class="bar floating" role="toolbar" aria-label="Zoom">
  <IconButton icon={Minus} label="Zoom out" keys={keysOf('zoom-out')} small onclick={() => run('zoom-out')} />
  <button
    type="button"
    class="percent"
    bind:this={button}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label="Zoom, {percent}%"
    onclick={() => (open = !open)}
    onmousedown={(e) => e.preventDefault()}
    {@attach tip('Zoom')}
  >
    {percent}%
  </button>
  <IconButton icon={Plus} label="Zoom in" keys={keysOf('zoom-in')} small onclick={() => run('zoom-in')} />
</div>

{#if open && button}
  <Menu
    items={[
      item('fit', 'Fit everything'),
      item('fit-selection', 'Fit selection'),
      item('zoom-100', '100%')
    ]}
    anchor={button}
    side="top"
    label="Zoom"
    onclose={() => (open = false)}
  />
{/if}

<style>
  .bar {
    position: fixed;
    bottom: calc(14px + env(safe-area-inset-bottom));
    left: calc(14px + env(safe-area-inset-left));
    z-index: 20;
    display: flex;
    align-items: center;
    padding: 4px;
    user-select: none;
    -webkit-user-select: none;
  }

  .percent {
    min-width: 48px;
    height: 28px;
    padding: 0 4px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    font-size: 13px;
  }

  @media (hover: hover) {
    .percent:hover {
      background: var(--raised);
      color: var(--ink);
    }
  }

  :focus-visible {
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    .percent {
      height: 44px;
      font-size: 14px;
    }
  }
</style>
