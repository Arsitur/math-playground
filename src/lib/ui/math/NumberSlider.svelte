<!--
  @component A thin slider next to a number that is a whole definition, with a play button. Its
  ends can be clicked to change how far it goes. Sizes follow the text it stands next to.
-->
<script lang="ts">
  import { atPlace, numberText, placeOnSlider, readNumber, sliderStep, type Range } from './numbers';
  import PlayButton from './PlayButton.svelte';

  interface Props {
    /** The name the number has: some names get steps of their own (`dx`, `n`). */
    name?: string;
    value: number;
    range: Range;
    playing: boolean;
    onplay: () => void;
    onrange: (range: Range) => void;
    /** Called while dragging, and once more with `done` at the end. */
    onchange: (value: number, done: boolean) => void;
  }
  let { name, value, range, playing, onplay, onrange, onchange }: Props = $props();

  let track: HTMLElement;
  let editing = $state<0 | 1 | null>(null);

  const place = $derived(placeOnSlider(value, range, name));

  /** Half of what is round about the thumb, in CSS pixels. */
  const THUMB = 9;
  /** The pointer's way over the track, from where the track was when it was pressed. */
  let way = { left: 0, width: 1 };
  let moved = false;

  function follow(e: PointerEvent, done: boolean) {
    onchange(atPlace((e.clientX - way.left) / way.width, range, name), done);
  }

  function press(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    track.setPointerCapture(e.pointerId);
    const { left, width } = track.getBoundingClientRect();
    // taken by its edge, the thumb does not jump under the pointer
    const off = e.clientX - (left + place * width);
    const held = Math.abs(off) <= THUMB;
    moved = false;
    way = { left: held ? left + off : left, width };
    if (!held) follow(e, false);
  }

  function move(e: PointerEvent) {
    if (!track.hasPointerCapture(e.pointerId)) return;
    moved = true;
    follow(e, false);
  }

  function release(e: PointerEvent) {
    if (!track.hasPointerCapture(e.pointerId)) return;
    // a click on the thumb changes nothing, not even to a rounder number
    if (moved && e.type === 'pointerup') follow(e, true);
    else onchange(value, true);
  }

  function key(e: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    const end = { Home: 0, End: 1 }[e.key];
    if (by === undefined && end === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const step = Math.abs(sliderStep(range, name) / (range[1] - range[0]));
    onchange(atPlace(end ?? place + by! * Math.max(step, 0.01), range, name), true);
  }

  function write(which: 0 | 1, text: string) {
    editing = null;
    const x = readNumber(text);
    const other = range[1 - which];
    if (!Number.isFinite(x) || x === other) return;
    const next: Range = which === 0 ? [x, other] : [other, x];
    onrange(next[0] < next[1] ? next : [next[1], next[0]]);
  }

  function start(input: HTMLInputElement) {
    input.focus({ preventScroll: true });
    input.select();
  }
</script>

{#snippet end(which: 0 | 1)}
  {#if editing === which}
    <input
      class="end"
      type="text"
      inputmode="decimal"
      aria-label={which === 0 ? 'Smallest value' : 'Largest value'}
      value={numberText(range[which])}
      {@attach start}
      onblur={(e) => write(which, e.currentTarget.value)}
      onkeydown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') editing = null;
      }}
    />
  {:else}
    <button
      type="button"
      class="end"
      aria-label={which === 0 ? 'Change the smallest value' : 'Change the largest value'}
      onclick={() => (editing = which)}>{numberText(range[which], 3)}</button
    >
  {/if}
{/snippet}

<span class="slider" data-grab>
  {@render end(0)}
  <span
    class="track"
    bind:this={track}
    role="slider"
    tabindex="0"
    aria-label={name ?? 'Value'}
    aria-valuemin={range[0]}
    aria-valuemax={range[1]}
    aria-valuenow={value}
    onpointerdown={press}
    onpointermove={move}
    onpointerup={release}
    onpointercancel={release}
    onkeydown={key}
  >
    <span class="rail"></span>
    <span class="thumb" style:left="{place * 100}%"></span>
  </span>
  {@render end(1)}
  <PlayButton {playing} onclick={onplay} />
</span>

<style>
  .slider {
    display: inline-flex;
    align-items: center;
    color: var(--muted);
    font-family: var(--font-board);
    font-size: 0.64em;
    line-height: 1;
    white-space: nowrap;
  }

  .end {
    display: inline-grid;
    height: 2.3em;
    padding: 0 0.45em;
    place-items: center;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: inherit;
    font: inherit;
  }

  button.end {
    min-width: 2em;
    cursor: text;
  }

  input.end {
    width: 4em;
    outline: 0;
    background: var(--raised);
    color: var(--ink);
    text-align: center;
  }

  @media (hover: hover) {
    button.end:hover {
      background: var(--raised);
      color: var(--ink);
    }
  }

  .track {
    position: relative;
    display: inline-block;
    width: 9em;
    height: 2.3em;
    outline: 0;
    cursor: ew-resize;
    touch-action: none;
  }

  .rail,
  .thumb {
    position: absolute;
    top: 50%;
    border-radius: 1em;
    translate: 0 -50%;
  }

  .rail {
    width: 100%;
    height: 0.12em;
    background: var(--line-strong);
  }

  .thumb {
    width: 0.8em;
    height: 0.8em;
    background: var(--muted);
    translate: -50% -50%;
    transition: background-color var(--fast);
  }

  .track:hover .thumb,
  .track:active .thumb {
    background: var(--ink);
  }

  .track:focus-visible .thumb {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  @media (pointer: coarse) {
    .track,
    .end {
      height: 3em;
    }

    .thumb {
      width: 1.3em;
      height: 1.3em;
    }
  }
</style>
