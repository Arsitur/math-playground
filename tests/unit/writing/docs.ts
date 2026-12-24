import type { NoteDoc, NoteNode } from '../../../src/lib/board/types';
import type { MathAttrs, Marks } from '../../../src/lib/objects/note/doc';

/** Short ways to write a note down. */

export const doc = (...content: NoteNode[]): NoteDoc => ({ type: 'doc', content });
const block =
  (type: string, attrs?: Record<string, unknown>) =>
  (...content: NoteNode[]): NoteNode => ({
    type,
    ...(attrs ? { attrs } : {}),
    ...(content.length > 0 ? { content } : {})
  });

export const p = block('paragraph');
export const ul = block('bullet_list');
export const ol = block('ordered_list');
export const li = block('list_item');
export const h = (level: 1 | 2, ...content: NoteNode[]): NoteNode =>
  block('heading', { level })(...content);

export const text = (words: string, ...marks: Marks): NoteNode => ({
  type: 'text',
  text: words,
  ...(marks.length > 0 ? { marks } : {})
});

const formula =
  (type: 'math' | 'imath') =>
  (id: string, src: string, rest: Partial<MathAttrs> = {}): NoteNode => ({
    type,
    attrs: { id, src, color: null, range: null, ...rest }
  });
export const math = formula('math');
export const imath = formula('imath');
