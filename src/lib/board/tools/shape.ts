import { draftOf } from '../create';
import type { Desk } from '../desk';
import { boxBetween, distance, overlaps, steady } from '../geometry';
import { paintPencilHoverRing } from '../hover-ring';
import { paintGuides } from '../overlay';
import { lineBetween } from '../resize';
import { snap, type Guide } from '../snap';
import type { Draft, Gesture } from '../store.svelte';
import type { Box, Camera, Point, ShapeObject } from '../types';
import type { Colors } from '../../theme/theme.svelte';
import { slopOf, type Press, type Tool } from './tool';

const SNAP = 6;

/** Draws lines, arrows, rectangles and ellipses from corner to corner. */
export class ShapeTool implements Tool {
  readonly cursor = 'crosshair';
  #start: Press | null = null;
  #from: Point = { x: 0, y: 0 };
  #gesture: Gesture | null = null;
  #id = '';
  #others: Box[] = [];
  #guides: Guide[] = [];
  #hover: Point | null = null;

  constructor(
    readonly desk: Desk,
    readonly name: ShapeObject['kind']
  ) {}

  down(p: Press): void {
    const { board } = this.desk;
    const view = board.camera.view;
    this.#others = [...board.objects.values()].filter(
      (o) => o.type !== 'ink' && o.type !== 'thread' && overlaps(o, view)
    );
    if (this.#others.length > 200) this.#others = [];
    this.#start = p;
    this.#hover = null;
    this.#from = this.#snapped(p.at, p.alt);
  }

  move(p: Press): void {
    if (!this.#start) return;
    if (!this.#gesture) {
      if (distance(p.screen, this.#start.screen) < slopOf(p.kind)) return;
      const draft = this.#draft();
      if (!draft) return;
      this.#gesture = this.desk.board.gesture(`Draw ${NAMES[this.name]}`);
      this.#id = this.#gesture.add(draft);
    }
    this.#gesture.update(this.#id, this.#boxTo(p));
    if (!this.#gesture.open) this.#stop();
    this.desk.ask();
  }

  up(p: Press): void {
    const { board } = this.desk;
    if (!this.#start) return;
    if (this.#gesture) {
      this.#gesture.update(this.#id, this.#boxTo(p));
      this.#gesture.commit();
    } else {
      // just a click: one of a handy size, right there
      const draft = this.#draft();
      if (draft) {
        draft.x = p.at.x - draft.w / 2;
        draft.y = p.at.y - draft.h / 2;
        [this.#id] = board.add(draft);
      }
    }
    const id = this.#id;
    this.#stop();
    board.tool = 'select';
    board.select([id]);
  }

  cancel(): void {
    this.#gesture?.cancel();
    this.#stop();
  }

  leave(): void {
    this.#hover = null;
    this.cancel();
  }

  hover(p: Press | null): void {
    const hover = p?.kind === 'pen' ? p.screen : null;
    if (!hover && !this.#hover) return;
    this.#hover = hover;
    this.desk.ask();
  }

  #stop(): void {
    this.#start = null;
    this.#gesture = null;
    this.#guides = [];
    this.desk.ask();
  }

  #draft(): Draft | null {
    return draftOf(this.desk.board, 'shape', this.name, this.#from);
  }

  #snapped(at: Point, off: boolean): Point {
    const reach = SNAP / this.desk.board.camera.z;
    const s = off ? null : snap({ ...at, w: 0, h: 0 }, this.#others, reach);
    this.#guides = s?.guides ?? [];
    return s ? { x: at.x + s.dx, y: at.y + s.dy } : at;
  }

  #boxTo(p: Press): Partial<ShapeObject> {
    const from = this.#from;
    const straight = this.name === 'line' || this.name === 'arrow';
    if (straight) {
      return lineBetween(from, p.shift ? steady(from, p.at) : this.#snapped(p.at, p.alt));
    }
    if (!p.shift) return boxBetween(from, this.#snapped(p.at, p.alt));
    this.#guides = [];
    const side = Math.max(Math.abs(p.at.x - from.x), Math.abs(p.at.y - from.y));
    return boxBetween(from, {
      x: from.x + (p.at.x < from.x ? -side : side),
      y: from.y + (p.at.y < from.y ? -side : side)
    });
  }

  paint(ctx: CanvasRenderingContext2D, _: Camera, colors: Colors): void {
    paintGuides(ctx, this.desk.board.camera, this.#guides, colors);
    if (this.#hover && !this.#start) {
      paintPencilHoverRing(ctx, this.#hover, {
        kind: 'shape',
        color: colors.accent,
        paper: colors.paper,
        radius: 8
      });
    }
  }
}

const NAMES: Readonly<Record<ShapeObject['kind'], string>> = {
  line: 'line',
  arrow: 'arrow',
  rect: 'rectangle',
  ellipse: 'ellipse'
};
