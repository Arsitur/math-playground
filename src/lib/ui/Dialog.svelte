<!--
@component A window in the middle of the screen that has to be answered first. Open as long as it
exists. Escape, a click outside and the close button all call `onclose`.

- `title`: its heading, also its name for screen readers
- `width`: in pixels; on narrow screens it takes what there is
- `bare`: without heading and padding, for content that brings its own (`title` still names it)
-->
<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { onMount, type Snippet } from 'svelte';
  import IconButton from './IconButton.svelte';
  import { opened } from './stack';

  interface Props {
    title: string;
    width?: number;
    bare?: boolean;
    onclose: () => void;
    children: Snippet;
    /** Buttons at the bottom right, the main one last. */
    actions?: Snippet;
  }
  let { title, width = 420, bare = false, onclose, children, actions }: Props = $props();

  const FOCUSABLE =
    'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

  let dialog: HTMLDialogElement;
  let pressedOutside = false;

  /** Keeps Tab / Shift+Tab cycling through visible focusable controls inside this dialog. */
  function trapFocus(e: KeyboardEvent) {
    if (e.key !== 'Tab') return;
    if (e.target instanceof Element && e.target.closest('dialog[open]') !== dialog) return;
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) =>
        !el.closest('[hidden], [inert]') &&
        getComputedStyle(el).visibility !== 'hidden' &&
        (el.getClientRects().length > 0 || el.offsetParent !== null)
    );
    if (items.length === 0) {
      e.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || active === dialog || !dialog.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  /** Stays above a keyboard on the screen, which Safari lays over the page. */
  function fit() {
    const view = window.visualViewport;
    if (!view) return;
    const under = innerHeight - view.offsetTop - view.height;
    dialog.style.setProperty('--top', `${Math.max(0, view.offsetTop)}px`);
    dialog.style.setProperty('--under', `${Math.max(0, under)}px`);
    dialog.style.setProperty('--room', `${view.height}px`);
  }

  onMount(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    // it would pick the close button, which looks as if closing were the thing to do
    if (!dialog.querySelector('[autofocus]')) dialog.focus();
    fit();
    window.visualViewport?.addEventListener('resize', fit);
    const gone = opened(() => onclose());
    return () => {
      window.visualViewport?.removeEventListener('resize', fit);
      gone();
      dialog.close();
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  });

  const outside = (e: PointerEvent | MouseEvent) => e.target === dialog;
</script>

<dialog
  class="floating"
  bind:this={dialog}
  tabindex="-1"
  aria-label={title}
  style:width="min({width}px, calc(100vw - 32px))"
  onkeydown={trapFocus}
  oncancel={(e) => {
    e.preventDefault();
    onclose();
  }}
  onpointerdown={(e) => (pressedOutside = outside(e))}
  onclick={(e) => outside(e) && pressedOutside && onclose()}
>
  <div class={['body', { bare }]}>
    {#if !bare}
      <header>
        <h2>{title}</h2>
        <IconButton icon={X} label="Close" keys="esc" small onclick={onclose} />
      </header>
    {/if}
    {@render children()}
    {#if actions}
      <footer>{@render actions()}</footer>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    inset: var(--top, 0) 0 var(--under, 0);
    max-width: none;
    max-height: calc(var(--room, 100dvh) - 32px);
    margin: auto;
    padding: 0;
    overflow: hidden;
    color: var(--ink);
    animation: appear var(--fast);
  }

  dialog:focus {
    outline: none;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 0.42);
    animation: fade var(--fast);
  }

  .body {
    max-height: inherit;
    padding: 16px 20px 20px;
    overflow: auto;
  }

  .bare {
    padding: 0;
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 -8px 8px 0;
  }

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 20px;
  }

  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
