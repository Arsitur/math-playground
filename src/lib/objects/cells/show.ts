import { board, live } from '../../board/current.svelte';
import type { CellsObject } from '../../board/types';
import { isList, isMatrix, isVector, type Value } from '../../math/value';
import type { Part } from '../../math/world-types';
import { mainPart } from '../inputs';
import { showIn } from '../show';
import { usual } from './changes';
import { gridOf, isAsked, type Grid } from './grids';
import { Scene } from './scene.svelte';
import { usualScale } from './tones';

/** Showing a line of math as coloured cells. */

/** Quantities that somebody counts with, and not such that run smoothly. */
const isCounted = ({ axes }: Part): boolean => axes.every(({ counting }) => counting);

/** How well a line is shown by rows and columns of colours. */
export function rankOf(line: string): 0 | 1 | 2 {
  const part = mainPart(live.read(line));
  if (!part || part.params?.length) return 0;
  const { kind, family, value, axes } = part;
  if (kind === 'claim') return axes.length === 1 || axes.length === 2 ? (isCounted(part) ? 2 : 1) : 0;
  if (kind === 'running' || kind === 'function' || kind === 'sequence' || kind === 'drive') return 0;
  if (family) return rankOfMany(part);
  if (value === undefined) return 0;
  // a small square matrix is a map of the plane or of space first
  if (isMatrix(value)) return value.rows === value.cols && value.rows < 4 ? 1 : 2;
  const n = isVector(value) ? value.v.length : isList(value) && hasNumbers(value) ? value.items.length : 0;
  return n > 3 ? 2 : n > 1 ? 1 : 0;
}

const hasNumbers = (value: Value): boolean =>
  isList(value) && value.items.every((x) => typeof x === 'number' || isVector(x));

function rankOfMany({ axes, family }: Part): 0 | 1 | 2 {
  const { data } = family!;
  const isNumbers = data instanceof Float64Array;
  if (axes.length === 2) return isNumbers ? (axes.every(({ counting }) => counting) ? 2 : 1) : 0;
  return axes.length === 1 && (isNumbers || isVector(data[0])) ? 1 : 0;
}

/** Whether it makes sense to have them next to one another, with cells of the same size. */
function goWith(a: Grid, b: Grid): boolean {
  const [m, n] = [a, b].map(({ rows, cols }) => Math.max(8, rows, cols));
  return Math.max(m, n) <= 4 * Math.min(m, n);
}

const gridsIn = ({ rows }: CellsObject): Grid[] =>
  rows.flatMap(({ id }) => {
    const grid = gridFor(id);
    return grid ? [grid] : [];
  });

/** Of what has to be asked for every single answer only the size is right: nobody wants to wait for more. */
function gridFor(line: string): Grid | null {
  const part = mainPart(live.read(line));
  if (!part || (isAsked(part) && !live.ask(line, part.axes.map(({ name }) => name)))) return null;
  const grid = gridOf(part, () => new Float64Array(part.axes[1]?.values.length ?? 1));
  return typeof grid === 'string' ? null : grid;
}

/** Puts a line next to the other matrices that were made from the same note, or into a new picture. */
export function showLine(line: string): void {
  const grid = gridFor(line);
  if (!grid) return;
  showIn<CellsObject>(line, {
    type: 'cells',
    plain: true,
    joins: (object) => gridsIn(object).every((other) => goWith(grid, other)),
    make() {
      const cells = usual({ scale: usualScale(grid) });
      const row = { id: line, src: '', ref: line };
      const { w, h } = new Scene(() => ({ ...cells, id: '', idea: null, born: 0, x: 0, y: 0, rows: [row] }), true).layout;
      // on a phone nothing new should be larger than the screen
      const { span } = board.camera;
      const zoom = Math.min(1, span.w / w, span.h / h);
      return { ...cells, zoom, w: w * zoom, h: h * zoom };
    }
  });
}
