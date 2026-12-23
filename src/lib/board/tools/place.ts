import { findKind } from '../../objects/registry';
import { put } from '../create';
import { inOrder, type Desk } from '../desk';
import { boxBetween, distance } from '../geometry';
import { pick } from '../hit';
import type { ToolName } from '../store.svelte';
import type { Box, Camera, ObjectType, Point } from '../types';
import type { Colors } from '../../theme/theme.svelte';
import { reachOf, slopOf, type Press, type Tool } from './tool';

/**
 * Puts a new object of any kind that has `create` on the board. A click gives it its usual size,
 * dragging out a region gives it that size. Then it is entered and the select tool comes back.
 */
export class PlaceTool implements Tool {
  readonly type: ObjectType;
  readonly how: string | undefined;
  #start: Press | null = null;
  #box: Box | null = null;

  constructor(
    readonly desk: Desk,
    readonly name: ToolName
  ) {
    const [type, how] = name.slice('place:'.length).split('/');
    this.type = type as ObjectType;
    this.how = how;
  }

  get cursor(): string {
    return this.type === 'note' ? 'text' : 'crosshair';
  }

  down(p: Press): void {
    this.#start = p;
  }

  move(p: Press): void {
    const start = this.#start;
    if (!start || (!this.#box && distance(p.screen, start.screen) < slopOf(p.kind) * 2)) return;
    this.#box = boxBetween(start.at, p.at);
    this.desk.ask();
  }

  up(p: Press): void {
    const start = this.#start;
    if (!start) return;
    const box = this.#box;
    this.cancel();
    const { board } = this.desk;
    this.desk.now(() => {
      if (box && Math.max(box.w, box.h) * board.camera.z > 24) {
        put(board, this.type, this.how, start.at, this.#roomy(box));
        return;
      }
      const there = this.#sameKindAt(p.at, p);
      if (there) {
        board.tool = 'select';
        board.enter(there, p.at);
      } else put(board, this.type, this.how, p.at);
    });
  }

  cancel(): void {
    this.#start = null;
    this.#box = null;
    this.desk.ask();
  }

  leave(): void {
    this.cancel();
  }

  #roomy(box: Box): Box {
    const min = findKind(this.type)?.min;
    return min ? { ...box, w: Math.max(box.w, min.w), h: Math.max(box.h, min.h) } : box;
  }

  /** Clicking on writing with the text tool means going on there, not writing on top of it. */
  #sameKindAt(at: Point, p: Press): string | null {
    if (this.type !== 'note') return null;
    const { board } = this.desk;
    const found = pick(inOrder(board), at, reachOf(p.kind) / board.camera.z / 2);
    return found?.type === 'note' ? found.id : null;
  }

  paint(ctx: CanvasRenderingContext2D, _: Camera, colors: Colors): void {
    if (!this.#box) return;
    const s = this.desk.board.camera.boxToScreen(this.#box);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, Math.round(s.w), Math.round(s.h), 6);
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = colors.accent;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
}
