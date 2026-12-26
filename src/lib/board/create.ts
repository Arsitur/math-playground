import { findKind } from '../objects/registry';
import type { BoardStore, Draft } from './store.svelte';
import type { BoardObject, Box, ObjectType, Point } from './types';

/**
 * Makes a new object of a kind, or null when the kind cannot be made from nothing. With `box` it
 * gets that place and size. With only a point, writing starts right there and anything else is
 * centred on it.
 */
export function draftOf(
  board: BoardStore,
  type: ObjectType,
  how: string | undefined,
  at: Point,
  box?: Box
): Draft | null {
  const kind = findKind(type);
  if (!kind?.create) return null;
  const init: Record<string, unknown> = {};
  const { color } = board.inks.note;
  if (type === 'note' && color !== 'ink') init.color = color;
  if (type === 'shape') Object.assign(init, { color: board.inks.shape.color, size: board.inks.shape.size });
  if (box) {
    Object.assign(init, { x: box.x, y: box.y, w: box.w });
    if (type === 'idea') init.style = 'frame';
    // text finds its own height; the width that was drawn is where it wraps
    if (kind.resize === 'width') init.fixed = true;
    else init.h = box.h;
  } else if (type === 'idea') {
    // Clicking once drops a clean header with a divider line; dragging draws a full frame.
    init.style = 'header';
    init.w = 420;
    init.h = 44;
  }
  const draft = kind.create(box ? { x: box.x, y: box.y } : at, init as Partial<BoardObject>, how);
  if (!box) {
    const written = kind.resize === 'width';
    draft.x = at.x - (written ? 0 : draft.w / 2);
    draft.y = at.y - draft.h / 2;
  }
  return draft as Draft;
}

/** Puts a new object on the board, selects it and goes inside. Returns its id. */
export function put(
  board: BoardStore,
  type: ObjectType,
  how: string | undefined,
  at: Point,
  box?: Box
): string | null {
  const draft = draftOf(board, type, how, at, box);
  if (!draft) return null;
  const [id] = board.add(draft, { select: true });
  if (!id) return null;
  board.tool = 'select';
  board.enter(id, at);
  return id;
}
