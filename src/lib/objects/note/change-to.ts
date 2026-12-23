import type { Node } from 'prosemirror-model';
import { Selection, type EditorState, type Transaction } from 'prosemirror-state';

/**
 * The smallest change that turns what is in the editor into another document, so that everything
 * around it (formulas with a caret in them, what is selected) stays as it is. Null when they are
 * the same. The caret goes to the end of what changed when `follow` is set.
 */
export function changeTo(state: EditorState, next: Node, follow = false): Transaction | null {
  const now = state.doc;
  const from = now.content.findDiffStart(next.content);
  const ends = now.content.findDiffEnd(next.content);
  if (from === null || !ends) return null;
  let { a, b } = ends;
  // in "aa" → "aaa" the same letters count from both sides
  const overlap = from - Math.min(a, b);
  if (overlap > 0) {
    a += overlap;
    b += overlap;
  }
  const { tr } = state;
  const [was, is] = [now.nodeAt(from), next.nodeAt(from)];
  if (was?.isAtom && is?.type === was.type && a === from + was.nodeSize && b === from + is.nodeSize) {
    tr.setNodeMarkup(from, null, is.attrs, is.marks);
  } else tr.replace(from, a, next.slice(from, b));
  // cutting through several levels at once does not always fit together again
  if (!tr.doc.eq(next)) {
    return state.tr.replaceWith(0, now.content.size, next.content);
  }
  if (follow) tr.setSelection(Selection.near(tr.doc.resolve(Math.min(b, tr.doc.content.size)), -1));
  return tr;
}
