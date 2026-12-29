<!--
@component All boards, and beside them the examples. Covers the open board while it is shown.

- `page`: which of the two
-->
<script lang="ts">
  import Download from '@lucide/svelte/icons/download';
  import Folder from '@lucide/svelte/icons/folder';
  import Plus from '@lucide/svelte/icons/plus';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import Upload from '@lucide/svelte/icons/upload';
  import X from '@lucide/svelte/icons/x';
  import { onMount } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import { fade } from 'svelte/transition';
  import { MediaQuery } from 'svelte/reactivity';
  import { diskSync } from '../board/autosave';
  import { board } from '../board/current.svelte';
  import { showPage } from './actions';
  import { linkTo } from './address';
  import Boards from './Boards.svelte';
  import Button from './Button.svelte';
  import { run } from './commands';
  import Examples from './Examples.svelte';
  import IconButton from './IconButton.svelte';
  import SearchField from './SearchField.svelte';
  import { opened } from './stack';

  let { page }: { page: 'boards' | 'examples' } = $props();

  const narrow = new MediaQuery('max-width: 640px');
  const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');
  const PAGES = [
    { k: 'boards', name: 'Boards' },
    { k: 'examples', name: 'Examples' }
  ] as const;

  let self: HTMLElement;
  let list = $state<{ openFirst(): void }>();
  /** What one is looking for, on either page. */
  let query = $state('');

  function liftScale(_node: Element, { duration = 220 }: { duration?: number } = {}) {
    return {
      duration,
      easing: cubicOut,
      css: (t: number) => `opacity: ${t}; transform: translate3d(0, ${(1 - t) * 10}px, 0) scale(${0.986 + 0.014 * t});`
    };
  }

  onMount(() => {
    self.focus();
    return opened(close);
  });

  $effect(() => {
    void page;
    query = '';
    self.scrollTop = 0;
  });

  function close() {
    if (board.loaded) showPage(null);
  }
</script>

<div
  class="page"
  bind:this={self}
  role="dialog"
  aria-label={page === 'boards' ? 'All boards' : 'Examples'}
  tabindex="-1"
  transition:fade={{ duration: reducedMotion.current ? 0 : 180 }}
>
  <div class="inner" transition:liftScale={{ duration: reducedMotion.current ? 0 : 220 }}>
    <header>
      <nav>
        {#each PAGES as { k, name } (k)}
          <a href={linkTo({ k })} aria-current={page === k ? 'page' : undefined}>{name}</a>
        {/each}
      </nav>
      <div class="search">
        <SearchField
          bind:value={query}
          label={page === 'boards' ? 'Search boards by name' : 'Search examples'}
          onkeydown={(e) => e.key === 'Enter' && list?.openFirst()}
        />
      </div>
      {#if page === 'boards'}
        <div class="actions">
          {#if diskSync.canChooseFolder}
            <IconButton
              icon={Folder}
              label={diskSync.folder
                ? `Auto-save folder: ${diskSync.folder}`
                : 'Choose auto-save folder'}
              onclick={() => run('boards.saveFolder')}
            />
          {/if}
          <IconButton
            icon={Download}
            label="Export all boards"
            onclick={() => run('boards.export')}
          />
          {#if narrow.current}
            <IconButton icon={Upload} label="Import boards" onclick={() => run('board.import')} />
          {:else}
            <Button icon={Upload} onclick={() => run('board.import')}>Import</Button>
          {/if}
          <Button tone="strong" icon={Plus} onclick={() => run('board.new')}>New board</Button>
        </div>
      {/if}
      <div class="corner">
        <IconButton
          icon={SettingsIcon}
          label="Settings"
          keys="mod+,"
          onclick={() => run('settings')}
        />
        {#if board.loaded}
          <IconButton icon={X} label="Back to the board" keys="esc" onclick={close} />
        {/if}
      </div>
    </header>

    {#key page}
      <div class="content" in:fade={{ duration: reducedMotion.current ? 0 : 150 }}>
        {#if page === 'boards'}
          <Boards bind:this={list} {query} />
        {:else}
          <Examples bind:this={list} {query} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .page {
    position: fixed;
    inset: 0;
    z-index: 40;
    overflow-y: auto;
    outline: none;
    background: var(--surface);
    -webkit-overflow-scrolling: touch;
    /* a longer page must not push everything aside */
    scrollbar-gutter: stable;
  }

  .inner {
    max-width: 1240px;
    margin: 0 auto;
    padding: calc(28px + env(safe-area-inset-top)) calc(32px + env(safe-area-inset-right))
      calc(48px + env(safe-area-inset-bottom)) calc(32px + env(safe-area-inset-left));
  }

  header {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 16px;
    align-items: center;
    margin-bottom: 28px;
  }

  nav {
    display: flex;
    gap: 20px;
    align-items: center;
    font: 500 30px/1.2 var(--font-board);
  }

  nav a {
    border-radius: var(--r-s);
    color: var(--faint);
    text-decoration: none;
    transition: color var(--fast);
  }

  nav a[aria-current] {
    color: var(--ink);
  }

  @media (hover: hover) {
    nav a:not([aria-current]):hover {
      color: var(--muted);
    }
  }

  .search {
    display: flex;
    flex: 0 1 260px;
    min-width: 140px;
    margin-left: auto;
  }

  .actions,
  .corner {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .corner {
    gap: 2px;
    margin-right: -7px;
  }

  @media (max-width: 640px) {
    .inner {
      padding-right: 16px;
      padding-left: 16px;
    }

    header {
      gap: 14px 6px;
      margin-bottom: 22px;
    }

    /* the headings and the corner fill the first row, the rest goes below them */
    nav {
      flex: 1 0 calc(100% - 110px);
      gap: 16px;
      font-size: 27px;
    }

    .corner {
      order: 1;
    }

    .search {
      flex: 1 1 100px;
      order: 2;
      min-width: 0;
      margin: 0;
    }

    .actions {
      gap: 6px;
      order: 3;
    }
  }
</style>
