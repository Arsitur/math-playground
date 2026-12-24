import type { Component } from 'svelte';
import type { Draft } from '../../../src/lib/board/store.svelte';
import type { BoardFile, BoardObject, ObjectOf } from '../../../src/lib/board/types';
import { findKind, register } from '../../../src/lib/objects/registry';

/** Boxes with a type, enough for everything the board does without looking inside them. */
export const rect = (x: number, y: number, w = 100, h = 50, more: Partial<Draft> = {}): Draft =>
  ({
    type: 'shape',
    kind: 'rect',
    color: 'ink',
    size: 2,
    fill: false,
    dash: false,
    flip: [false, false],
    x,
    y,
    w,
    h,
    ...more
  }) as Draft;

export const idea = (x: number, y: number, w = 400, h = 300, more: Partial<Draft> = {}): Draft =>
  ({ type: 'idea', title: 'Idea', mood: 'none', color: 'gray', x, y, w, h, ...more }) as Draft;

export const thread = (a: string, b: string): Draft => ({
  type: 'thread',
  a,
  b,
  label: '',
  kind: 'link',
  x: 0,
  y: 0,
  w: 0,
  h: 0
});

export const note = (x: number, y: number, line = 'l1', src = 'x=1'): Draft => ({
  type: 'note',
  doc: { type: 'doc', content: [{ type: 'math', attrs: { id: line, src } }] },
  size: 22,
  font: 'serif',
  color: 'ink',
  fixed: false,
  x,
  y,
  w: 120,
  h: 32
});

export const plane = (x: number, y: number, rows: ObjectOf<'plane'>['rows'] = []): Draft => ({
  type: 'plane',
  view: { x0: -5, x1: 5, y0: -5, y1: 5 },
  names: ['x', 'y'],
  rows,
  grid: 'lines',
  axes: true,
  even: true,
  ticks: ['plain', 'plain'],
  x,
  y,
  w: 400,
  h: 400
});

export const file = (objects: BoardObject[] = [], more: Partial<BoardFile> = {}): BoardFile => ({
  v: 1,
  id: 'board1',
  name: 'Test',
  made: 1,
  changed: 1,
  objects,
  camera: { x: 0, y: 0, z: 1 },
  ...more
});

const icon = (() => {}) as unknown as Component<{ size?: number | string }>;

/** The least the board needs to know about kinds that are written elsewhere. */
export function knowKinds(): void {
  if (findKind('note')) return;
  register({
    type: 'note',
    label: 'Note',
    icon,
    resize: 'width',
    inside: true,
    lines: (o) => (o.doc.content ?? []).map((n, i) => ({ id: String(n.attrs?.id), src: String(n.attrs?.src), order: i })),
    words: (o) => (o.doc.content ?? []).map((n) => String(n.attrs?.src)).join('\n'),
    rename: (o, fresh) => ({
      ...o,
      doc: {
        ...o.doc,
        content: o.doc.content?.map((n) => ({
          ...n,
          attrs: { ...n.attrs, id: fresh(String(n.attrs?.id)) }
        }))
      }
    })
  });
  register({
    type: 'plane',
    label: 'Plane',
    icon,
    resize: 'free',
    inside: true,
    rename: (o, fresh) => ({
      ...o,
      rows: o.rows.map((r) => ({ ...r, id: fresh(r.id), ref: r.ref && fresh(r.ref) })),
      ...(o.tie ? { tie: { ...o.tie, x: o.tie.x && fresh(o.tie.x) } } : {})
    })
  });
  register({ type: 'shape', label: 'Shape', icon, resize: 'free' });
  register({
    type: 'idea',
    label: 'Idea',
    icon,
    resize: 'free',
    inside: true,
    create: (at, init) => ({
      type: 'idea',
      title: '',
      mood: 'none' as const,
      color: 'gray' as const,
      x: at.x,
      y: at.y,
      w: 480,
      h: 320,
      ...init
    })
  });
}
