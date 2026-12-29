<!--
@component Floats above what is selected: colour and size, what its kind brings along, copy,
order, delete. Never covers the selection as long as there is room elsewhere, and steps aside
while something moves. On a narrow screen what its kind brings along can be pushed sideways.
-->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy-plus';
  import More from '@lucide/svelte/icons/ellipsis';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { board } from '../board/current.svelte';
  import { boundsOf } from '../board/geometry';
  import { surface } from '../board/surface';
  import type { BoardObject, Box } from '../board/types';
  import { isTyping } from '../board/typing';
  import { findKind } from '../objects/registry';
  import { prefs } from '../theme/prefs.svelte';
  import {
    clampNoteSize,
    currentColor,
    NOTE_SIZE_MAX,
    NOTE_SIZE_MIN,
    NOTE_SIZES,
    pickColor,
    removeSelection,
    SIZES
  } from './actions';
  import ColorDots from './ColorDots.svelte';
  import { duplicate } from './clipboard';
  import { keysOf } from './commands';
  import IconButton from './IconButton.svelte';
  import Menu from './Menu.svelte';
  import Popover from './Popover.svelte';
  import { selectionItems } from './selection-items';
  import Segmented from './Segmented.svelte';
  import SizeDots from './SizeDots.svelte';
  import Slider from './Slider.svelte';
  import { tip } from './tip.svelte';

  /** Free space between the bar and what it belongs to. */
  const GAP = 14;
  /** On screens narrower than this, copying and deleting are only in the menu. */
  const NARROW = 560;

  let bar = $state<HTMLElement>();
  let width = $state(0);
  let height = $state(0);
  let dot = $state<HTMLElement>();
  let more = $state<HTMLElement>();
  let styling = $state(false);
  let menu = $state(false);

  const objects = $derived(
    board.selection
      .map((id) => board.get(id))
      .filter((o): o is BoardObject => o !== undefined && o.type !== 'thread')
  );
  const one = $derived(objects.length === 1 ? objects[0] : null);
  const Bar = $derived(one && findKind(one.type)?.bar);
  /** What they have in common when they are all of one kind. */
  const Many = $derived(
    objects.length > 1 && objects.every((o) => o.type === objects[0].type)
      ? findKind(objects[0].type)?.many
      : undefined
  );
  const tight = $derived((Bar || Many) && board.camera.screen.w < NARROW);
  const color = $derived(objects.some((o) => 'color' in o) ? currentColor() : undefined);

  /** Which sizes can be chosen: all selected things have to be of one sort. */
  const sizes = $derived.by(() => {
    const sorts = new Set(objects.map((o) => (o.type === 'ink' ? o.pen : o.type)));
    if (sorts.size !== 1) return null;
    const [sort] = sorts;
    return sort === 'pen' || sort === 'marker' || sort === 'shape' || sort === 'note' ? sort : null;
  });
  const size = $derived.by(() => {
    const all = new Set(objects.map((o) => ('size' in o ? o.size : 0)));
    return all.size === 1 ? [...all][0] : null;
  });

  function setSize(size: number, joins = false) {
    const next = sizes === 'note' ? clampNoteSize(size) : size;
    const gesture = board.gesture('Change size', joins ? { joins: 'size' } : undefined);
    for (const o of objects) if ('size' in o) gesture.update(o.id, { size: next });
    gesture.commit();
  }

  const box = $derived(boundsOf(objects));
  const still = $derived(!board.camera.moving && board.past === null);
  /**
   * Step aside only while the user is *actively* typing, then glide quietly back after an idle
   * pause (`prefs.toolbarIdleMs`). Never flash off on focusin / click when opening a note.
   */
  let activelyTyping = $state(false);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const stopTypingSoon = () => {
    clearTimeout(idleTimer);
    if (prefs.toolbarIdleMs <= 0) {
      activelyTyping = false;
      return;
    }
    activelyTyping = true;
    idleTimer = setTimeout(() => {
      activelyTyping = false;
    }, prefs.toolbarIdleMs);
  };

  const revealBar = () => {
    clearTimeout(idleTimer);
    activelyTyping = false;
  };

  const onTypingKey = (e: KeyboardEvent) => {
    if (board.inside === null || !isTyping(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (
      e.key.length === 1 ||
      e.key === 'Backspace' ||
      e.key === 'Delete' ||
      e.key === 'Enter'
    ) {
      stopTypingSoon();
    }
  };

  const onTypingInput = (e: Event) => {
    if (board.inside === null || !isTyping(e.target)) return;
    stopTypingSoon();
  };

  const onSelection = () => {
    const words = getSelection();
    if (words && !words.isCollapsed) revealBar();
  };

  // Opening or switching to a note starts with the toolbar calmly visible (zero flash).
  $effect(() => {
    void board.inside;
    revealBar();
    return () => clearTimeout(idleTimer);
  });

  const shown = $derived(
    box !== null &&
      still &&
      (board.tool === 'select' || board.tool === 'hand') &&
      !(board.inside !== null && activelyTyping && !styling && !menu)
  );

  const place = $derived.by(() => {
    if (!box) return { x: 0, y: 0 };
    const { w, h } = board.camera.screen;
    const s: Box = board.camera.boxToScreen(box);
    // titles of ideas stand above their frame
    const above = objects.some((o) => o.type === 'idea') ? 30 * Math.max(1, board.camera.z) : 0;
    const low = 70;
    const high = h - 78;
    const top = s.y - above - GAP - height;
    const under = s.y + s.h + GAP;
    // no room above and below: on it, at the top, and at the far end from a title
    const on = top < low && under + height > high;
    const y = Math.min(top < low && !on ? under : Math.max(top, low), high - height);
    const middle = on && above > 0 ? s.x + s.w - width : s.x + s.w / 2 - width / 2;
    const x = Math.min(Math.max(middle, 12), Math.max(w - width - 12, 12));
    return { x: Math.round(x), y: Math.round(y) };
  });

  $effect(() => {
    if (shown) return;
    styling = false;
    menu = false;
  });

  const visible = $derived(shown && !surface()?.dragging);
</script>

<svelte:document
  onselectionchange={onSelection}
  onkeydown={onTypingKey}
  oninput={onTypingInput}
/>

{#if box}
  <div
    class={['bar floating', { hidden: !visible }]}
    bind:this={bar}
    bind:offsetWidth={width}
    bind:offsetHeight={height}
    role="toolbar"
    aria-label="Selection"
    inert={!visible}
    style:translate="{place.x}px {place.y}px"
  >
    {#if color !== undefined}
      <button
        type="button"
        class="style"
        bind:this={dot}
        aria-label={sizes ? 'Colour and size' : 'Colour'}
        aria-haspopup="dialog"
        aria-expanded={styling}
        onclick={() => (styling = !styling)}
        onmousedown={(e) => e.preventDefault()}
        {@attach tip(sizes ? 'Colour and size' : 'Colour')}
      >
        <span class={['dot', { mixed: color === null }]} style:--dot="var(--c-{color ?? 'gray'})"
        ></span>
      </button>
    {/if}
    {#if one && Bar}
      <div class="own">
        {#key one.id}
          <svelte:boundary onerror={(error) => console.error(error)}><Bar object={one} /></svelte:boundary>
        {/key}
      </div>
    {/if}
    {#if Many}
      <div class="own">
        <svelte:boundary onerror={(error) => console.error(error)}><Many {objects} /></svelte:boundary>
      </div>
    {/if}
    {#if color !== undefined || Bar || Many}<span class="line"></span>{/if}
    {#if !tight}
      <IconButton icon={Copy} label="Duplicate" keys={keysOf('duplicate')} onclick={duplicate} />
      <IconButton
        icon={Trash}
        label="Delete"
        keys={keysOf('delete')}
        danger
        onclick={removeSelection}
      />
    {/if}
    <span bind:this={more}>
      <IconButton icon={More} label="More" expanded={menu} onclick={() => (menu = !menu)} />
    </span>
  </div>

  {#if styling && dot && shown}
    <Popover
      anchor={dot}
      side="top"
      label={sizes ? 'Colour and size' : 'Colour'}
      onclose={() => (styling = false)}
    >
      <div class="choices">
        <ColorDots wrap value={color ?? null} onpick={pickColor} />
        {#if sizes === 'note'}
          <Segmented
            label="Size"
            value={size}
            options={NOTE_SIZES.map(({ size, label }) => ({ value: size, label }))}
            onchange={(v) => setSize(v)}
          />
          <div class="note-custom-size">
            <Slider
              label="Custom"
              value={Math.min(160, Math.max(NOTE_SIZE_MIN, size ?? 22))}
              min={NOTE_SIZE_MIN}
              max={160}
              step={1}
              show={() => ''}
              onchange={(v, done) => setSize(v, !done)}
            />
            <input
              class="custom-num"
              type="text"
              inputmode="numeric"
              aria-label="Custom text size ({NOTE_SIZE_MIN}–{NOTE_SIZE_MAX})"
              value={size === null ? '' : Math.round(size)}
              placeholder="—"
              onchange={(e) => {
                const raw = e.currentTarget.value.trim();
                const n = Number(raw);
                if (raw && Number.isFinite(n) && n > 0) {
                  setSize(n);
                  e.currentTarget.value = String(Math.round(clampNoteSize(n)));
                } else {
                  e.currentTarget.value = size === null ? '' : String(Math.round(size));
                }
              }}
              onkeydown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </div>
        {:else if sizes}
          <SizeDots sizes={SIZES[sizes]} value={size} onpick={setSize} />
        {/if}
      </div>
    </Popover>
  {/if}

  {#if menu && more && shown}
    <Menu
      items={selectionItems()}
      anchor={more}
      align="end"
      label="Selection"
      onclose={() => (menu = false)}
    />
  {/if}
{/if}

<style>
  .bar {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 15;
    display: flex;
    align-items: center;
    max-width: calc(100vw - 24px);
    padding: 4px;
    transition: opacity var(--fast);
  }

  .hidden {
    opacity: 0;
    pointer-events: none;
  }

  .style {
    display: grid;
    flex: none;
    width: 32px;
    height: 32px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-m);
    background: none;
  }

  @media (hover: hover) {
    .style:hover {
      background: var(--raised);
    }
  }

  .dot {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: inset 0 0 0 1px rgb(128 128 128 / 0.25);
  }

  .mixed {
    background: conic-gradient(
      var(--c-blue) 0 25%,
      var(--c-green) 0 50%,
      var(--c-yellow) 0 75%,
      var(--c-red) 0
    );
  }

  .own {
    display: flex;
    min-width: 0;
    align-items: center;
    overflow-x: auto;
    scrollbar-width: none;
    overscroll-behavior: contain;
  }

  .line {
    flex: none;
    width: 1px;
    height: 18px;
    margin: 0 4px;
    background: var(--line);
  }

  .choices {
    display: grid;
    gap: 6px;
    justify-items: center;
    padding: 2px 4px;
  }

  .note-custom-size {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 6px;
  }

  .note-custom-size :global(label) {
    flex: 1;
    min-width: 0;
  }

  .note-custom-size :global(output) {
    display: none;
  }

  .custom-num {
    width: 44px;
    height: 26px;
    padding: 0 4px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-s);
    background: var(--raised);
    color: var(--ink);
    font: 500 12px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .custom-num:focus {
    outline: 1.5px solid var(--accent);
    outline-offset: 0;
  }

  @media (pointer: coarse) {
    .custom-num {
      min-width: 52px;
      min-height: 40px;
      font-size: 16px;
    }
  }

  :focus-visible {
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    .style {
      width: 44px;
      height: 44px;
    }

    .dot {
      width: 20px;
      height: 20px;
    }
  }
</style>
