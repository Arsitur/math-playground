<!--
@component One thread between two things, in board units: its line, what stands at its ends, and
what is written on it. Follows both ends live.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../../board/current.svelte';
  import { overlaps } from '../../board/geometry';
  import type { Gesture } from '../../board/store.svelte';
  import type { ThreadObject } from '../../board/types';
  import { toldBy } from '../branch/told';
  import { piecesOf } from '../pieces';
  import Words from '../Words.svelte';
  import { curveOf } from './curves.svelte';
  import { forkOf, lineOf, pointOn, tipOf } from './path';

  interface Props {
    thread: ThreadObject;
    /** Somebody points at it or at one of its ends. */
    near: boolean;
    /** Somebody points at the thread itself. */
    lit: boolean;
  }
  let { thread, near, lit }: Props = $props();
  const { id } = $derived(thread);

  const coarse = new MediaQuery('pointer: coarse');

  const curve = $derived(curveOf(thread));
  const chosen = $derived(board.selection.includes(id));
  const writing = $derived(board.inside === id);
  const reachable = $derived(board.tool === 'select' && board.past === null);

  // from far away a line that is thinner than a pixel disappears
  const thick = $derived(Math.max(1.5, 1.1 / board.camera.rest));
  const large = $derived(Math.max(1, 0.75 / board.camera.rest));
  /** Easy to hit, however far away. */
  const reach = $derived((coarse.current ? 34 : 14) / board.camera.rest);

  const middle = $derived(curve && pointOn(curve, 0.5));
  /** Between two things that stand next to each other there is only so much room for words. */
  const wide = $derived.by(() => {
    if (!curve) return 0;
    const [s, t] = curve.sides;
    const across = (s === 'left' || s === 'right') && (t === 'left' || t === 'right') && s !== t;
    const room = across ? Math.abs(curve.to.x - curve.from.x) - 28 : 260;
    return Math.max(84, Math.min(260, room));
  });

  /** One end is selected, or something in it. */
  const asked = $derived(
    board.selection.some((selected) => {
      for (let at: string | null = selected; at !== null; at = board.get(at)?.idea ?? null) {
        if (at === thread.a || at === thread.b || at === id) return true;
      }
      return false;
    })
  );
  const inView = $derived.by(() => {
    const [a, b] = [board.get(thread.a), board.get(thread.b)];
    const { view } = board.camera;
    return !!a && !!b && overlaps(a, view) && overlaps(b, view);
  });
  const told = $derived(thread.kind === 'branch' && (asked || near) && inView ? toldBy(thread) : '');
  const isLink = $derived(thread.kind === 'link');
  const label = $derived(isLink ? thread.label : '');
  const readable = $derived(board.camera.rest > 0.3);

  // ——— writing on it ———

  let field = $state<HTMLInputElement>();
  /** Every letter goes to the board at once, but all of them are one step to undo. */
  let labelling: Gesture | null = null;

  $effect(() => {
    if (!writing) return;
    if (!isLink) {
      // nothing to write on this one
      untrack(() => board.leave());
      return;
    }
    if (!field) return;
    // the thread is a new object after every letter, which is no reason to start over
    const start = untrack(() => thread.label);
    const gesture = untrack(() => board.gesture('Write on a thread'));
    labelling = gesture;
    field.value = start;
    field.focus();
    field.select();
    return () => {
      const now = board.objects.get(id) as ThreadObject | undefined;
      const tidy = now?.label.trim();
      if (gesture.open && tidy !== undefined && tidy !== now?.label) gesture.update(id, { label: tidy });
      gesture.commit();
      labelling = null;
    };
  });

  function key(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'Escape') labelling?.cancel();
    else if (e.key !== 'Enter') return;
    board.leave();
    e.preventDefault();
    e.stopPropagation();
  }
</script>

{#if curve && middle}
  <svg
    class={['thread', thread.kind, { lit: lit || writing, chosen, reachable }]}
    aria-hidden="true"
    stroke-width={lit || chosen || writing ? thick * 1.4 : thick}
  >
    <path d={lineOf(curve)} />
    {#if thread.kind === 'link'}
      <path d={tipOf(curve, 11 * large)} />
    {:else if thread.kind === 'branch'}
      {const fork = $derived(forkOf(curve, 11 * large))}
      <path d={fork.line} />
      <circle cx={fork.end.x} cy={fork.end.y} r={2.2 * large} />
    {/if}
    {#if reachable}
      <path class="catch" d={lineOf(curve)} stroke-width={reach} data-idea-title={id} />
    {/if}
  </svg>
  {#if writing || (readable && (label || told))}
    <div
      class={['label', { lit: lit || chosen || writing, reachable }]}
      style:translate="{middle.x}px {middle.y}px"
    >
      <div class="words" data-idea-title={id} style:max-width={writing ? undefined : `${wide}px`}>
        {#if writing}
          <span class="grow" data-text={label}>
            <input
              bind:this={field}
              oninput={(e) => labelling?.update(id, { label: e.currentTarget.value })}
              onkeydown={key}
              onblur={() => writing && board.leave()}
              maxlength="80"
              size="1"
              aria-label="What this thread means"
              enterkeyhint="done"
              autocomplete="off"
              spellcheck="false"
            />
          </span>
        {:else if label}
          {label}
        {:else}
          <span class="told"><Words pieces={piecesOf(told)} /></span>
        {/if}
      </div>
    </div>
  {/if}
{/if}

<style>
  .thread {
    position: absolute;
    top: 0;
    left: 0;
    width: 1px;
    height: 1px;
    overflow: visible;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
    color: var(--faint);
    transition: color var(--fast);
  }

  .view {
    color: var(--line-strong);
    animation: appear var(--calm);
  }

  .lit {
    color: var(--ink);
  }

  .chosen {
    color: var(--accent);
  }

  circle {
    fill: currentColor;
    stroke: none;
  }

  .catch {
    stroke: transparent;
    cursor: pointer;
    pointer-events: stroke;
  }

  .label {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    color: var(--muted);
    font: 500 16px/1.25 var(--font-board);
    transition: color var(--fast);
  }

  .label.lit {
    color: var(--ink);
  }

  .words {
    position: absolute;
    width: max-content;
    padding: 1px 7px 2px;
    border-radius: var(--r-s);
    background: var(--paper);
    text-align: center;
    text-wrap: balance;
    transform: translate(-50%, -50%);
  }

  .reachable .words {
    cursor: pointer;
    pointer-events: auto;
  }

  .told {
    font-size: 15px;
    animation: appear var(--calm);
  }

  /* an input as wide as what is in it */
  .grow {
    display: inline-grid;
    min-width: 2.5em;
  }

  .grow::after {
    grid-area: 1 / 1;
    height: 0;
    visibility: hidden;
    white-space: pre;
    content: attr(data-text) ' ';
  }

  input {
    grid-area: 1 / 1;
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--ink);
    font: inherit;
    line-height: inherit;
    text-align: center;
  }

  @keyframes appear {
    from {
      opacity: 0;
    }
  }
</style>
