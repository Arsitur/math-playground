import type { Shape } from '../../value';
import { plural, shortNumber, shortPoint } from '../digits';
import { opening } from './measure';

const CORNERS: Record<number, string> = { 3: 'triangle', 5: 'pentagon', 6: 'hexagon' };

/** A shape in a few words, for the reading next to a line. */
export function describe(s: Shape): string {
  const n = shortNumber;
  const at = shortPoint;
  switch (s.k) {
    case 'point':
      return `point ${at(s.p)}`;
    case 'segment':
    case 'arrow':
      return `${s.k} from ${at(s.a)} to ${at(s.b)}`;
    case 'line':
      return `line through ${at(s.a)} and ${at(s.b)}`;
    case 'ray':
      return `ray from ${at(s.a)} through ${at(s.b)}`;
    case 'rect':
      return s.w === s.h ? `square, side ${n(s.w)}` : `rectangle ${n(s.w)} by ${n(s.h)}`;
    case 'polygon': {
      const count = s.pts.length;
      if (count > 24) return 'curved shape';
      return CORNERS[count] ?? `shape with ${plural(count, 'corner')}`;
    }
    case 'path':
      return s.pts.length > 24 ? 'curve' : `path through ${plural(s.pts.length, 'point')}`;
    case 'circle':
    case 'disk':
    case 'ball':
      return `${s.k}, radius ${n(s.r)}`;
    case 'ring':
      return `ring, radius ${n(s.r)} to ${n(s.r + s.dr)}`;
    case 'arc':
    case 'sector':
      return `${s.k}, radius ${n(s.r)}, angle ${n(s.to - s.from)}`;
    case 'angle': {
      const a = opening(s.a, s.o, s.b);
      return `angle ${n(a)} (${n(Math.round((a * 1800) / Math.PI) / 10)}°)`;
    }
    case 'label':
      return `label “${s.text}”`;
    case 'brace':
      return s.text ? `brace “${s.text}”` : 'brace';
    case 'box':
      return `box ${n(s.w)} by ${n(s.h)} by ${n(s.d)}`;
    case 'group':
      return plural(s.items.length, 'shape');
  }
}
