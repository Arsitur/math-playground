import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readCamera, readName, readObject, readObjects } from '../../../src/lib/board/validate';
import { idea, note, plane, rect, thread } from './make';

const known = (draft: object, id = 'a') => ({ id, idea: null, born: 5, ...draft });
const samples: Record<string, object> = {
  note: known(note(0, 0)),
  plane: known({
    ...plane(0, 0, [{ id: 'r', src: 'x^2', ref: 'l1', color: 'blue', as: 'strips', width: 2, opacity: 0.5 }]),
    tie: { x: 'l1', scale: 'c' }
  }),
  space: known({
    type: 'space',
    range: { x: [-1, 1], y: [-1, 1], z: [0, 2] },
    names: ['x', 'y', 'z'],
    rows: [],
    eye: { theta: 0.5, phi: 1, zoom: 1 },
    even: true,
    grid: true,
    x: 0,
    y: 0,
    w: 10,
    h: 10
  }),
  maps: known({
    type: 'maps',
    name: 'x',
    range: [0, 1],
    rows: [],
    ranges: { r: [0, 2] },
    at: 0.5,
    mode: 'all',
    x: 0,
    y: 0,
    w: 10,
    h: 10
  }),
  table: known({ type: 'table', name: 'x', values: [1, 2, 3], rows: [], x: 0, y: 0, w: 10, h: 10 }),
  cells: known({
    type: 'cells',
    rows: [],
    numbers: true,
    scale: 'signed',
    same: true,
    zoom: 1.5,
    labels: { rows: ['a'], cols: ['b', 'c'] },
    x: 0,
    y: 0,
    w: 10,
    h: 10
  }),
  net: known({
    type: 'net',
    name: 'N',
    layers: [2, 4, 1],
    activation: 'tanh',
    params: [0.1, 0.2],
    data: { kind: 'xor', noise: 0.1, seed: 3 },
    rate: 0.1,
    step: 12,
    history: [1, 0.5],
    x: 0,
    y: 0,
    w: 10,
    h: 10
  }),
  ink: known({
    type: 'ink',
    pts: [0, 0, 0.5, 10, 10, 0.7],
    of: [10, 10],
    color: 'red',
    size: 3,
    pen: 'marker',
    x: 0,
    y: 0,
    w: 10,
    h: 10
  }),
  shape: known(rect(1, 2, 3, 4)),
  image: known({ type: 'image', picture: '0123456789abcdef'.repeat(2), of: [40, 30], x: 0, y: 0, w: 4, h: 3 }),
  idea: known(idea(0, 0)),
  thread: known(thread('a', 'b'), 't')
};

describe('objects from outside', () => {
  it.each(Object.keys(samples))('come back unchanged when they are right: %s', (type) => {
    expect(readObject(samples[type])).toEqual(samples[type]);
    expect(readObject(JSON.parse(JSON.stringify(samples[type])))).toEqual(samples[type]);
  });

  it('lose every key that does not belong there', () => {
    const read = readObject({ ...samples.shape, onclick: 'alert(1)', extra: { deep: true } });
    expect(read).toEqual(samples.shape);
    const text = JSON.stringify(samples.shape).replace('{', '{"__proto__":{"fill":true},');
    const from = readObject(JSON.parse(text)) as unknown as Record<string, unknown>;
    expect(from).toEqual(samples.shape);
    expect(Object.getPrototypeOf(from)).toBe(Object.prototype);
  });

  it.each([
    ['a kind nobody knows', { ...samples.shape, type: 'toString' }],
    ['no place', { ...samples.shape, x: null }],
    ['a place that is not a number', { ...samples.shape, x: '4' }],
    ['a place out of this world', { ...samples.shape, x: 1e40 }],
    ['a negative size', { ...samples.shape, w: -5 }],
    ['a colour that would be a style', { ...samples.shape, color: 'red;background:url(x)' }],
    ['an id that would break out of a selector', { ...samples.shape, id: '"]{}' }],
    ['ink with half a point', { ...samples.ink, pts: [0, 0, 0.5, 1] }],
    ['ink without points', { ...samples.ink, pts: [] }],
    ['a picture that is an address', { ...samples.image, picture: 'https://example.com/x.png' }],
    ['writing that is not writing', { ...samples.note, doc: { type: 'script' } }],
    ['no object at all', null],
    ['a list', []]
  ])('are refused with %s', (_, value) => {
    expect(readObject(value)).toBeNull();
  });

  it('keep links in writing, but none that run something', () => {
    const withLink = (href: string) => ({
      ...samples.note,
      doc: {
        type: 'doc',
        content: [{ type: 'text', text: 'here', marks: [{ type: 'link', attrs: { href } }] }]
      }
    });
    const read = (href: string) => JSON.stringify(readObject(withLink(href)));
    expect(read('https://example.com')).toContain('https://example.com');
    expect(read(' JavaScript:alert(1)')).not.toMatch(/javascript/i);
    expect(read('data:text/html,hello')).not.toContain('data:');
  });

  it('are refused when they are nested without end', () => {
    let node: object = { type: 'text', text: 'x' };
    for (let i = 0; i < 5000; i++) node = { type: 'paragraph', content: [node] };
    expect(readObject({ ...samples.note, doc: { type: 'doc', content: [node] } })).toBeNull();
  });

  it('are the same after they were saved, also with a zero that has a sign', () => {
    const read = readObject({ ...samples.shape, x: -0 });
    expect(Object.is((read as { x: number }).x, 0)).toBe(true);
    const attrs = { level: -0 };
    const doc = { type: 'doc', content: [{ type: 'heading', attrs }] };
    const written = readObject({ ...samples.note, doc });
    expect(readObject(JSON.parse(JSON.stringify(written)))).toEqual(written);
  });

  it('never make it stumble, whatever they are', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue({ maxDepth: 4 }), async (value) => {
        expect(() => readObjects(value)).not.toThrow();
        expect(() => readObjects([value])).not.toThrow();
        expect(() => readCamera(value)).not.toThrow();
      })
    );
    const type = fc.constantFrom(...Object.keys(samples));
    await fc.assert(
      fc.asyncProperty(type, fc.nat(), fc.jsonValue({ maxDepth: 2 }), async (which, n, value) => {
        const keys = Object.keys(samples[which]);
        const broken = { ...samples[which], [keys[n % keys.length]]: value };
        const read = readObject(broken);
        // whatever is let in passes a second time just the same
        if (read) expect(readObject(JSON.parse(JSON.stringify(read)))).toEqual(read);
      }),
      { numRuns: 400 }
    );
  });
});

describe('a whole list of them', () => {
  it('counts what it left out and keeps the rest in order', () => {
    const list = [samples.shape, { id: 'x' }, { ...samples.ink, id: 'b' }, 7, { ...samples.note, id: 'a' }];
    const { objects, left } = readObjects(list);
    expect(objects.map((o) => o.id)).toEqual(['a', 'b']);
    // the broken one, the number, and the second one with the same id
    expect(left).toBe(3);
  });

  it('frees things from ideas that are not there, or that are in themselves', () => {
    const { objects } = readObjects([
      { ...samples.shape, id: 'lost', idea: 'gone' },
      { ...samples.shape, id: 'odd', idea: 'lost' },
      { ...samples.idea, id: 'one', idea: 'two' },
      { ...samples.idea, id: 'two', idea: 'one' },
      { ...samples.idea, id: 'self', idea: 'self' },
      { ...samples.idea, id: 'home' },
      { ...samples.shape, id: 'fine', idea: 'home' }
    ]);
    const homes = Object.fromEntries(objects.map((o) => [o.id, o.idea]));
    expect(homes).toMatchObject({ lost: null, odd: null, self: null, fine: 'home' });
    expect([homes.one, homes.two]).toContain(null);
  });

  it('drops threads that lead nowhere', () => {
    const { objects, left } = readObjects([
      { ...samples.shape, id: 'a' },
      { ...samples.shape, id: 'b' },
      { ...samples.thread, id: 'good' },
      { ...samples.thread, id: 'loose', b: 'gone' },
      { ...samples.thread, id: 'loop', b: 'a' }
    ]);
    expect(objects.map((o) => o.id)).toEqual(['a', 'b', 'good']);
    expect(left).toBe(2);
  });

  it('is nothing when it is not a list', () => {
    expect(readObjects('hello')).toEqual({ objects: [], left: 0 });
    expect(readObjects({ length: 3 })).toEqual({ objects: [], left: 0 });
  });
});

it('reads a camera and a name, or nothing', () => {
  expect(readCamera({ x: 1, y: 2, z: 0.5, more: 1 })).toEqual({ x: 1, y: 2, z: 0.5 });
  expect(readCamera({ x: 1, y: 2, z: 0 })).toBeNull();
  expect(readName('  Integrals ')).toBe('Integrals');
  expect(readName('   ')).toBeNull();
  expect(readName('x'.repeat(500))).toHaveLength(120);
});
