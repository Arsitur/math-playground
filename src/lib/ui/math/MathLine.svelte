<!--
  @component One living line of math: the formula, and to its right what the board says about it.

  At rest it is plain markup. Clicked, it turns into a field with the caret where the click was,
  and nothing moves. Every number in it can be dragged; a number that is a whole definition also
  gets a slider. Used by notes, planes and tables alike: whoever shows it keeps the source.
-->
<script lang="ts">
  import Eye from '@lucide/svelte/icons/eye';
  import Shrink from '@lucide/svelte/icons/chevrons-down-up';
  import { flushSync, onDestroy, untrack } from 'svelte';
  import { live } from '../../board/current.svelte';
  import type { Color } from '../../board/types';
  import type { Reading, Sweep, Token } from '../../math/world-types';
  import { cssColor } from '../../theme/theme.svelte';
  import { tip } from '../tip.svelte';
  import Popover from '../Popover.svelte';
  import { answersOf } from './answer';
  import type { Caret, Exit } from './field';
  import { gripAt } from './grip';
  import MathField from './MathField.svelte';
  import NumberSlider from './NumberSlider.svelte';
  import { decimalsNeeded, isNudge, rangeFor, type Range } from './numbers';
  import { approach, bounce, Player } from './play';
  import PlayButton from './PlayButton.svelte';
  import ReadingView from './ReadingView.svelte';
  import { markup, type Mark } from './render';
  import { see } from './see.svelte';
  import SweepView from './SweepView.svelte';
  import { onBoard, Tuner, type Source } from './tuning';

  interface Props {
    /** The id of the line, to ask the board about it. */
    id: string;
    /** LaTeX. */
    src: string;
    /** Given by the person. A definition passes it on to everything that uses the name. */
    color?: Color | null;
    /** Font size in board units. Follows the text around it when left out. */
    size?: number;
    /** On a line of its own, or inside a sentence. */
    display?: boolean;
    /** Show what the board says about it. */
    reading?: boolean;
    /** A click starts writing in it. Off where something else decides that. */
    editable?: boolean;
    /** What it is in is selected: shows the slider without hovering. */
    active?: boolean;
    /** Ends of the slider, when the person has chosen them. */
    range?: Range | null;
    onrange?: (range: Range) => void;
    onchange?: (latex: string) => void;
    onenter?: (atStart: boolean) => void;
    onexit?: (way: Exit, x: number) => void;
    ondeleteempty?: () => void;
    /** More lines were pasted. */
    onlines?: (rest: string[]) => void;
    onselectmore?: () => void;
    onundo?: () => void;
    onredo?: () => void;
    /** Writing starts and ends. */
    onfocus?: () => void;
    onblur?: () => void;
    /** Adds a line above this one: the board offers to give a name a value. */
    onadd?: (latex: string) => void;
    /** "See it". Without it, whatever is in `see.it` is used. */
    onsee?: (line: string, from: Element) => void;
    /** A number was clicked, not dragged. */
    ontap?: (e: PointerEvent) => void;
  }
  let {
    id,
    src,
    color = null,
    size,
    display = true,
    reading = true,
    editable = true,
    active = false,
    range = null,
    onrange,
    onchange,
    onenter,
    onexit,
    ondeleteempty,
    onlines,
    onselectmore,
    onundo,
    onredo,
    onfocus,
    onblur,
    onadd,
    onsee,
    ontap
  }: Props = $props();

  let root = $state<HTMLElement>();
  let field = $state<ReturnType<typeof MathField>>();
  let editing = $state(false);
  let typing = $state(false);
  let over = $state(false);

  const said = $derived(live.read(id));
  /** `2+3=` asks for the answer, also in the middle of a sentence. */
  const asked = $derived(/=\s*$/.test(src));
  const part = $derived(said.parts.length === 1 ? said.parts[0] : undefined);

  // ——— at rest ———

  /** Numbers that can be taken hold of, in reading order. */
  const numbers = $derived(live.tokens(id).filter((t) => t.k === 'number' && fits(t, src)));
  const marks = $derived.by((): Mark[] => {
    const names = live.tokens(id).filter((t) => t.k === 'name' && t.color && fits(t, src));
    return [
      ...names.map((t) => ({ at: t.at, color: cssColor(t.color as Color) })),
      ...numbers.map((t, i) => ({ at: t.at, id: String(i) }))
    ];
  });
  /** What the person coloured is a name when it defines one, and the whole formula otherwise. */
  const tint = $derived(color && color !== 'ink' && !part?.name ? cssColor(color) : undefined);

  /** For a moment after a change, tokens can still be about the source before it. */
  function fits(token: Token, latex: string): boolean {
    const text = latex.slice(...token.at);
    if (token.k === 'name') return /^[\\\p{L}]/u.test(text);
    return Math.abs(Number(text)) === Math.abs(token.value ?? NaN);
  }

  // ——— writing ———

  let idle: ReturnType<typeof setTimeout> | undefined;
  /** How long after the last key a mistake may be called one (ms). */
  const PAUSE = 1600;

  /** Starts writing. With a point, the caret goes there. */
  export function focus(at: Caret = 'end'): void {
    if (!editing) flushSync(() => (editing = true));
    field?.focus(at);
  }

  /** Types this into the line, as if it came from the keyboard. */
  export function type(text: string): void {
    focus();
    field?.type(text);
  }

  /** Presses one key in it: a character, `Backspace`, `Delete` … */
  export function press(key: string): void {
    focus();
    field?.press(key);
  }

  /** Reads the last word and closes what is still open, as leaving it does. */
  export function finish(): void {
    field?.finish();
  }

  /** Where the caret is on the screen, while it is being written in. */
  export function caretBox(): DOMRect | undefined {
    return field?.caretBox();
  }

  function changed(latex: string) {
    typing = true;
    clearTimeout(idle);
    idle = setTimeout(() => (typing = false), PAUSE);
    onchange?.(latex);
  }

  function left() {
    // also happens because the field is being taken off the page, in the middle of an update
    untrack(() => {
      field?.finish();
      clearTimeout(idle);
      typing = false;
      editing = false;
      onblur?.();
    });
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || editing) return;
    const mark = (e.target as Element).closest<HTMLElement>('[data-mark]')?.dataset.mark;
    if (mark !== undefined && numbers[Number(mark)]) return hold(e, numbers[Number(mark)]);
    if (!editable) return;
    e.preventDefault();
    focus({ x: e.clientX, y: e.clientY });
  }

  // ——— dragging a number ———

  /** How far the pointer goes for one step, in CSS pixels. */
  const PER_STEP = 6;
  const SLOP = 3;

  let drag: { tuner: Tuner; x: number; far: boolean; exact: number; decimals: number } | null = null;
  let dragging = $state(false);

  /** Takes hold of a number in this line, or in another one that this line is about. */
  function tunerFor(line: string, at: Token['at']): Tuner | null {
    const source = onBoard(line) ?? (line === id ? own : null);
    const latex = source?.read();
    return source && latex !== undefined ? new Tuner(latex, gripAt(latex, at), source) : null;
  }
  /** For a line that is not on the board. */
  const own: Source = {
    read: () => src,
    write: (latex) => flushSync(() => onchange?.(latex)),
    commit: () => {}
  };

  function hold(e: PointerEvent, token: Token) {
    const tuner = tunerFor(id, token.at);
    if (!tuner) return;
    e.preventDefault();
    stop();
    root?.setPointerCapture(e.pointerId);
    const { decimals } = gripAt(src, token.at);
    drag = { tuner, x: e.clientX, far: false, exact: tuner.value, decimals };
  }

  function pull(e: PointerEvent) {
    if (!drag) return;
    const by = e.clientX - drag.x;
    if (!drag.far && Math.abs(by) < SLOP) return;
    drag.far = true;
    dragging = true;
    drag.x = e.clientX;
    const finer = e.shiftKey ? 1 : 0;
    const factor = e.shiftKey ? 0.1 : e.ctrlKey || e.metaKey ? 10 : 1;
    drag.exact += (by / PER_STEP) * factor * 10 ** -drag.decimals;
    if (!drag.tuner.set(drag.exact, drag.decimals + finer)) drag = null;
  }

  function release(e: PointerEvent) {
    dragging = false;
    if (!drag) return;
    const { far, tuner } = drag;
    drag = null;
    tuner.end();
    if (far || e.type === 'pointercancel') return;
    if (editable) focus({ x: e.clientX, y: e.clientY });
    else ontap?.(e);
  }

  // ——— the slider ———

  /** The number, when it is all there is to the line. */
  const tune = $derived(part?.tune && fits({ ...part.tune, k: 'number' }, src) ? part.tune : undefined);
  const drive = $derived(part?.drive);
  const slides = $derived((tune !== undefined || drive !== undefined) && (over || active || editing));

  const ends = $derived.by((): Range => {
    if (range) return range;
    const value = tune?.value ?? 0;
    const known = remembered.get(id);
    // stays where it is while the number moves, and only makes room when it has to
    if (known && value >= known[0] && value <= known[1]) return known;
    const fresh = rangeFor(value, part?.name);
    remembered.set(id, fresh);
    return fresh;
  });

  let sliding: Tuner | null = null;

  function slide(value: number, done: boolean) {
    stop();
    sliding ??= tune ? tunerFor(tune.line, tune.at) : null;
    sliding?.set(value, decimalsNeeded(value));
    if (!done) return;
    sliding?.end();
    sliding = null;
  }

  // ——— play ———

  let player = $state.raw<Player | null>(null);
  let played: Tuner | null = null;

  function toggle() {
    if (player) stop();
    else start();
  }

  function start() {
    // a line like `dx -> 0` moves a number that is written somewhere else
    const moved = drive
      ? live.read(drive.line).parts.find((p) => p.tune && p.name === drive.name)?.tune
      : tune;
    const tuner = moved ? tunerFor(moved.line, moved.at) : null;
    if (!moved || !tuner) return;
    const shrinks = drive !== undefined || isNudge(part?.name);
    // played to the end already: start over from where it began
    const again = shrinks ? begun.get(moved.line) : undefined;
    const from = again?.end === tuner.value ? again.from : tuner.value;
    played = tuner;
    player = new Player(
      shrinks ? approach(from, drive?.to ?? 0) : bounce(from, ends, part?.name),
      (value) => tuner.set(value, decimalsNeeded(value)),
      () => {
        if (shrinks) begun.set(moved.line, { from, end: tuner.value });
        stop();
      }
    );
  }

  function stop() {
    player?.stop();
    player = null;
    played?.end();
    played = null;
  }

  // ——— what else can be done with it ———

  const says = $derived(answersOf(said).length > 0);
  const show = $derived(onsee ?? see.it);
  const nudge = $derived(over && !editing && said.state === 'ok' ? nudgeOf(said) : undefined);
  const acts = $derived(over && !editing && !slides && said.state === 'ok' && !!(show || nudge));

  /** The nudge that a line depends on, however far back. */
  function nudgeOf({ parts }: Reading): string | undefined {
    if (!parts.some((p) => p.kind === 'expression' || p.kind === 'definition')) return undefined;
    const seen = new Set<string>();
    let next = live.sources(id);
    for (let depth = 0; depth < 6 && next.length > 0; depth++) {
      const further: string[] = [];
      for (const line of next) {
        if (seen.has(line)) continue;
        seen.add(line);
        const found = live.read(line).parts.find((p) => p.tune && isNudge(p.name));
        if (found) return found.name;
        further.push(...live.sources(line));
      }
      next = further;
    }
    return undefined;
  }

  let sweep = $state.raw<Sweep | null>(null);

  onDestroy(() => {
    stop();
    drag?.tuner.end();
    sliding?.end();
    clearTimeout(idle);
  });
</script>

<script lang="ts" module>
  /** Where sliders run that nobody has set, so that they do not move with the number. */
  const remembered = new Map<string, Range>();
  /** Where a nudge that has been played to its end came from. */
  const begun = new Map<string, { from: number; end: number }>();
</script>

{#snippet slider()}
  {#if tune}
    <NumberSlider
      name={part?.name}
      value={tune.value}
      range={ends}
      playing={player !== null}
      onplay={toggle}
      onrange={(r) => {
        remembered.set(id, r);
        onrange?.(r);
      }}
      onchange={slide}
    />
  {:else}
    <span class="play" data-grab><PlayButton playing={player !== null} onclick={toggle} /></span>
  {/if}
{/snippet}

{#snippet actions()}
  <span class="acts" data-grab>
    {#if show}
      <button type="button" onclick={() => root && show(id, root)} {@attach tip('See it')}>
        <Eye size="1.1em" strokeWidth={1.75} /><span class="hidden">See it</span>
      </button>
    {/if}
    {#if nudge}
      <button
        type="button"
        onclick={() => (sweep = sweep ? null : live.sweep(id, nudge))}
        {@attach tip(`Shrink ${nudge}`)}
      >
        <Shrink size="1.1em" strokeWidth={1.75} /><span class="hidden">Shrink {nudge}</span>
      </button>
    {/if}
  </span>
{/snippet}

<!-- the keyboard has its own way in: the field, and the owner's arrow keys -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  class={['line', { display, dragging, editable, writing: editing }]}
  bind:this={root}
  data-line={id}
  style:font-size={size ? `${size}px` : undefined}
  onpointerenter={() => (over = true)}
  onpointerleave={() => (over = false)}
  onpointermove={pull}
  onpointerup={release}
  onpointercancel={release}
>
  <span class="formula" style:color={tint} onpointerdown={down}>
    {#if editing}
      <MathField
        bind:this={field}
        value={src}
        {display}
        onchange={changed}
        {onenter}
        {onexit}
        {ondeleteempty}
        {onlines}
        {onselectmore}
        {onundo}
        {onredo}
        {onfocus}
        onblur={left}
      />
    {:else}
      {@html markup(src, display, marks)}
    {/if}
  </span>
  {#if reading && (display || asked)}
    <ReadingView
      reading={said}
      typing={editing && typing}
      compact={!display}
      {asked}
      {onadd}
    />
  {/if}
  {#if display}
    {#if slides}
      <span class="beside">{@render slider()}</span>
    {:else if acts}
      <span class="beside">{@render actions()}</span>
    {/if}
  {:else if over && !editing && (slides || acts || (reading && !asked && says))}
    <!-- a sentence stays a sentence; what the board says about its formulas waits underneath -->
    <span class="peek" data-grab>
      <span class="floating">
        {#if reading && !asked}<ReadingView reading={said} {onadd} />{/if}
        {#if slides}{@render slider()}{:else if acts}{@render actions()}{/if}
      </span>
    </span>
  {/if}
  {#if sweep && root}
    <span class="apart" data-grab>
      <Popover anchor={root} label="As the nudge shrinks" onclose={() => (sweep = null)}>
        <SweepView {sweep} />
      </Popover>
    </span>
  {/if}
</span>

<style>
  .line {
    position: relative;
    display: inline-flex;
    align-items: baseline;
    gap: 0 0.9em;
    white-space: nowrap;
  }

  /* inside a sentence the answer stays close, like a word */
  .line:not(.display) {
    gap: 0 0.3em;
  }

  .editable .formula {
    min-width: 0.6em;
    cursor: text;
  }

  .line :global([data-mark]) {
    border-radius: 2px;
    cursor: ew-resize;
    /* sideways changes the number, up and down still scrolls a panel */
    touch-action: pan-y;
    transition: box-shadow var(--fast);
  }

  @media (pointer: coarse) {
    .line :global([data-mark]) {
      position: relative;
    }

    .line :global([data-mark]::after) {
      position: absolute;
      inset: -10px -6px;
      content: '';
    }
  }

  @media (hover: hover) {
    .line :global([data-mark]:hover) {
      box-shadow: 0 0.12em 0 -0.05em var(--faint);
    }
  }

  .dragging,
  .dragging :global(*) {
    cursor: ew-resize !important;
  }

  .beside {
    position: absolute;
    top: 50%;
    left: 100%;
    z-index: 1;
    display: inline-flex;
    padding-left: 0.6em;
    translate: 0 -50%;
    animation: appear var(--fast);
  }

  @keyframes appear {
    from {
      opacity: 0;
    }
  }

  .play {
    font-size: 0.64em;
  }

  /* starts right under the formula, so that the pointer can go over to it */
  .peek {
    position: absolute;
    top: 100%;
    left: -0.5em;
    z-index: 2;
    padding-top: 0.2em;
    color: var(--ink);
    font-style: normal;
    font-weight: normal;
    /* not for a pointer that only passes by */
    animation: appear var(--fast) 180ms both;
  }

  .peek .floating {
    display: flex;
    align-items: center;
    gap: 0.5em;
    padding: 0.15em 0.6em;
    border-radius: var(--r-m);
  }

  .acts {
    display: inline-flex;
  }

  .acts button {
    display: grid;
    width: 1.6em;
    height: 1.6em;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: var(--muted);
    font-size: 0.82em;
  }

  .acts button:hover {
    background: var(--raised);
    color: var(--ink);
  }

  .hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .apart {
    display: contents;
  }
</style>
