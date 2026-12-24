import type { Room } from '../board/camera.svelte';
import { board } from '../board/current.svelte';
import { boundsOf, clamp, encloses } from '../board/geometry';
import type { BoardObject, Box, Camera } from '../board/types';
import { PANEL, SHEETS } from '../ui/Panel.svelte';

/** Going and looking at things on the board while a panel stands beside it. */

/** Below this nobody can read what is written. */
const READABLE = 0.5;
/** The title of an idea stands on its frame, so high. */
const TITLE = 40;

/** Everything of a thing that there is to see, in board units. */
export const boxOf = ({ type, x, y, w, h }: BoardObject): Box =>
  type === 'idea' ? { x, y: y - TITLE, w, h: h + TITLE } : { x, y, w, h };

/** The boxes of those that are there. */
export const boxesOf = (ids: readonly string[]): Box[] =>
  ids.flatMap((id) => {
    const object = board.objects.get(id);
    return object ? [boxOf(object)] : [];
  });

/** Room for the board next to a panel at the left, or above the sheet that it is on a phone. */
export function roomBeside(): Room {
  if (matchMedia(`(${SHEETS})`).matches) {
    return { ...board.camera.room, right: 20, left: 20, bottom: board.camera.screen.h * 0.46 + 20 };
  }
  return { ...board.camera.room, left: PANEL + 34 };
}

/** Shows all of it, however small that makes it. */
export function lookAtAll(ids: readonly string[]): void {
  const all = boundsOf(boxesOf(ids));
  if (all) board.camera.show(all, 1, roomBeside());
}

/** Goes to something, and shows it `with` others if it can still be read then. */
export function lookAt(id: string, others: readonly string[] = []): void {
  const [box] = boxesOf([id]);
  if (!box) return;
  const { camera } = board;
  const room = roomBeside();
  const { w, h } = camera.screen;
  const free = { x: room.left, y: room.top, w: w - room.left - room.right, h: h - room.top - room.bottom };
  // staying where one is says better than any flight how close two things are
  if (camera.z >= READABLE && encloses(free, camera.boxToScreen(box))) return;
  const together = camera.framing(boundsOf([box, ...boxesOf(others)])!, 1, room);
  const to = together.z >= READABLE * 1.3 ? together : camera.framing(box, 1, room);
  // a longer way takes longer, or it would be a jump
  const middle = (c: Camera) => ({ x: c.x + w / 2 / c.z, y: c.y + h / 2 / c.z });
  const [from, there] = [middle(camera.now), middle(to)];
  const far = Math.hypot(there.x - from.x, there.y - from.y) * Math.min(camera.z, to.z);
  camera.fly(to, clamp(380 + far * 0.25, 380, 1000));
}
