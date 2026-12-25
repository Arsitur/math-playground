<!--
  @component One living line of math: the formula, and to its right what the board says about it.

  At rest it is plain markup. Clicked, it turns into a field with the caret where the click was,
  and nothing moves. Every number in it can be dragged; a number that is a whole definition also
  gets a slider. Used by notes, planes and tables alike: whoever shows it keeps the source.
-->
<script lang="ts">
  import Shrink from '@lucide/svelte/icons/chevrons-down-up';
  import Dices from '@lucide/svelte/icons/dices';
  import { flushSync, onDestroy, untrack } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import type { Color } from '../../board/types';
  import { nameOf } from '../../math/format';
  import { parse } from '../../math/parse';
  import type { Reading, Sweep, Token } from '../../math/world-types';
  import { cssColor } from '../../theme/theme.svelte';
  import { tip } from '../tip.svelte';
  import Popover from '../Popover.svelte';
  import { answersOf } from './answer';
  import { keysHeight, type Caret, type Exit } from './field';
  import { gripAt } from './grip';
  import MathField from './MathField.svelte';
  import NumberSlider from './NumberSlider.svelte';
  import {
    decimalsNeeded,
    isNudge,
    rangeFor,
    roomFor,
    widthOf,
    type Range
  } from './numbers';
  import { ruler } from './measure.svelte';
  import { approach, bounce, Player } from './play';
  import PlayButton from './PlayButton.svelte';
  import { Pull } from './pull';
  import { questionIn } from './question';
  import ReadingView from './ReadingView.svelte';
  import { markup, type Mark } from './render';
  import { see } from './see.svelte';
  import { Steady } from './steady';
  import SweepView from './SweepView.svelte';
  import { touch } from './touch.svelte';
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
    /** How wide it can be together with its answer, in letters. As wide as it needs when left out. */
    width?: number;
    /** On a line of its own, or inside a sentence. */
    display?: boolean;
    /** Show what the board says about it: next to it, or under it where there is little room. */
    reading?: boolean | 'below';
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
    /** Offers the ways in which it can be looked at. Off where it is being looked at already. */
    offers?: boolean;
    /** Only the formula, with nothing beside it: where something else stands right next to it. */
    bare?: boolean;
    /** A number was clicked, not dragged. */
    ontap?: (e: PointerEvent) => void;
  }
  let {
    id,
    src,
    color = null,
    size,
    width,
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
    offers = true,
    bare = false,
    ontap
  }: Props = $props();

  let root = $state<HTMLElement>();
  let field = $state<ReturnType<typeof MathField>>();
  let editing = $state(false);
  let typing = $state(false);
  let over = $state(false);
  /** Pointed at. A finger cannot do that, so for it this is the line it has tapped into. */
  const near = $derived(editing ? touch.isLast && !typing : over);

  const steady = new Steady();
  const said = $derived.by(() => {
    const reading = steady.keep(live.read(id), basis, () => live.moving);
    if (reading.state !== 'incomplete' || editing) return reading;
    // the world says nothing about these, because most of them are still being written
    const parsed = parse(src);
    return parsed.ok ? reading : { ...reading, problem: { message: parsed.message } };
  });
  let complete: Reading | undefined;
  /**
   * What stands next to it. While somebody types `1/3+1/6`, there is an answer after every number
   * and none after every sign. It stays until the next one, so that it does not blink.
   */
  const shown = $derived.by(() => {
    if (said.state !== 'incomplete') complete = said;
    return editing && typing ? (complete ?? said) : said;
  });
  /** `2+3=` asks for the answer, also in the middle of a sentence. */
  const asked = $derived(questionIn(src) !== null);
  const part = $derived(said.parts.length === 1 ? said.parts[0] : undefined);

  /** Every line that this one is built on, the nearest first. */
  function* behind(): Generator<string> {
    const seen = new Set([id]);
    const next = [...live.sources(id)];
    for (let line = next.shift(); line !== undefined; line = next.shift()) {
      if (seen.has(line)) continue;
      seen.add(line);
      yield line;
      next.push(...live.sources(line));
    }
  }

  /** What a formula in this line depends on. Which numbers its names stand for makes no difference. */
  function basis(): string {
    const texts = [src];
    for (const line of behind()) {
      const { parts } = live.read(line);
      const isPlain = parts.every(({ kind }) => kind === 'number' || kind === 'running');
      texts.push(isPlain ? line : (onBoard(line)?.read() ?? ''));
    }
    return texts.join('\n');
  }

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
  /** Lines with sums and fractions need air between them. */
  const tall = $derived(/\\(d?frac|sum|prod|i?int|lim|begin)(?![a-zA-Z])/.test(src));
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

  /** Types this where the caret is, or at the end, as if it came from the keyboard. */
  export function type(text: string): void {
    goOn();
    field?.type(text);
  }

  /** Presses one key in it: a character, `Backspace`, `Delete` … */
  export function press(key: string): void {
    goOn();
    field?.press(key);
  }

  /** Starts writing at the end, or goes on where the caret is. */
  function goOn() {
    if (editing) field?.focus();
    else focus();
  }

  /** Reads the last word and closes what is still open, as leaving it does. */
  export function finish(): void {
    field?.finish();
  }

  /** Where the caret is on the screen, while it is being written in. */
  export function caretBox(): DOMRect | undefined {
    return field?.caretBox();
  }

  /** Room to keep between the line and the keys on the screen. */
  const ABOVE_KEYS = 28;

  function entered() {
    onfocus?.();
    // the caret is put in its place first, by where it was tapped
    queueMicrotask(() => {
      const keys = keysHeight();
      const box = keys > 0 && root?.closest('[data-object]') && field?.caretBox();
      const over = box ? box.bottom - (innerHeight - keys - ABOVE_KEYS) : 0;
      if (over > 0) board.camera.panBy(0, -over);
    });
  }

  function changed(latex: string) {
    typing = true;
    clearTimeout(idle);
    idle = setTimeout(() => (typing = false), PAUSE);
    onchange?.(latex);
  }

  /** Whatever comes next is not a key. */
  function typed() {
    clearTimeout(idle);
    typing = false;
  }

  function left() {
    // also happens because the field is being taken off the page, in the middle of an update
    untrack(() => {
      field?.finish();
      typed();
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
    const at = { x: e.clientX, y: e.clientY };
    // the board gets this press after us, and has to find the formula where it was pressed
    afterPress(() => root?.isConnected && focus(at));
  }

  /** Runs once everyone has seen the press that is on its way, but before anything else happens. */
  function afterPress(run: () => void) {
    const now = () => {
      clearTimeout(late);
      window.removeEventListener('pointerdown', now);
      run();
    };
    window.addEventListener('pointerdown', now);
    // somebody may keep it from getting that far
    const late = setTimeout(now);
  }

  // ——— dragging a number ———

  let drag: Pull | null = null;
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
    const owner = said.parts.find((p) => p.tune?.at[1] === token.at[1]);
    drag = new Pull(tuner, e.clientX, decimals, isNudge(owner?.name));
  }

  function pull(e: PointerEvent) {
    if (!drag) return;
    const holds = drag.move(e);
    dragging = drag.far;
    if (!holds) drag = null;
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
  let player = $state.raw<Player | null>(null);
  const below = $derived(reading === 'below');
  /** What the formula leaves for the answer. Nothing is said about a plain number. */
  const rest = $derived(
    width === undefined || below || tune ? width : width - ruler.sizeOf(src, 20).w / 20 - 0.9
  );
  /** Too little for more than a number. A longer answer goes under the formula then. */
  const narrow = $derived(rest !== undefined && !below && rest < 10);
  /** Under the line it is always there: rows must not get higher when a pointer passes by. */
  const slides = $derived(
    (tune !== undefined || drive !== undefined) && (below || over || active || editing)
  );

  const ends = $derived.by((): Range => {
    if (range) return range;
    const value = tune?.value ?? 0;
    // `dx=0` on the way to `dx=0.5` says nothing about how far it should go
    if (typing) remembered.delete(id);
    const known = remembered.get(id);
    // stays as it is while the number moves, and only makes room when it has to
    const fits = known && value >= known[0] && value <= known[1];
    if (known && (fits || dragging || player)) return known;
    const fresh = rangeFor(value, part?.name);
    remembered.set(id, fresh);
    return fresh;
  });

  /** How far the slider stands away, so that it stays in its place when the number gets longer. */
  const room = $derived.by(() => {
    if (!tune) return 0;
    const free = roomFor(ends, part?.name) - widthOf(src.slice(...gripAt(src, tune.at).at));
    // there is a gap before the slider that one more digit fits into
    return Math.max(-0.5, free);
  });

  let sliding: Tuner | null = null;

  function slide(value: number, done: boolean) {
    stop();
    typed();
    sliding ??= tune ? tunerFor(tune.line, tune.at) : null;
    sliding?.set(value, decimalsNeeded(value));
    if (!done) return;
    sliding?.end();
    sliding = null;
  }

  // ——— play ———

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
    typed();
    const shrinks = drive !== undefined || isNudge(part?.name);
    // played to the end already: start over from where it began
    const again = shrinks ? begun.get(moved.line) : undefined;
    const from = again?.end === tuner.value ? again.from : tuner.value;
    played = tuner;
    // the end of the slider is as small as it gets
    const near = drive ? 0 : Math.min(...ends.map(Math.abs));
    player = new Player(
      shrinks ? approach(from, drive?.to ?? 0, near) : bounce(from, ends, part?.name),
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

  const says = $derived(answersOf(said, { src }).length > 0);
  /** What a name that has no value here means in an idea that cannot be seen from here. */
  function elsewhere(name: string) {
    const found = live.elsewhere(id, name);
    const idea = found && board.get(found.idea);
    return found && { latex: found.latex, idea: idea?.type === 'idea' ? idea.title : '' };
  }
  const nudge = $derived(near && said.state === 'ok' ? nudgeOf(said) : undefined);
  /** One can look at what `x^2` is for every `x` before anybody has said what `x` is. */
  const makesSense = $derived(said.state === 'ok' || said.state === 'open');
  const ways = $derived(offers && near && !slides && makesSense ? see.ways(id) : []);
  const isRandom = $derived(said.parts.some((p) => p.random));
  const acts = $derived(near && !slides && (ways.length > 0 || !!nudge || isRandom));
  /** Otherwise the field would close, and take the button away before it is let go. */
  const keepFocus = (e: MouseEvent) => e.preventDefault();

  /** What a button brings up needs the room that the keys on the screen take. */
  function leaveKeys() {
    if (editing) (document.activeElement as HTMLElement | null)?.blur();
  }

  /** The nudge that a line depends on, however far back. */
  function nudgeOf({ parts }: Reading): string | undefined {
    if (!parts.some((p) => p.kind === 'expression' || p.kind === 'definition')) return undefined;
    for (const line of behind()) {
      const found = live.read(line).parts.find((p) => p.tune && isNudge(p.name));
      if (found) return found.name;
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

{#snippet answer()}
  <ReadingView
    reading={shown}
    typing={editing && typing}
    compact={!display}
    room={narrow ? width : rest}
    {asked}
    {src}
    {elsewhere}
    {onadd}
  />
{/snippet}

{#snippet tools()}
  {#if slides}
    {#if below}
      <span class="settings">{@render slider()}</span>
    {:else}
      <span class="beside" style:margin-left="{room}em">{@render slider()}</span>
    {/if}
  {:else if acts}
    <span class="beside">{@render actions()}</span>
  {/if}
{/snippet}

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
    {#each ways as { id: way, label, icon: Icon, show } (way)}
      <button
        type="button"
        onmousedown={keepFocus}
        onclick={() => {
          leaveKeys();
          show(id);
        }}
        {@attach tip(label)}
      >
        <Icon size="1.1em" strokeWidth={1.75} /><span class="hidden">{label}</span>
      </button>
    {/each}
    {#if nudge}
      <button
        type="button"
        onmousedown={keepFocus}
        onclick={() => {
          sweep = sweep ? null : live.sweep(id, nudge);
          leaveKeys();
        }}
        {@attach tip(`Shrink ${nameOf(nudge).text}`)}
      >
        <Shrink size="1.1em" strokeWidth={1.75} />
        <span class="hidden">Shrink {nameOf(nudge).text}</span>
      </button>
    {/if}
    {#if isRandom}
      <button type="button" onmousedown={keepFocus} onclick={() => live.roll()} {@attach tip('Roll again')}>
        <Dices size="1.1em" strokeWidth={1.75} /><span class="hidden">Roll again</span>
      </button>
    {/if}
  </span>
{/snippet}

<!-- the keyboard has its own way in: the field, and the owner's arrow keys -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  class={['line', { display, asked, below, dragging, editable, tall, narrow, writing: editing }]}
  bind:this={root}
  data-line={id}
  style:font-size={size ? `${size}px` : undefined}
  onpointerenter={() => (over = true)}
  onpointerleave={() => (over = false)}
  onpointermove={pull}
  onpointerup={release}
  onpointercancel={release}
>
  <span class={['formula', { empty: src === '' }]} style:color={tint} onpointerdown={down}>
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
        onfocus={entered}
        onblur={left}
      />
    {:else}
      {@html markup(src, display, marks)}
    {/if}
  </span>
  {#if below}
    <span class="under">{@render answer()}{@render tools()}</span>
  {:else if display}
    {#if reading && !bare}{@render answer()}{/if}
    {#if !bare}{@render tools()}{/if}
  {:else if reading && asked}
    {@render answer()}
  {/if}
  {#if !display && near && (slides || acts || (reading && !asked && says))}
    <!-- a sentence stays a sentence; what the board says about its formulas waits underneath -->
    <span class="peek" data-grab>
      <span class="floating">
        {#if reading && !asked}<ReadingView reading={said} {src} {elsewhere} {onadd} />{/if}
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

  .display.tall {
    margin-block: 0.15em;
  }

  .display.narrow {
    flex-wrap: wrap;
  }

  /* inside a sentence the answer stays close, like a word, and after an equals sign too */
  .line:not(.display),
  .line.asked {
    gap: 0 0.3em;
  }

  .editable .formula {
    cursor: text;
  }

  /* only an empty one: others can be narrower than this, and must not push the words after them */
  .editable .empty {
    min-width: 0.6em;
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

  /* on paper of its own: there may be a plane next to the line */
  .beside > :global(*) {
    border-radius: var(--r-s);
    background: var(--paper);
  }

  .below {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }

  .under {
    position: relative;
    display: inline-flex;
    align-items: baseline;
    max-width: 100%;
    white-space: normal;
  }

  .under > :global(.reading) {
    white-space: normal;
  }

  /* the first of its labels has room around it, to be hit more easily */
  .settings {
    display: inline-flex;
    margin-left: -0.3em;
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

  /* large enough for a finger, in a line that does not get higher */
  @media (pointer: coarse) {
    .acts button {
      width: 2.3em;
      height: 2.4em;
      margin-block: -0.4em;
    }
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
