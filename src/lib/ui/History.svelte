<!-- @component Top right: undo, redo, the paper, and room for what later features add. -->
<script lang="ts">
  import Moon from '@lucide/svelte/icons/moon';
  import Redo from '@lucide/svelte/icons/redo-2';
  import Sun from '@lucide/svelte/icons/sun';
  import Undo from '@lucide/svelte/icons/undo-2';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../board/current.svelte';
  import { theme } from '../theme/theme.svelte';
  import { keysOf } from './commands';
  import IconButton from './IconButton.svelte';
  import TopRight from './TopRight.svelte';

  const narrow = new MediaQuery('max-width: 640px');
</script>

<div class="bar floating" role="toolbar" aria-label="History and paper">
  <TopRight />
  <IconButton
    icon={Undo}
    label="Undo"
    keys={keysOf('undo')}
    disabled={!board.canUndo || board.past !== null}
    onclick={() => board.undo()}
  />
  <IconButton
    icon={Redo}
    label="Redo"
    keys={keysOf('redo')}
    disabled={!board.canRedo || board.past !== null}
    onclick={() => board.redo()}
  />
  {#if !narrow.current}
    <IconButton
      icon={theme.name === 'night' ? Sun : Moon}
      label={theme.name === 'night' ? 'Switch to paper' : 'Switch to night'}
      onclick={() => theme.toggle()}
    />
  {/if}
</div>

<style>
  .bar {
    position: fixed;
    top: calc(14px + env(safe-area-inset-top));
    right: calc(14px + env(safe-area-inset-right));
    z-index: 20;
    display: flex;
    align-items: center;
    padding: 4px;
  }
</style>
