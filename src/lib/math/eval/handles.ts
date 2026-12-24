import { flatName, type Call, type Node } from '../ast';
import { MathError } from '../value';
import type { Grip, Handle, Line } from '../world-types';
import type { Entry } from './entry';
import { asNumber, asPlace } from './plot';
import { tuneOf } from './roles';
import type { Info, World } from './world';

/**
 * The points of a drawing that can be taken by hand: those whose coordinates are numbers somebody
 * wrote, here or in another line. Dragging the point changes the number.
 */
export function handlesOf(world: World, info: Info): Handle[] {
  return world.onBehalfOf(info, () =>
    info.entries.flatMap((entry) => {
      world.settle(entry);
      const isPicture = entry.role === 'show' || entry.role === 'value';
      if (!isPicture || entry.error || !entry.body || entry.missing.length) return [];
      return new Finder(world, entry).find(entry.body, entry.line);
    })
  );
}

const DEEPEST = 6;

class Finder {
  private asked = 0;

  constructor(
    private readonly world: World,
    private readonly entry: Entry
  ) {}

  find(node: Node, line: Line, depth = 0): Handle[] {
    if (depth > DEEPEST) return [];
    const inside = (n: Node) => this.find(n, line, depth + 1);
    switch (node.k) {
      case 'vec':
        return this.point(node.items, line);
      case 'list':
        return node.items.flatMap(inside);
      case 'mat':
        // where the two arrows of the grid land
        if (node.rows.length !== 2 || node.rows.some((r) => r.length !== 2)) return [];
        return [0, 1].flatMap((c) => this.point(node.rows.map((r) => r[c]), line));
      case 'call':
        return this.shape(node, line, depth);
      case 'sym':
      case 'index': {
        const name = flatName(node);
        const entry = name === null ? undefined : this.world.lookup(name, line);
        if (entry?.role !== 'value' || !entry.body) return [];
        return this.find(entry.body, entry.line, depth + 1);
      }
      default:
        return [];
    }
  }

  private point(items: readonly Node[], line: Line): Handle[] {
    const [x, y, z] = items.map((n) => this.grip(n, line));
    if (!x && !y && !z) return [];
    const at = items.map((n) => this.number(n, line));
    return at.some((u) => !Number.isFinite(u)) ? [] : [{ at, x, y, z }];
  }

  /** `circle(C, r)`: its centre, and a place on the edge that changes `r`. */
  private shape({ f, args }: Call, line: Line, depth: number): Handle[] {
    const name = flatName(f);
    if (name === null || this.world.lookup(name, line)) return [];
    // the tip of an arrow and a point are there to be seen, corners and middles are not
    const tip = name === 'point' || name === 'arrow' ? args.length - 1 : -1;
    const own = args.flatMap((a, k) => {
      const found = this.find(a, line, depth + 1);
      return k === tip ? found : found.map((handle) => ({ ...handle, part: true as const }));
    });
    const edge = (at: number[], x: [Node, number] | null, y: [Node, number] | null): Handle[] => {
      const take = (part: [Node, number] | null): Grip | undefined => {
        const grip = part && this.grip(part[0], line);
        return grip ? { ...grip, zero: part[1] } : undefined;
      };
      const [gx, gy] = [take(x), take(y)];
      return (gx || gy) && at.every(Number.isFinite) ? [{ at, x: gx, y: gy, part: true }] : [];
    };

    if (name === 'rect' && args.length === 4) {
      const [x, y, w, h] = args.map((a) => this.number(a, line));
      return [
        ...edge([x, y], [args[0], 0], [args[1], 0]),
        ...edge([x + w, y + h], [args[2], x], [args[3], y])
      ];
    }
    const isRound = name === 'circle' || name === 'disk' || name === 'square' || name === 'ring';
    const at = isRound && args.length >= 2 ? this.place(args[0], line) : undefined;
    if (!at) return own;
    const [cx, cy] = at;
    const r = this.number(args[1], line);
    const sides = edge([cx + r, cy], [args[1], cx], null);
    if (name === 'ring' && args.length === 3) {
      const dr = this.number(args[2], line);
      sides.push(...edge([cx + r + dr, cy], [args[2], cx + r], null));
    }
    return [...own, ...sides];
  }

  /** A number written there, or the number a name stands for. */
  private grip(node: Node, line: Line): Grip | undefined {
    const typed = tuneOf(line, node);
    if (typed) return typed;
    const name = flatName(node);
    const entry = name === null ? undefined : this.world.lookup(name, line);
    return entry?.role === 'number' ? entry.tune : undefined;
  }

  private number(node: Node, line: Line): number {
    return this.grip(node, line)?.value ?? asNumber(this.value(node, line));
  }

  private place(node: Node, line: Line): readonly number[] | undefined {
    return asPlace(this.value(node, line));
  }

  private value(node: Node, line: Line) {
    const key = `handle ${this.asked++}`;
    try {
      const { error, value } = this.world.aside(this.entry, key, () => ({ k: 'show', body: node }), line);
      return error ? NaN : value;
    } catch (e) {
      if (e instanceof MathError) return NaN;
      throw e;
    }
  }
}
