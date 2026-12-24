import type { Component } from 'svelte';
import { linesOf as linesIn, renameIds, wordsOf as wordsIn } from '../../../src/lib/objects/note/doc';
import { findKind, register } from '../../../src/lib/objects/registry';
import { linesOf, renamed, wordsOf } from '../../../src/lib/objects/rows/rows';

const icon = (() => {}) as unknown as Component<{ size?: number | string }>;

/** Notes, planes and ideas with the lines and the words that they have in the app, but no looks. */
export function knowRealKinds(): void {
  if (findKind('note')) return;
  register({
    type: 'note',
    label: 'Note',
    icon,
    resize: 'width',
    inside: true,
    lines: ({ doc }) => linesIn(doc),
    words: ({ doc }) => wordsIn(doc),
    rename: (note, fresh) => ({ ...note, doc: renameIds(note.doc, fresh) })
  });
  register({
    type: 'plane',
    label: 'Plane',
    icon,
    resize: 'free',
    inside: true,
    lines: ({ rows, names }) => linesOf(rows, names),
    words: ({ rows }) => wordsOf(rows),
    rename: (plane, fresh) => ({ ...plane, rows: renamed(plane.rows, fresh) })
  });
  register({ type: 'shape', label: 'Shape', icon, resize: 'free' });
  register({
    type: 'idea',
    label: 'Idea',
    icon,
    resize: 'free',
    inside: true,
    words: ({ title }) => title
  });
}
