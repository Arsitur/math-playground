<!-- @component The names of what is on a plane, each next to it and in its colour. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { axisNames } from '../../draw/axes';
  import { place } from '../../draw/labels';
  import type { Path } from '../../draw/sample';
  import { cssColor } from '../../theme/theme.svelte';
  import { markup } from '../../ui/math/render';
  import { nameLatex } from '../../math/parse';
  import { written } from '../show';
  import type { Drawn, Scene } from './scene.svelte';

  let { scene, hidden }: { scene: Scene; hidden: boolean } = $props();

  /** Longer than this many signs, a formula would hide what it belongs to. */
  const LONGEST = 24;
  const long = (latex: string) =>
    latex.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}\s]|\\[,;:! ]/g, '').length;

  function textOf({ row, name, view }: Drawn): string | null {
    // where a point is can be seen, its name cannot
    if (view.k === 'shapes') return name ? nameLatex(name) : null;
    const src = row.ref === undefined ? row.src : (written(row.ref)?.line.src ?? row.src);
    if (src.trim() && long(src) <= LONGEST) return src;
    return name ? nameLatex(name) : null;
  }

  /** How large each text is on the board. Known as soon as it has been there once. */
  const sizes = new SvelteMap<string, { w: number; h: number }>();
  const guess = (text: string) => ({ w: 14 + 9 * long(text), h: 27 });

  const labels = $derived.by(() => {
    const seen = new Set<string>();
    // of a family only the last one is named
    const named = scene.drawn.toReversed().flatMap((drawn) => {
      const { row, picture, color } = drawn;
      // what is being dragged says where it is instead
      const isHeld = scene.held?.startsWith(`${row.id} `);
      if (!picture.spots?.length || seen.has(row.id) || isHeld) return [];
      const text = textOf(drawn);
      if (text === null) return [];
      seen.add(row.id);
      const { w, h } = sizes.get(text) ?? guess(text);
      return [{ id: row.id, text, color, spots: picture.spots, w, h }];
    });
    const fills = scene.drawn.flatMap(({ picture }) => picture.covers ?? []);
    return place(named.reverse(), scene.frame, {
      paths: inTheWay(),
      covers: fills.length ? (x, y) => fills.some((covers) => covers(x, y)) : undefined
    });
  });

  /** More pieces of lines than this take too long to go through while something moves. */
  const MOST = 9000;

  /** The name of an axis, as a line through it at one height. */
  const across = ({ x, y, align }: NonNullable<ReturnType<typeof axisNames>[0]>, dy: number): Path => {
    const from = x - { left: 0, center: 8, right: 16 }[align];
    return [from, y + dy, from + 16, y + dy];
  };

  /** What names should not stand on: the axes with their numbers, and the lines. */
  function inTheWay(): Path[] {
    const { frame, look } = scene;
    const { w, h } = frame;
    const [ox, oy] = [frame.x(0), frame.y(0)];
    const paths: Path[] = look.axes
      ? [
          [0, oy, w, oy],
          [0, oy + 14, w, oy + 14],
          [ox, 0, ox, h],
          [ox - 16, 0, ox - 16, h],
          ...axisNames(frame).flatMap((at) => (at ? [across(at, -5), across(at, 5)] : []))
        ]
      : [];
    let count = 0;
    for (const { picture } of scene.drawn) {
      for (const path of picture.paths ?? []) {
        count += path.length / 2;
        if (count > MOST) return paths;
        paths.push(path);
      }
    }
    return paths;
  }

  const measure = (text: string) => (element: HTMLElement) => {
    const { offsetWidth: w, offsetHeight: h } = element;
    const known = untrack(() => sizes.get(text));
    if (w && (known?.w !== w || known.h !== h)) sizes.set(text, { w, h });
  };
</script>

{#each labels as { id, text, color, x, y } (id)}
  <span
    class={['label', { hidden }]}
    style:left="{x}px"
    style:top="{y}px"
    style:color={cssColor(color)}
    {@attach measure(text)}
  >
    {@html markup(text, false)}
  </span>
{/each}

<style>
  .label {
    position: absolute;
    padding: 2px 7px;
    font-family: var(--font-board);
    font-size: 17px;
    line-height: 1.25;
    white-space: nowrap;
    pointer-events: none;
    /* readable on top of a grid and of other lines */
    text-shadow:
      0 0 3px var(--paper),
      0 0 3px var(--paper),
      0 0 5px var(--paper);
    transition: opacity var(--fast);
  }

  .hidden {
    opacity: 0.35;
  }
</style>
