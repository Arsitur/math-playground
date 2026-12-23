import type { Shape } from '../value';
import type { View } from '../world-types';
import type { Entry } from './entry';
import { viewsOf } from './views';
import type { Info, World } from './world';

const FLAT: readonly string[] = ['x', 'y'];
const DEEP: readonly string[] = ['x', 'y', 'z'];

/**
 * The axes of a drawing made for this line alone: `t` and `y` for `v(t)`, `x` and `y` for a circle,
 * three of them for what only fits in space. Empty when there is nothing to draw.
 */
export function axesOf(world: World, info: Info): readonly string[] {
  const entry = info.entries.find((e) => {
    world.settle(e);
    return e.bound && !e.error;
  });
  if (!entry) return [];
  const inputs = inputsOf(entry);
  const drawn = (names: readonly string[]) => viewsOf(world, info, names).filter(isDrawn);

  if (inputs.length < 3) {
    const views = drawn(FLAT);
    if (views.some(isDeep)) return DEEP;
    if (views.length && views.every(isAnywhere)) return FLAT;
    // Σ t² dt depends on nothing any more, but its pieces still stand along t
    const names = pairFor(inputs.length ? inputs : views.flatMap(inputOf).slice(0, 1));
    if (views.length || drawn(names).length) return names;
  }
  const deep = inputs.length === 3 ? inOrder(inputs) : DEEP;
  return drawn(deep).length ? deep : [];
}

/** What a line depends on: the names that would run along the axes. */
function inputsOf({ role, params, name, coords, bound, st }: Entry): readonly string[] {
  if (role === 'function') return params;
  if (role === 'running') return [name!];
  if (role === 'sequence') return st.k === 'recur' ? [st.index] : [];
  if (coords) return coords;
  const { needs, axes } = bound!;
  return needs.size ? [...needs.keys()] : axes.map((axis) => axis.name);
}

/** `x` goes to the right and `y` up; anything else that runs goes to the right. */
function pairFor(inputs: readonly string[]): readonly string[] {
  const [first, second] = inOrder(inputs);
  if (second !== undefined) return [first, second];
  return first === undefined || DEEP.includes(first) ? FLAT : [first, 'y'];
}

const inOrder = (names: readonly string[]): readonly string[] =>
  names.every((name) => DEEP.includes(name)) ? [...names].sort() : names;

const isDrawn = ({ k }: View): boolean => k !== 'grid' && k !== 'number';

/** Points have their coordinates with them: it does not matter what the line depends on. */
const isAnywhere = ({ k }: View): boolean => k === 'shapes' || k === 'trace' || k === 'map';

/** What runs along the axis of a drawing. */
function inputOf(view: View): string[] {
  if ('axis' in view) return [view.axis.name];
  return view.k === 'curve' || view.k === 'area' ? [view.name] : [];
}

function isDeep(view: View): boolean {
  if (view.k === 'trace') {
    const [from, to] = view.domain;
    return [0, 0.31, 1].some((part) => view.f(from + (to - from) * part).length > 2);
  }
  return view.k === 'shapes' && view.n > 0 && isDeepShape(view.at(0));
}

function isDeepShape(shape: Shape): boolean {
  switch (shape.k) {
    case 'box':
    case 'ball':
      return true;
    case 'group':
      return shape.items.some(isDeepShape);
    case 'point':
      return shape.p.length > 2;
    case 'segment':
    case 'line':
    case 'ray':
    case 'arrow':
    case 'brace':
      return shape.a.length > 2 || shape.b.length > 2;
    case 'polygon':
    case 'path':
      return shape.pts.some((p) => p.length > 2);
    default:
      return false;
  }
}
