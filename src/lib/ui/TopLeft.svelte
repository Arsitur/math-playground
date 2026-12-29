<!-- @component Which board this is: back to all boards, its name, and what can be done with it. -->
<script lang="ts">
  import Boards from '@lucide/svelte/icons/layout-grid';
  import More from '@lucide/svelte/icons/ellipsis';
  import { tick } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { diskSync } from '../board/autosave';
  import { board, keeper } from '../board/current.svelte';
  import { lanSync } from '../board/sync';
  import { exampleHere } from '../examples/open';
  import { findCommand, keysOf, possible, run } from './commands';
  import IconButton from './IconButton.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { besideTools } from './room';
  import { shell } from './shell.svelte';
  import { tip } from './tip.svelte';
  import { toast } from './toasts.svelte';

  const narrow = new MediaQuery('max-width: 640px');
  const slim = new MediaQuery('max-width: 480px');

  let field = $state<HTMLInputElement>();
  let button = $state<HTMLElement>();
  let open = $state(false);

  $effect(() => {
    if (!shell.naming) return;
    void tick().then(() => {
      field?.focus();
      field?.select();
    });
  });

  function rename(name: string) {
    shell.naming = false;
    if (name.trim()) board.name = name.trim().slice(0, 120);
  }

  function key(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'Enter') field?.blur();
    else if (e.key === 'Escape') {
      if (field) field.value = board.name;
      field?.blur();
    } else return;
    e.stopPropagation();
  }

  const item = (id: string, label?: string): MenuItem => {
    const command = findCommand(id)!;
    return {
      label: label ?? command.label,
      icon: command.icon,
      keys: keysOf(id),
      danger: command.danger,
      disabled: !possible(command),
      run: () => run(id)
    };
  };
  const items = $derived<(MenuItem | 'line')[]>([
    item('board.new'),
    item('board.import'),
    item('board.importGoodNotes'),
    'line',
    item('board.rename'),
    item('board.duplicate'),
    item('board.export'),
    item('board.print'),
    'line',
    // on a narrow screen there is no room for these elsewhere
    ...(slim.current ? [item('time')] : []),
    ...(besideTools.current ? [] : [item('fit')]),
    ...(narrow.current ? [item('theme', 'Night or paper')] : []),
    ...(narrow.current || !besideTools.current ? ['line' as const] : []),
    item('palette', 'Find anything'),
    item('shortcuts'),
    item('settings'),
    'line',
    item('board.delete')
  ]);
  function openSyncSettings() {
    shell.settingsTab = 'connect';
    shell.settings = true;
  }
</script>

<header class="bar floating">
  <IconButton icon={Boards} label="All boards" onclick={() => run('boards')} />
  <span class="line"></span>
  {#if shell.naming}
    <span class="field">
      <span class="ghost" aria-hidden="true">{board.name || 'Untitled'}</span>
      <input
        bind:this={field}
        value={board.name}
        maxlength="120"
        aria-label="Name of the board"
        enterkeyhint="done"
        autocomplete="off"
        spellcheck="false"
        oninput={(e) => {
          const ghost = e.currentTarget.previousElementSibling;
          if (ghost) ghost.textContent = e.currentTarget.value || 'Untitled';
        }}
        onkeydown={key}
        onblur={(e) => rename(e.currentTarget.value)}
      />
    </span>
  {:else}
    <button
      type="button"
      class="name"
      onclick={() => (shell.naming = true)}
      {@attach tip('Rename')}
    >
      {board.name || 'Untitled'}
    </button>
  {/if}
  {#if keeper.sandbox && exampleHere()}
    <button
      type="button"
      class="save-copy"
      onclick={() =>
        void keeper.promoteToBoard().then((ok) => {
          if (ok) toast('Saved a copy to your Boards.');
        })}
      {@attach tip('Examples never clutter Boards until you save a copy')}
    >
      Save copy
    </button>
  {/if}
  {#if keeper.status === 'failed'}
    <button
      type="button"
      class="failed"
      onclick={() => void keeper.flush()}
      {@attach tip(keeper.problem ?? 'Try again')}
    >
      Not saved
    </button>
  {:else if diskSync.status === 'error'}
    <button
      type="button"
      class="failed"
      onclick={() => run('boards.saveFolder')}
      {@attach tip(diskSync.error ?? 'Auto-save folder failed. Choose a folder again.')}
    >
      Backup off
    </button>
  {:else if lanSync.conflicts.length > 0}
    <button
      type="button"
      class="sync-pill conflict"
      onclick={() => (shell.syncConflicts = true)}
      {@attach tip('Resolve sync conflicts between PC and iPad')}
    >
      {lanSync.conflicts.length === 1 ? '1 conflict' : `${lanSync.conflicts.length} conflicts`}
    </button>
  {:else if lanSync.authExpired}
    <button
      type="button"
      class="failed"
      onclick={openSyncSettings}
      {@attach tip(lanSync.error ?? 'Pairing token expired — rescan the QR code on your PC.')}
    >
      Re-pair
    </button>
  {:else if (lanSync.connected || lanSync.serverRunning) && lanSync.error}
    <button
      type="button"
      class="failed"
      onclick={openSyncSettings}
      {@attach tip(lanSync.error)}
    >
      Sync off
    </button>
  {:else if lanSync.connected}
    <button
      type="button"
      class="sync-pill"
      onclick={openSyncSettings}
      {@attach tip(
        lanSync.syncing
          ? 'Syncing boards over Wi-Fi…'
          : lanSync.lastSync
            ? `Last synced ${new Date(lanSync.lastSync).toLocaleTimeString()}`
            : 'Connected to Wi-Fi sync'
      )}
    >
      <span class={['sync-dot', { busy: lanSync.syncing }]} aria-hidden="true"></span>
      <span>{lanSync.syncing ? 'Syncing' : 'Synced'}</span>
    </button>
  {/if}
  <span bind:this={button}>
    <IconButton icon={More} label="Board menu" expanded={open} onclick={() => (open = !open)} />
  </span>
</header>

{#if open && button}
  <Menu {items} anchor={button} align="end" label="Board menu" onclose={() => (open = false)} />
{/if}

<style>
  .bar {
    position: fixed;
    top: calc(14px + env(safe-area-inset-top));
    left: calc(14px + env(safe-area-inset-left));
    z-index: 20;
    display: flex;
    align-items: center;
    /* what is at the other end of the screen has its own room */
    max-width: min(380px, calc(100vw - 272px));
    padding: 4px;
    user-select: none;
    -webkit-user-select: none;
  }

  @media (max-width: 640px) {
    .bar {
      max-width: calc(100vw - 228px);
    }
  }

  @media (max-width: 480px) {
    .bar {
      max-width: calc(100vw - 184px);
    }
  }

  .line {
    flex: none;
    width: 1px;
    height: 18px;
    margin: 0 4px;
    background: var(--line);
  }

  .name,
  .field {
    min-width: 0;
    height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    font-size: 13.5px;
    font-weight: 500;
    line-height: 32px;
    text-align: left;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (hover: hover) {
    .name:hover {
      background: var(--raised);
    }
  }

  .field {
    position: relative;
    display: inline-block;
    min-width: 80px;
    overflow: hidden;
    background: var(--raised);
  }

  .ghost {
    visibility: hidden;
    white-space: pre;
  }

  .field input {
    position: absolute;
    inset: 0;
    width: 100%;
    padding: 0 8px;
    border: 0;
    outline: none;
    background: none;
    user-select: text;
    -webkit-user-select: text;
  }

  .save-copy {
    flex: none;
    height: 24px;
    margin: 0 4px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--raised);
    color: var(--muted);
    font-size: 12px;
    font-weight: 500;
  }

  .save-copy:hover {
    color: var(--ink);
    border-color: var(--line-strong);
  }

  .failed {
    flex: none;
    height: 24px;
    margin: 0 4px;
    padding: 0 8px;
    border: 0;
    border-radius: 12px;
    background: color-mix(in srgb, var(--c-red) 18%, var(--surface));
    color: color-mix(in srgb, var(--c-red) 72%, var(--ink));
    font-size: 12.5px;
    font-weight: 500;
  }

  .sync-pill {
    display: inline-flex;
    flex: none;
    gap: 5px;
    align-items: center;
    height: 24px;
    margin: 0 4px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--raised);
    color: var(--muted);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }

  .sync-pill:hover {
    color: var(--ink);
    border-color: var(--line-strong);
  }

  .sync-pill.conflict {
    border-color: transparent;
    background: color-mix(in srgb, var(--c-orange) 18%, var(--surface));
    color: color-mix(in srgb, var(--c-orange) 72%, var(--ink));
  }

  .sync-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--c-green);
  }

  .sync-dot.busy {
    background: var(--accent);
  }

  :focus-visible {
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    .name,
    .field {
      height: 44px;
      font-size: 15px;
      line-height: 44px;
    }

    .save-copy,
    .failed,
    .sync-pill {
      min-height: 44px;
      min-width: 44px;
    }
  }
</style>
