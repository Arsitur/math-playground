<!--
@component Everything that is written on number lines: what each line is, where the point is on it,
how long its step is, and by how much it was stretched on the way.
-->
<script lang="ts">
  import { nameLatex } from '../../math/parse';
  import { cssColor } from '../../theme/theme.svelte';
  import { numberText } from '../../ui/math/numbers';
  import { markup } from '../../ui/math/render';
  import { AIR, EDGE, type Strip } from './layout';
  import { wordsOver, type Word } from './over';
  import { changeLatex, closerText, digitsFor, factor, lengthOf, stretch } from './say';
  import type { Line, Scene } from './scene.svelte';
  import { between, type Span } from './way';

  let { scene }: { scene: Scene } = $props();

  const lines = $derived(scene.lines);
  const layout = $derived(scene.layout);
  const steps = $derived(scene.mode === 'neighbours');
  const lens = $derived(steps ? layout.lens : null);

  const inColor = ({ color }: Line, latex: string) => `\\textcolor{${cssColor(color)}}{${latex}}`;

  /** What a change of a line is called: `dh`, and `d(x²)` for one without a name of its own. */
  function change(line: Line): string | null {
    if (line.name !== null) return inColor(line, changeLatex(line.name));
    return lengthOf(line.says) <= 8 ? inColor(line, `d\\left(${line.says}\\right)`) : null;
  }

  // ——— what happens to a step ———

  /** From the line it is built on: how much longer the step became, and where that goes. */
  const stretches = $derived.by(() => {
    if (!steps) return [];
    const { steps: d, speeds, states } = scene;
    // between one that is there and one from before there is nothing to be said
    const isThere = (i: number, from: number) => i > 0 && states[i] === 'now' && states[from] === 'now';
    return lines.map(({ from }, i) => (isThere(i, from) ? stretch(d[i] / d[from], speeds[i] / speeds[from]) : null));
  });
  /** From the first line to the last, when there are others in between. */
  const whole = $derived.by(() => {
    const { way } = scene;
    if (!steps || way.length < 2 || way.some((i) => !stretches[i])) return null;
    const [last] = way;
    const [top, bottom] = [change(lines[last]), change(lines[0])];
    if (top === null) return null;
    const { text, goal } = stretch(scene.steps[last] / scene.steps[0], scene.speeds[last]);
    const ratio = (a: string | null, b: string | null) => `\\frac{${a}}{${b}}`;
    // more than three factors are too much to take in, and too wide
    const isShort = way.length <= 3 && way.every((i) => change(lines[i]) !== null);
    const ratios = way.map((i) => ratio(change(lines[i]), change(lines[lines[i].from])));
    return {
      name: ratio(top, bottom),
      ratios: isShort ? ratios.join('\\cdot ') : null,
      factors: isShort ? way.map((i) => factor(stretches[i]!.text)).join(' · ') : null,
      text,
      goal
    };
  });

  // ——— over the lines ———

  interface Says extends Omit<Word, 'w'> {
    key: string;
    name: string | null;
    text: string;
    /** That is how it was before something has changed. */
    isOld?: boolean;
  }

  /** How wide each of the words is. */
  let widths = $state<Record<string, number>>({});
  /** From where to where words are, over their line. */
  const HEIGHTS = [24, 8] as const;

  const digits = $derived(
    steps && lines.length > 1
      ? Math.max(...lines.slice(1).map((_, i) => digitsFor(scene.steps[i + 1] / scene.steps[0], scene.speeds[i + 1])))
      : 4
  );

  /** What passes the words over a line, when the lines are reached at these places. */
  function passing(i: number, places: readonly (readonly number[])[]): Span[] {
    const { ys } = layout;
    const [top, bottom] = HEIGHTS.map((up) => ys[i] - up);
    const all = lines.flatMap(({ from }, k) => {
      if (from < 0 || from >= i || k < i) return [];
      return places.map((xs) => between([xs[from], ys[from]], [xs[k], ys[k]], top, bottom));
    });
    return all.filter((span) => span !== null);
  }

  const words = $derived.by((): (Says & { left: number; y: number })[] => {
    const { axes, step, chosen, many, zoom } = scene;
    if (scene.mode === 'all' && chosen === null) return [];
    const at = chosen === null ? scene.here : many.map((us) => us[chosen]);
    const starts = at.map((u, i) => axes[i].x(u));
    const d = lines.map((_, i) => (i ? scene.steps[i] : step));
    const ends = starts.map((x, i) => x + d[i] * axes[i].k);

    return lines.flatMap((line, i) => {
      const { problems, states } = scene;
      if (problems[i] || states[i] === 'nothing' || !Number.isFinite(at[i])) return [];
      const placed = (all: Says[], { left, right }: Strip, places: readonly (readonly number[])[]) => {
        const sized = all.map((says) => ({ ...says, w: widths[says.key] ?? 40 + 7 * says.text.length }));
        const lefts = wordsOver(sized, passing(i, places), [left - AIR, right + AIR]);
        return all.map((says, k) => ({ ...says, left: lefts[k], y: layout.ys[i] }));
      };
      const { left, right } = axes[i];
      const x = Math.min(Math.max(starts[i], left), right);
      const back = steps && d[i] < 0;
      const value: Says = {
        key: `${line.id} value`,
        name: line.value && inColor(line, line.value),
        text: `${line.value ? '= ' : ''}${numberText(at[i], 5)}`,
        of: [x, x],
        side: back ? 1 : -1,
        isOld: states[i] === 'before'
      };
      if (!steps || !Number.isFinite(d[i])) return placed([value], layout.main, [starts]);
      const says: Says = {
        key: `${line.id} step`,
        name: change(line),
        text: `${change(line) ? '= ' : ''}${numberText(d[i], i ? digits : 4)}`,
        of: [x, x],
        side: 0
      };
      if (lens && zoom) {
        const { zero, k } = zoom;
        const away = d.map((u) => zero + u * k);
        const of: Span = [Math.min(zero, away[i]), Math.max(zero, away[i])];
        return [
          ...placed([value], layout.main, [starts]),
          ...placed([{ ...says, of }], lens, [d.map(() => zero), away])
        ];
      }
      const end = Math.min(Math.max(ends[i], left), right);
      const after: Says = { ...says, of: [end, end], side: back ? -1 : 1 };
      return placed(back ? [after, value] : [value, after], layout.main, [starts, ends]);
    });
  });

  const measure = (text: string) => (element: HTMLElement) => {
    const { offsetWidth: w } = element;
    if (w && scene.widths.get(text) !== w) scene.widths.set(text, w);
  };
</script>

{#each lines as line, i (line.id)}
  {const y = $derived(layout.ys[i])}
  <!-- measured apart from what is shown: that may be the shorter one -->
  {#each new Set([line.says, line.value ?? line.says]) as text (text)}
    <span
      class={['what', { off: scene.texts[i] !== text }]}
      style:right="calc(100% - {layout.column}px)"
      style:top="{y}px"
      style:color={cssColor(line.color)}
      {@attach measure(text)}>{@html markup(text, true)}</span
    >
  {/each}
  {#if scene.problems[i] || (scene.mode !== 'all' && scene.states[i] === 'now' && Number.isNaN(scene.here[i]))}
    <span class="quiet over" style:left="{layout.main.left - 10}px" style:top="{y}px">
      {scene.problems[i] ?? 'Not defined here.'}
    </span>
  {/if}
  {#if steps && i > 0 && stretches[i] && !scene.problems[i]}
    {const ratio = $derived(stretches[i])}
    {const top = $derived(change(line))}
    {const bottom = $derived(change(lines[line.from]))}
    <span class="ratio" style:--edge="{EDGE}px" style:top="{y - layout.gap / 2}px">
      {#if top && bottom}{@html markup(`\\frac{${top}}{${bottom}}`, true)}<span>&thinsp;=&thinsp;</span
        >{:else}<span>×&thinsp;</span>{/if}<span>{ratio?.text}</span>
      {#if ratio?.goal}<span class="goal">→&thinsp;{ratio.goal}</span>{/if}
    </span>
  {/if}
{/each}

{#each words as { key, name, text, left, y, isOld } (key)}
  <span class={['over', { old: isOld }]} style:left="{left}px" style:top="{y}px" bind:offsetWidth={widths[key]}>
    {#if name}{@html markup(name, false)}{/if}
    {text}
  </span>
{/each}

{#if whole}
  <span class="ratio" style:--edge="{EDGE}px" style:top="{layout.foot}px">
    {@html markup(whole.name, true)}
    {#if whole.ratios}<span>=</span>{@html markup(whole.ratios, true)}<span>= {whole.factors}</span>{/if}
    <span>= {whole.text}</span>
    {#if whole.goal}<span class="goal">→&thinsp;{whole.goal}</span>{/if}
  </span>
{/if}

{#if lens && scene.zoom && Number.isFinite(scene.zoom.k)}
  <span
    class="quiet closer"
    style:left="{(lens.left + lens.right) / 2}px"
    style:top="{(layout.ys.at(-1) ?? 0) + 15}px"
  >
    {closerText(scene.zoom.k / scene.axes[0].k)}
  </span>
{/if}

<style>
  span {
    white-space: nowrap;
  }

  .what,
  .ratio,
  .over,
  .closer {
    position: absolute;
    font-family: var(--font-board);
    line-height: 1.2;
    pointer-events: none;
  }

  .what {
    font-size: 17px;
    translate: 0 -50%;
  }

  .off {
    visibility: hidden;
  }

  .ratio {
    display: flex;
    align-items: center;
    gap: 0.28em;
    left: var(--edge);
    font-size: 16px;
    translate: 0 -50%;
  }

  .goal,
  .quiet {
    color: var(--muted);
  }

  .over {
    font-size: 16px;
    translate: 0 calc(-100% - 7px);
    /* readable on top of what comes down to the line */
    text-shadow:
      0 0 3px var(--paper),
      0 0 3px var(--paper),
      0 0 5px var(--paper);
  }

  .quiet {
    font-size: 14px;
  }

  .old {
    opacity: 0.4;
  }

  .closer {
    translate: -50% -50%;
  }
</style>
