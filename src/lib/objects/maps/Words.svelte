<!--
@component Everything that is written on number lines: what each line is, where the point is on it,
how long its step is, and by how much it was stretched on the way.
-->
<script lang="ts">
  import { nameLatex } from '../../math/parse';
  import { cssColor } from '../../theme/theme.svelte';
  import { numberText } from '../../ui/math/numbers';
  import { markup } from '../../ui/math/render';
  import { AIR, beside, EDGE, packed, type Strip, type Tag } from './layout';
  import { changeLatex, closerText, digitsFor, factor, lengthOf, stretch } from './say';
  import type { Line, Scene } from './scene.svelte';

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
    const { steps: d, speeds } = scene;
    return lines.map(({ from }, i) => (i ? stretch(d[i] / d[from], speeds[i] / speeds[from]) : null));
  });
  /** From the first line to the last, when there are others in between. */
  const whole = $derived.by(() => {
    const { way } = scene;
    if (!steps || way.length < 2) return null;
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

  interface Word {
    key: string;
    name: string | null;
    text: string;
    x: number;
    y: number;
    side: Tag['side'];
  }

  /** How wide each of the words is. */
  let widths = $state<Record<string, number>>({});

  const digits = $derived(
    steps && lines.length > 1
      ? Math.max(...lines.slice(1).map((_, i) => digitsFor(scene.steps[i + 1] / scene.steps[0], scene.speeds[i + 1])))
      : 4
  );

  const words = $derived.by((): (Word & { left: number })[] => {
    const { axes, step, chosen, many } = scene;
    if (scene.mode === 'all' && chosen === null) return [];
    const at = chosen === null ? scene.here : many.map((us) => us[chosen]);
    return lines.flatMap((line, i) => {
      if (line.problem || !Number.isFinite(at[i])) return [];
      const y = layout.ys[i];
      const axis = axes[i];
      const x = Math.min(Math.max(axis.x(at[i]), axis.left), axis.right);
      const d = i ? scene.steps[i] : step;
      const back = steps && d < 0;
      const value: Word = {
        key: `${line.id} value`,
        name: line.value && inColor(line, line.value),
        text: `${line.value ? '= ' : ''}${numberText(at[i], 5)}`,
        x,
        y,
        side: back ? 1 : -1
      };
      if (!steps || !Number.isFinite(d)) return placed([value], layout.main);
      const says: Word = {
        ...value,
        key: `${line.id} step`,
        name: change(line),
        text: `${change(line) ? '= ' : ''}${numberText(d, i ? digits : 4)}`
      };
      if (lens && scene.zoom) {
        const { zero, k } = scene.zoom;
        const end = zero + d * k;
        const w = widthOf(says);
        // nothing comes down to the first line
        const { x, side } = i ? beside(zero, end, w, lens) : { x: (zero + end) / 2, side: 0 as const };
        return [...placed([value], layout.main), ...placed([{ ...says, x, side }], lens)];
      }
      const after: Word = { ...says, x: x + d * axis.k, side: back ? -1 : 1 };
      return placed(back ? [after, value] : [value, after], layout.main);
    });
  });

  const widthOf = ({ key, text }: Word) => widths[key] ?? 40 + 7 * text.length;

  function placed(all: Word[], { left, right }: Strip): (Word & { left: number })[] {
    const tags = all.map((word) => ({ x: word.x, side: word.side, w: widthOf(word) }));
    const lefts = packed(tags, left - AIR, right + AIR);
    return all.map((word, k) => ({ ...word, left: lefts[k] }));
  }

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
  {#if line.problem || (scene.mode !== 'all' && Number.isNaN(scene.here[i]))}
    <span class="quiet over" style:left="{layout.main.left - 10}px" style:top="{y}px">
      {line.problem ?? 'Not defined here.'}
    </span>
  {/if}
  {#if steps && i > 0 && stretches[i] && !line.problem}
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

{#each words as { key, name, text, left, y } (key)}
  <span class="over" style:left="{left}px" style:top="{y}px" bind:offsetWidth={widths[key]}>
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

  .closer {
    translate: -50% -50%;
  }
</style>
