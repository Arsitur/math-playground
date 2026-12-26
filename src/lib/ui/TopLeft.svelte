<!-- @component Which board this is: back to all boards, its name, and what can be done with it. -->
<script lang="ts">
  import Boards from '@lucide/svelte/icons/layout-grid';
  import More from '@lucide/svelte/icons/ellipsis';
  import { tick } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { diskSync } from '../board/autosave';
  import { board, keeper } from '../board/current.svelte';
  import { exampleHere } from '../examples/open';
  import { findCommand, keysOf, possible, run } from './commands';
  import IconButton from './IconButton.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { besideTools } from './room';
  import { shell } from './shell.svelte';
  import { tip } from './tip.svelte';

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
    'line',
    item('board.rename'),
    item('board.duplicate'),
    item('board.export'),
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
  {#if keeper.untouched && exampleHere()}
    <span class="example" {@attach tip('Becomes a board of yours when you change something')}>
      Example
    </span>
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
  {:else if keeper.status === 'waiting'}
    <span class="example">Saving…</span>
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

    /* the name needs all the room there is */
    .example {
      display: none;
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

  .example {
    flex: none;
    margin-right: 6px;
    color: var(--faint);
    font-size: 12.5px;
  }

  .failed {
    flex: none;
    height: 24px;
    margin: 0 4px;
    padding: 0 8px;
    border: 0;
    border-radius: 12px;
    background: color-mix(in srgb, var(--c-red) 18%, var(--surface));
    color: var(--c-red);
    font-size: 12.5px;
    font-weight: 500;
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
  }
</style>
