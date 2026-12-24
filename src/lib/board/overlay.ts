import type { Colors } from '../theme/theme.svelte';
import { boundsOf, overlaps } from './geometry';
import type { CameraState } from './camera.svelte';
import { frameOf, handlePoint, handlesOf } from './resize';
import type { Guide } from './snap';
import type { BoardStore } from './store.svelte';
import type { BoardObject, Box } from './types';

const crisp = (b: Box): Box => {
  const x = Math.round(b.x) + 0.5;
  const y = Math.round(b.y) + 0.5;
  return { x, y, w: Math.round(b.x + b.w) + 0.5 - x, h: Math.round(b.y + b.h) + 0.5 - y };
};

/** Draws the frame and the handles of what is selected, in CSS pixels. */
export function paintSelection(
  ctx: CanvasRenderingContext2D,
  board: BoardStore,
  colors: Colors,
  dragging: boolean
): void {
  const { camera } = board;
  const objects = board.selection
    .map((id) => board.objects.get(id))
    .filter((o): o is BoardObject => o !== undefined && o.type !== 'thread');
  if (objects.length === 0) return;

  ctx.strokeStyle = colors.accent;
  const reach = board.inside === null && board.tool === 'select' && !board.still;
  const names = reach ? handlesOf(objects) : [];
  const several = objects.length > 1;

  if (several) {
    // one thin line around each, so it is clear which ones are in
    const view = camera.view;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (const o of objects) {
      if (!overlaps(o, view)) continue;
      const s = crisp(camera.boxToScreen(o));
      ctx.rect(s.x, s.y, s.w, s.h);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const box = boundsOf(objects)!;
  const s = crisp(frameOf(camera.boxToScreen(box), objects));
  const line = names[0] === 'a' ? objects[0] : undefined;
  if (!line) {
    ctx.lineWidth = 1.25;
    ctx.globalAlpha = board.inside === null ? 1 : 0.45;
    ctx.beginPath();
    ctx.roundRect(s.x, s.y, s.w, s.h, several ? 2 : 4);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (dragging && !line) return;

  ctx.fillStyle = colors.paper;
  ctx.lineWidth = 1.5;
  for (const name of names) {
    const at = line ? camera.toScreen(handlePoint(box, name, line)) : handlePoint(s, name);
    ctx.beginPath();
    if (line) ctx.arc(at.x, at.y, 5, 0, Math.PI * 2);
    else if (name.length === 2) ctx.roundRect(at.x - 4, at.y - 4, 8, 8, 2.5);
    else if (names.length === 2 && s.h > 18) {
      // text: a small grip in the middle of each side
      const tall = Math.min(18, s.h - 8);
      ctx.roundRect(at.x - 2.5, at.y - tall / 2, 5, tall, 2.5);
    } else continue;
    ctx.fill();
    ctx.stroke();
  }
}

/** Draws the lines that show what something is lined up with. */
export function paintGuides(
  ctx: CanvasRenderingContext2D,
  camera: CameraState,
  guides: readonly Guide[],
  colors: Colors
): void {
  if (guides.length === 0) return;
  const at = (v: number) => Math.round(v) + 0.5;
  ctx.strokeStyle = colors.red;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const g of guides) {
    const a = camera.toScreen(g.axis === 'x' ? { x: g.at, y: g.from } : { x: g.from, y: g.at });
    const b = camera.toScreen(g.axis === 'x' ? { x: g.at, y: g.to } : { x: g.to, y: g.at });
    ctx.moveTo(at(a.x), at(a.y));
    ctx.lineTo(at(b.x), at(b.y));
  }
  ctx.stroke();
}
