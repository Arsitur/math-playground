import { describe, expect, it } from 'vitest';
import type { BoardObject, NoteNode, PlaneObject } from '../../../src/lib/board/types';
import { readObject } from '../../../src/lib/board/validate';
import { domainColoring, domainRgb, evalDomainGrid } from '../../../src/lib/draw/domain';
import { Frame } from '../../../src/lib/draw/frame';
import { chosen, looksOf } from '../../../src/lib/draw/plane';
import { drawn, findExample } from '../../../src/lib/examples';
import { World } from '../../../src/lib/math';
import type { Line, View } from '../../../src/lib/math/world-types';
import { findKind, register } from '../../../src/lib/objects/registry';

if (!findKind('note')) {
  register({
    type: 'note',
    label: 'Note',
    icon: (() => null) as never,
    resize: 'width',
    create: (at, init) => ({
      type: 'note',
      x: at.x,
      y: at.y,
      w: 440,
      h: 100,
      doc: { type: 'doc' as const, content: [] },
      size: 22,
      font: 'serif' as const,
      color: 'ink' as const,
      fixed: false,
      ...init
    })
  });
}
if (!findKind('plane')) {
  register({
    type: 'plane',
    label: 'Plane',
    icon: (() => null) as never,
    resize: 'free',
    create: (at, init) => ({
      type: 'plane',
      x: at.x,
      y: at.y,
      w: 500,
      h: 400,
      view: { x0: -5, x1: 5, y0: -5, y1: 5 },
      names: ['x', 'y'] as [string, string],
      rows: [],
      grid: 'lines' as const,
      axes: true,
      even: true,
      ticks: ['plain', 'plain'] as ['plain', 'plain'],
      ...init
    })
  });
}

function linesFromObjects(objects: readonly BoardObject[]): Line[] {
  const lines: Line[] = [];
  for (const obj of objects) {
    if (obj.type === 'note') {
      let order = 0;
      const walk = (node: NoteNode) => {
        if (node.type === 'math' && typeof node.attrs?.id === 'string' && typeof node.attrs?.src === 'string') {
          lines.push({
            id: node.attrs.id,
            owner: obj.id,
            idea: obj.idea,
            at: { x: obj.x, y: obj.y },
            order: order++,
            src: node.attrs.src
          });
        }
        node.content?.forEach(walk);
      };
      walk(obj.doc);
    } else if (obj.type === 'plane') {
      obj.rows.forEach((row, order) => {
        lines.push({
          id: row.id,
          owner: obj.id,
          idea: obj.idea,
          at: { x: obj.x, y: obj.y },
          order,
          src: row.src,
          coords: obj.names,
          ...(row.ref && { ref: row.ref })
        });
      });
    }
  }
  return lines;
}

describe('evalDomainGrid', () => {
  it('samples z^2 into [re, im, valid, 0] tuples', () => {
    const zSq = (x: number, y: number) => [x * x - y * y, 2 * x * y];
    const data = evalDomainGrid(zSq, [1, 2], [3, 0]);
    expect(data).toHaveLength(2 * 2 * 4);
    // (1, 3) -> 1 - 9 = -8, 2*1*3 = 6
    expect(Array.from(data.slice(0, 4))).toEqual([-8, 6, 1, 0]);
    // (2, 3) -> 4 - 9 = -5, 2*2*3 = 12
    expect(Array.from(data.slice(4, 8))).toEqual([-5, 12, 1, 0]);
    // (1, 0) -> 1, 0
    expect(Array.from(data.slice(8, 12))).toEqual([1, 0, 1, 0]);
    // (2, 0) -> 4, 0
    expect(Array.from(data.slice(12, 16))).toEqual([4, 0, 1, 0]);
  });

  it('marks poles and non-finite outputs (1/z, NaN, Inf) with valid = 0', () => {
    const inv = (x: number, y: number) => {
      const d = x * x + y * y;
      return d === 0 ? [Infinity, NaN] : [x / d, -y / d];
    };
    const data = evalDomainGrid(inv, [0, 2], [0]);
    expect(Array.from(data.slice(0, 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(data.slice(4, 8))).toEqual([0.5, -0, 1, 0]);

    const nanFn = () => [NaN, 1];
    expect(evalDomainGrid(nanFn, [0], [0])[2]).toBe(0);
    const infFn = () => [1, -Infinity];
    expect(evalDomainGrid(infFn, [0], [0])[2]).toBe(0);
  });
});

describe('domainRgb', () => {
  const lum = ([r, g, b]: readonly [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

  it('renders zero dark, large poles bright, and invalid values black', () => {
    expect(lum(domainRgb(0, 0))).toBeLessThan(10);
    expect(lum(domainRgb(1e8, 0))).toBeGreaterThan(210);
    expect(domainRgb(NaN, 0)).toEqual([0, 0, 0]);
    expect(domainRgb(0, Infinity)).toEqual([0, 0, 0]);
  });

  it('assigns distinct hues across the four quadrants', () => {
    const q1 = domainRgb(1, 1);
    const q2 = domainRgb(-1, 1);
    const q3 = domainRgb(-1, -1);
    const q4 = domainRgb(1, -1);
    const all = [q1, q2, q3, q4];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const dist = Math.hypot(all[i][0] - all[j][0], all[i][1] - all[j][1], all[i][2] - all[j][2]);
        expect(dist).toBeGreaterThan(60);
      }
    }
  });
});

describe('domainColoring readout', () => {
  it('returns off: Infinity with Re, Im, |w|, arg(w)', () => {
    const frame = new Frame({ x0: -2, x1: 2, y0: -2, y1: 2 }, 200, 200);
    const pic = domainColoring({ k: 'field', f: (x, y) => [x, y] }, { frame, names: ['x', 'y'], as: 'domain' });
    const hit = pic.near?.(frame.x(0), frame.y(2));
    expect(hit?.off).toBe(Infinity);
    expect(hit?.says.map(([label]) => label)).toEqual(['Re', 'Im', '|w|', 'arg(w)']);
    expect(hit?.says[0][1]).toBeCloseTo(0, 6);
    expect(hit?.says[1][1]).toBeCloseTo(2, 6);
    expect(hit?.says[2][1]).toBeCloseTo(2, 6);
    expect(hit?.says[3][1]).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('plane wiring (chosen, looksOf, validate)', () => {
  const fieldView: View = { k: 'field', f: (x, y) => [x, y] };
  const mapView: View = { k: 'map', f: (x, y) => [x, y], other: true };

  it('chosen(views, "domain") returns at most 1 view, preferring field over map', () => {
    expect(chosen([mapView, fieldView], 'domain')).toEqual([fieldView]);
    expect(chosen([mapView], 'domain')).toEqual([mapView]);
  });

  it('looksOf exposes Arrows, Moved grid, and Domain when both field and map exist', () => {
    expect(looksOf([fieldView, mapView])).toEqual([
      { as: undefined, label: 'Arrows' },
      { as: 'map', label: 'Moved grid' },
      { as: 'domain', label: 'Domain' }
    ]);
  });

  it('validate.ts accepts as: "domain" on plane rows', () => {
    const parsed = readObject({
      id: 'plane1',
      type: 'plane',
      idea: null,
      born: 1,
      x: 0,
      y: 0,
      w: 300,
      h: 300,
      view: { x0: -2, x1: 2, y0: -2, y1: 2 },
      names: ['x', 'y'],
      rows: [{ id: 'row1', src: 'x + i y', as: 'domain' }],
      grid: 'lines',
      axes: true,
      even: true,
      ticks: ['plain', 'plain']
    });
    expect(parsed).not.toBeNull();
    expect((parsed as PlaneObject).rows[0].as).toBe('domain');
  });
});

describe('built-in domain coloring examples', () => {
  for (const id of ['domain-powers', 'domain-poles', 'domain-exp'] as const) {
    it(`${id} builds via drawn() and evaluates cleanly to field/map views`, () => {
      const example = findExample(id);
      expect(example).toBeDefined();
      const objects = drawn(example!);
      const world = new World();
      for (const line of linesFromObjects(objects)) world.set(line);

      const plane = objects.find((o): o is PlaneObject => o.type === 'plane');
      expect(plane).toBeDefined();
      const domainRows = plane!.rows.filter((r) => r.as === 'domain');
      expect(domainRows.length).toBeGreaterThan(0);

      for (const line of linesFromObjects(objects)) {
        const reading = world.read(line.id);
        expect(reading.state, `${id} line ${line.src}: ${reading.problem?.message ?? ''}`).toBe('ok');
      }

      for (const row of domainRows) {
        const views = world.view(row.id, plane!.names);
        const picked = chosen(views, 'domain');
        expect(picked.length).toBe(1);
        expect(['field', 'map']).toContain(picked[0].k);
      }
    });
  }
});
