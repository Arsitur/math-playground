import { describe, expect, it } from 'vitest';
import { draftOf } from '../../../src/lib/board/create';
import { homeOf } from '../../../src/lib/board/ideas';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { IdeaObject, NoteObject } from '../../../src/lib/board/types';
import { readObject } from '../../../src/lib/board/validate';
import { findKind, register } from '../../../src/lib/objects/registry';
import type { Component } from 'svelte';

function ensureIdea() {
  if (findKind('idea')) return;
  const icon = (() => {}) as unknown as Component<{ size?: number | string }>;
  register({
    type: 'idea',
    label: 'Idea',
    icon,
    resize: 'free',
    min: { w: 120, h: 36 },
    inside: true,
    create: (at, init) => ({
      type: 'idea' as const,
      title: '',
      mood: 'none' as const,
      color: 'ink' as const,
      w: 520,
      h: 360,
      x: at.x,
      y: at.y,
      ...init
    })
  });
}

describe('Idea header vs frame', () => {
  it('creates a header divider on single click and a frame when dragged', () => {
    ensureIdea();
    const store = new BoardStore();
    const clickDraft = draftOf(store, 'idea', undefined, { x: 100, y: 100 }) as IdeaObject;
    expect(clickDraft.style).toBe('header');
    expect(clickDraft.h).toBe(44);

    const dragDraft = draftOf(
      store,
      'idea',
      undefined,
      { x: 0, y: 0 },
      { x: 10, y: 20, w: 400, h: 300 }
    ) as IdeaObject;
    expect(dragDraft.style).toBe('frame');
    expect(dragDraft.w).toBe(400);
    expect(dragDraft.h).toBe(300);
  });

  it('excludes header ideas from enclosing objects in homeOf', () => {
    const header: IdeaObject = {
      id: 'h1',
      type: 'idea',
      idea: null,
      born: 1,
      x: 0,
      y: 0,
      w: 400,
      h: 44,
      title: 'Section',
      mood: 'none',
      color: 'blue',
      style: 'header'
    };
    const frame: IdeaObject = {
      ...header,
      id: 'f1',
      h: 300,
      style: 'frame'
    };
    const note: NoteObject = {
      id: 'n1',
      type: 'note',
      idea: null,
      born: 2,
      x: 20,
      y: 10,
      w: 100,
      h: 24,
      doc: { type: 'doc', content: [] },
      size: 22,
      font: 'serif',
      color: 'ink',
      fixed: false
    };
    expect(homeOf(note, [header])).toBeNull();
    expect(homeOf(note, [header, frame])).toBe('f1');
  });

  it('validates frame, header, and omitted style', () => {
    const base = { id: 'i1', type: 'idea', x: 0, y: 0, w: 200, h: 44, title: 'T', mood: 'none', color: 'ink' };
    expect((readObject({ ...base, style: 'header' }) as IdeaObject).style).toBe('header');
    expect((readObject({ ...base, style: 'frame' }) as IdeaObject).style).toBe('frame');
    expect(readObject(base)).not.toBeNull();
  });
});
