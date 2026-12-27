import { collectLassoTargets, polygonBounds } from '../../sketch/lasso-geometry';
import { renderSketchSnapshot } from '../../sketch/snapshot';
import type { Colors } from '../../theme/theme.svelte';
import { openLassoSession } from '../../ui/shell.svelte';
import { toast } from '../../ui/toasts.svelte';
import type { Desk } from '../desk';
import { distance } from '../geometry';
import { paintPencilHoverRing } from '../hover-ring';
import type { Camera, Point } from '../types';
import type { Press, Tool } from './tool';

/** Freehand loop selector that crops handwriting and shapes into a light-paper PNG snapshot. */
export class LassoTool implements Tool {
  readonly name = 'lasso';
  readonly cursor = 'crosshair';
  #active = false;
  #poly: Point[] = [];
  #hover: Point | null = null;

  constructor(readonly desk: Desk) {}

  down(p: Press): void {
    this.#active = true;
    this.#hover = null;
    this.#poly = [{ x: p.at.x, y: p.at.y }];
    this.desk.ask();
  }

  move(p: Press): void {
    if (!this.#active) return;
    const minStep = 3 / this.desk.board.camera.z;
    const pts = p.samples.length > 0 ? p.samples : [p.at];
    for (const pt of pts) {
      const last = this.#poly.at(-1);
      if (!last || distance(last, pt) >= minStep) {
        this.#poly.push({ x: pt.x, y: pt.y });
      }
    }
    this.desk.ask();
  }

  up(p: Press): void {
    if (!this.#active) return;
    const { board } = this.desk;
    const minStep = 3 / board.camera.z;
    const last = this.#poly.at(-1);
    if (!last || distance(last, p.at) >= minStep) {
      this.#poly.push({ x: p.at.x, y: p.at.y });
    }

    const poly = this.#poly;
    this.#clear();

    const bounds = polygonBounds(poly);
    if (poly.length < 3 || !bounds || bounds.w + bounds.h < 12 / board.camera.z) return;

    const hits = collectLassoTargets(board, poly);
    if (hits.objects.length === 0 || !hits.bounds) {
      toast('Draw a loop around handwriting or shapes to convert.');
      return;
    }

    board.select(hits.ids);
    const snapshot = renderSketchSnapshot(hits.objects, hits.bounds);
    openLassoSession({
      homeBoardId: board.id,
      bounds: hits.bounds,
      objectIds: hits.ids,
      dataUrl: snapshot.dataUrl,
      width: snapshot.width,
      height: snapshot.height,
      toBlob: snapshot.toBlob
    });
  }

  cancel(): void {
    this.#clear();
  }

  leave(): void {
    this.#hover = null;
    this.#clear();
  }

  hover(p: Press | null): void {
    const hover = p?.kind === 'pen' ? p.screen : null;
    if (!hover && !this.#hover) return;
    this.#hover = hover;
    this.desk.ask();
  }

  #clear(): void {
    this.#active = false;
    this.#poly = [];
    this.desk.ask();
  }

  paint(ctx: CanvasRenderingContext2D, camera: Camera, colors: Colors): void {
    if (this.#poly.length < 2) {
      if (this.#hover && !this.#active) {
        paintPencilHoverRing(ctx, this.#hover, {
          kind: 'lasso',
          color: colors.accent,
          paper: colors.paper,
          radius: 8
        });
      }
      return;
    }
    ctx.save();
    ctx.beginPath();
    const first = this.#poly[0];
    ctx.moveTo((first.x - camera.x) * camera.z, (first.y - camera.y) * camera.z);
    for (let i = 1; i < this.#poly.length; i++) {
      const pt = this.#poly[i];
      ctx.lineTo((pt.x - camera.x) * camera.z, (pt.y - camera.y) * camera.z);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = colors.accent;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.75;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
}
