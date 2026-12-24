import { setBlockType, toggleMark } from 'prosemirror-commands';
import type { Node, ResolvedPos } from 'prosemirror-model';
import { liftListItem, wrapInList } from 'prosemirror-schema-list';
import type { Command, EditorState } from 'prosemirror-state';
import type { Color } from '../../board/types';
import { schema, type MarkName } from './schema';

/** What can be done to the words in a note, whether somebody is writing in it or not. */

const { nodes, marks } = schema;

/** Words that only partly have it get it everywhere, as the button for it says they do not. */
export const toggle = (mark: 'strong' | 'em' | 'underline' | 'strike'): Command =>
  toggleMark(marks[mark], null, { removeWhenPresent: false });

/** Colours words and formulas; `ink` takes the colour away. */
export const ink = (color: Color): Command => painted('color', color === 'ink' ? null : color);

/** Marks them like a highlighter does, or takes that away. */
export const highlight = (color: Color | null): Command => painted('mark', color);

const painted =
  (name: 'color' | 'mark', color: Color | null): Command =>
  (state, dispatch) => {
    const mark = marks[name];
    const { tr, selection } = state;
    if (selection.empty) {
      // for what is written next
      tr.removeStoredMark(mark);
      if (color) tr.addStoredMark(mark.create({ name: color }));
    }
    for (const { $from, $to } of selection.ranges) {
      tr.removeMark($from.pos, $to.pos, mark);
      if (color) tr.addMark($from.pos, $to.pos, mark.create({ name: color }));
      if (name === 'mark') continue;
      state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
        // inside a sentence a formula takes the colour of the words around it
        if (node.type === nodes.math) tr.setNodeAttribute(pos, 'color', color);
        else if (node.type === nodes.imath) tr.setNodeAttribute(pos, 'color', null);
      });
    }
    dispatch?.(tr);
    return true;
  };

/** 0 is ordinary text. Pressing the same one again goes back to that. */
export const heading =
  (level: 0 | 1 | 2): Command =>
  (state, dispatch, view) => {
    const plain = level === 0 || formatOf(state).heading === level;
    const type = plain ? nodes.paragraph : nodes.heading;
    return setBlockType(type, plain ? null : { level })(state, dispatch, view);
  };

export type List = 'bullet_list' | 'ordered_list';

/** Makes a list, changes one into the other kind, or takes it apart. */
export const list =
  (kind: List | null): Command =>
  (state, dispatch, view) => {
    const now = listAround(state.selection.$from);
    if (!now) return kind ? wrapInList(nodes[kind])(state, dispatch, view) : false;
    if (kind === null) return liftListItem(nodes.list_item)(state, dispatch, view);
    if (now.node.type.name === kind) return false;
    dispatch?.(state.tr.setNodeMarkup(now.pos, nodes[kind]));
    return true;
  };

function listAround($pos: ResolvedPos): { node: Node; pos: number } | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (node.type === nodes.bullet_list || node.type === nodes.ordered_list) {
      return { node, pos: $pos.before(depth) };
    }
  }
  return null;
}

/** What the selected words are like, for buttons that show it. */
export interface Format {
  strong: boolean;
  em: boolean;
  underline: boolean;
  strike: boolean;
  highlight: Color | null;
  heading: 0 | 1 | 2;
  list: List | null;
}

export function formatOf(state: EditorState): Format {
  const { $from, empty } = state.selection;
  const has = (name: MarkName) => {
    const mark = marks[name];
    if (empty) return mark.isInSet(state.storedMarks ?? $from.marks()) ?? null;
    // all of it, or none
    let found: ReturnType<typeof mark.isInSet>;
    let all = true;
    for (const range of state.selection.ranges) {
      state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node) => {
        if (!node.isText) return;
        const here = mark.isInSet(node.marks);
        if (here) found ??= here;
        else all = false;
      });
    }
    return (all && found) || null;
  };
  let first: Node | null = null;
  state.doc.nodesBetween($from.pos, state.selection.$to.pos, (node) => {
    if (node.isTextblock) first ??= node;
    return first === null;
  });
  const block = (first ?? $from.parent) as Node;
  return {
    strong: has('strong') !== null,
    em: has('em') !== null,
    underline: has('underline') !== null,
    strike: has('strike') !== null,
    highlight: (has('mark')?.attrs.name as Color | undefined) ?? null,
    heading: block.type === nodes.heading ? (block.attrs.level as 1 | 2) : 0,
    list: (listAround($from)?.node.type.name as List | undefined) ?? null
  };
}
