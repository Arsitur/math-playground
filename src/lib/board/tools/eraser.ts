import { eraseInkSegment } from '../../objects/ink/erase';
import { inkTouched } from '../../objects/ink/stroke';
import { prefs } from '../../theme/prefs.svelte';
import { ringCursor } from '../cursors';
import type { Desk } from '../desk';
import { boxBetween, grow } from '../geometry';
import { paintPencilHoverRing } from '../hover-ring';
import type { Gesture } from '../store.svelte';
import type { Camera, Point } from '../types';
import type { Colors } from '../../theme/theme.svelte';
import type { Press, Tool } from './tool';

/** Takes away ink strokes or partial segments. Nothing but ink can be erased. */
export class EraserTool implements Tool {
  readonly name = 'eraser';
  #gesture: Gesture | null = null;
  #last: Point | null = null;
  /** Where to show the rim for pencils and fingers, which have no cursor. */
  #at: Point | null = null;

  constructor(readonly desk: Desk) {}

  get #radius(): number {
    return Math.max(3, this.desk.board.inks.eraser.size / 2);
  }

  get cursor(): string {
    return ringCursor(this.desk.colors.muted, this.#radius);
  }

  down(p: Press): void {
    this.#gesture = this.desk.board.gesture('Erase');
    this.#last = p.samples[0] ?? p.at;
    this.#at = p.kind === 'mouse' ? null : p.screen;
    this.#erase(p);
  }

  move(p: Press): void {
    this.#at = p.kind === 'mouse' ? null : p.screen;
    this.#erase(p);
  }

  up(p: Press): void {
    this.#erase(p);
    this.#gesture?.commit();
    this.#rest(p.kind === 'pen' ? p.screen : null);
  }

  cancel(): void {
    this.#gesture?.cancel();
    this.#rest(null);
  }

  leave(): void {
    this.cancel();
  }

  hover(p: Press | null): void {
    const at = p?.kind === 'pen' ? p.screen : null;
    if (!at && !this.#at) return;
    this.#at = at;
    this.desk.ask();
  }

  #rest(at: Point | null): void {
    this.#gesture = null;
    this.#last = null;
    this.#at = at;
    this.desk.ask();
  }

  #erase(p: Press): void {
    const gesture = this.#gesture;
    if (!gesture) return;
    const { board } = this.desk;
    const unit = 1 / board.camera.z;
    const reach = this.#radius * unit;

    if (prefs.eraserMode === 'stroke') {
      const gone = new Set<string>();
      for (const to of p.samples) {
        const from = this.#last ?? to;
        const box = grow(boxBetween(from, to), reach);
        for (const id of board.spatial.query(box)) {
          if (gone.has(id)) continue;
          const o = board.objects.get(id);
          if (o && o.type === 'ink' && inkTouched(o, from, to, reach)) gone.add(id);
        }
        this.#last = to;
      }
      if (gone.size > 0) {
        const ids = [...gone].sort((a, b) => board.orderIndex(a) - board.orderIndex(b));
        gesture.remove(ids);
      }
      this.desk.ask();
      return;
    }

    for (const to of p.samples) {
      const from = this.#last ?? to;
      const box = grow(boxBetween(from, to), reach);
      // Snapshot candidates because splits immediately insert new pieces into `board.spatial`.
      const candidates = [...board.spatial.query(box)];
      for (const id of candidates) {
        const o = board.objects.get(id);
        if (!o || o.type !== 'ink') continue;
        const res = eraseInkSegment(o, from, to, reach, unit);
        if (!res.changed) continue;
        if (res.pieces.length === 0) {
          gesture.remove([o.id]);
        } else {
          gesture.update(o.id, res.pieces[0]);
          for (let k = 1; k < res.pieces.length; k++) {
            gesture.add(res.pieces[k]);
          }
        }
      }
      this.#last = to;
    }
    this.desk.ask();
  }

  paint(ctx: CanvasRenderingContext2D, _: Camera, colors: Colors): void {
    if (!this.#at) return;
    const radius = this.#radius;
    if (!this.#gesture) {
      paintPencilHoverRing(ctx, this.#at, {
        kind: 'eraser',
        color: colors.muted,
        paper: colors.paper,
        radius
      });
      return;
    }
    ctx.beginPath();
    ctx.arc(this.#at.x, this.#at.y, radius, 0, Math.PI * 2);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = colors.ink;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
}
