<!-- @component Top right: ideas, time travel, undo, redo, browser fullscreen, and Settings last. -->
<script lang="ts">
  import Maximize2 from '@lucide/svelte/icons/maximize-2';
  import Minimize2 from '@lucide/svelte/icons/minimize-2';
  import Redo from '@lucide/svelte/icons/redo-2';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import Undo from '@lucide/svelte/icons/undo-2';
  import { onMount } from 'svelte';
  import { isTauriApp } from '../board/autosave';
  import { board } from '../board/current.svelte';
  import { keysOf, run } from './commands';
  import IconButton from './IconButton.svelte';
  import { shell } from './shell.svelte';
  import { toast } from './toasts.svelte';
  import TopRight from './TopRight.svelte';

  const standalone =
    typeof window !== 'undefined' &&
    (isTauriApp() || window.matchMedia?.('(display-mode: standalone)').matches);
  const showFullscreen = !standalone;
  let isFullscreen = $state(false);

  onMount(() => {
    const sync = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      isFullscreen = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  });

  async function toggleFullscreen() {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await doc.webkitExitFullscreen?.();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else {
        throw new Error('Fullscreen unsupported');
      }
    } catch {
      toast('On iPad, tap Share → Add to Home Screen for full screen.');
    }
  }
</script>

<div class="bar floating" role="toolbar" aria-label="History and controls">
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
  {#if showFullscreen}
    <IconButton
      icon={isFullscreen ? Minimize2 : Maximize2}
      label={isFullscreen ? 'Exit full screen' : 'Full screen'}
      onclick={() => void toggleFullscreen()}
    />
  {/if}
  <IconButton
    icon={SettingsIcon}
    label="Settings"
    keys={keysOf('settings')}
    pressed={shell.settings}
    onclick={() => run('settings')}
  />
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
