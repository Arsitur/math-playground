import { findKind } from '../../objects/registry';
import { put } from '../create';
import type { Desk } from '../desk';
import {
  boundsOf,
  boxBetween,
  centreOf,
  contains,
  distance,
  grow,
  overlaps,
  steady
} from '../geometry';
import { pick, within } from '../hit';
import { homeOf, isIdea, withContents } from '../ideas';
import { paintGuides } from '../overlay';
import {
  CURSORS,
  endOf,
  frameOf,
  handlePoint,
  handlesOf,
  lineBetween,
  resized,
  type HandleName
} from '../resize';
import { ALL, movingLines, snap, type Guide } from '../snap';
import type { Gesture } from '../store.svelte';
import type { BoardObject, Box, Camera, Point, ShapeObject } from '../types';
import type { Colors } from '../../theme/theme.svelte';
import { reachOf, slopOf, type PointerKind, type Press, type Tool, type Under } from './tool';

/** How close things have to come to snap, in CSS pixels. */
const SNAP = 6;
/** Dragging this close to an edge of the screen moves the board along, in CSS pixels. */
const EDGE = 28;

type Doing =
  /** Pressed, and it could still become a click. */
  | { k: 'pressed'; start: Press; hit: BoardObject | null; handle: HandleName | null; late: boolean }
  | {
      k: 'move';
      gesture: Gesture;
      from: Map<string, Point>;
      box: Box;
      others: Box[];
      start: Point;
    }
  | {
      k: 'resize';
      gesture: Gesture;
      handle: HandleName;
      from: BoardObject[];
      others: Box[];
      start: Point;
    }
  | { k: 'region'; start: Point; before: readonly string[]; box: Box };

/** Picks things up, moves and resizes them, and goes inside them. */
export class SelectTool implements Tool {
  readonly name = 'select';
  #doing: Doing | null = null;
  #last: Press | null = null;
  #guides: Guide[] = [];
  #cursor = 'default';
  #drifting = false;
  /** The idea that what is being moved would belong to if it were dropped now. */
  #home: string | null = null;

  constructor(readonly desk: Desk) {}

  get cursor(): string {
    return this.#cursor;
  }
  /** True from the moment something is really being dragged. */
  get dragging(): boolean {
    return this.#doing !== null && this.#doing.k !== 'pressed';
  }

  down(p: Press): void {
    const { board } = this.desk;
    this.#last = p;
    const handle = board.inside === null ? this.#handleAt(p.screen, p.kind) : null;
    const hit = handle ? null : this.#hit(p);
    if (board.inside !== null && hit?.id !== board.inside) board.leave();

    let late = false;
    if (!handle) {
      const add = p.shift || p.mod;
      if (!hit) {
        if (!add) board.select([]);
      } else if (!board.selection.includes(hit.id)) {
        board.select(add ? [...board.selection, hit.id] : [hit.id]);
      } else late = true;
    }
    this.#doing = { k: 'pressed', start: p, hit, handle, late };
    this.desk.ask();
  }

  move(p: Press): void {
    this.#last = p;
    const doing = this.#doing;
    if (!doing) return;
    if (doing.k === 'pressed') {
      if (distance(p.screen, doing.start.screen) < slopOf(p.kind)) return;
      this.#begin(doing);
    }
    this.#follow(p);
    this.#drift();
  }

  up(p: Press): void {
    const doing = this.#doing;
    if (!doing) return;
    if (doing.k === 'pressed') this.#click(doing, p);
    else {
      this.#follow(p);
      if (doing.k === 'move' || doing.k === 'resize') doing.gesture.commit();
    }
    this.#end();
  }

  cancel(): void {
    const doing = this.#doing;
    if (doing?.k === 'move' || doing?.k === 'resize') doing.gesture.cancel();
    else if (doing?.k === 'region') this.desk.board.select(doing.before);
    this.#end();
  }

  hover(p: Press | null): void {
    if (this.#doing) return;
    this.#cursor = 'default';
    if (!p) return;
    const { board } = this.desk;
    if (board.inside === null) {
      const handle = this.#handleAt(p.screen, p.kind);
      const hit = handle ? null : this.#hit(p);
      if (handle) this.#cursor = CURSORS[handle];
      else if (hit && board.selection.includes(hit.id)) this.#cursor = 'move';
    }
  }

  #end(): void {
    this.#doing = null;
    this.#guides = [];
    this.#home = null;
    this.desk.ask();
  }

  // ——— a click ———

  #click({ start, hit, handle, late }: Extract<Doing, { k: 'pressed' }>, p: Press): void {
    const { board } = this.desk;
    if (handle) {
      // a double click on the side of a text box lets it be as wide as its text again
      const only = board.selection.length === 1 ? board.objects.get(board.selection[0]) : null;
      if (start.clicks === 2 && only?.type === 'note' && only.fixed) {
        board.update(only.id, { fixed: false }, 'Fit to text');
      } else if (start.clicks === 2 && only) this.desk.now(() => board.enter(only.id, p.at));
      return;
    }
    if (!hit) {
      if (start.clicks === 2 && !start.shift) this.desk.now(() => put(board, 'note', 'math', p.at));
      return;
    }
    // fingers and pencils choose a thing first, and go into it with the next tap, however late
    const isAlone = late && board.selection.length === 1 && !start.shift && !start.mod;
    const goesIn = start.clicks >= 2 || (start.kind !== 'mouse' && isAlone);
    if (goesIn && findKind(hit.type)?.inside) {
      this.desk.now(() => board.enter(hit.id, p.at));
    } else if (late) {
      if (start.shift || start.mod) board.toggle(hit.id);
      else if (board.inside === null) board.select([hit.id]);
    }
  }

  #hit(p: Press): BoardObject | null {
    return this.under(p.screen, p.on, p.kind);
  }

  /** What is at a point of the screen. Anywhere on something selected counts as on it. */
  under(screen: Point, on: Under, kind: PointerKind = 'mouse'): BoardObject | null {
    const { board } = this.desk;
    if (on.title) return board.objects.get(on.title) ?? null;
    const at = board.camera.toBoard(screen);
    const reach = reachOf(kind) / board.camera.z;
    // Pad query slightly so thick shape borders (size / 2 outside the box) stay reachable.
    const found = pick(this.#inRegion(grow({ x: at.x, y: at.y, w: 0, h: 0 }, reach + 16)), at, reach);
    if (found && board.selection.includes(found.id)) return found;
    for (const id of board.selection) {
      const o = board.objects.get(id);
      if (o && o.type !== 'idea' && contains(grow(o, reach / 2), at)) return o;
    }
    // what somebody is busy with is drawn above its neighbours, whatever its place is
    const seen = on.object === null ? undefined : board.objects.get(on.object);
    return seen && findKind(seen.type)?.reaches && found?.type !== 'ink' ? seen : found;
  }

  // ——— a drag ———

  #begin({ start, hit, handle }: Extract<Doing, { k: 'pressed' }>): void {
    const { board } = this.desk;
    if (handle) {
      const from = this.#selected();
      const ids = new Set(from.map((o) => o.id));
      this.#doing = {
        k: 'resize',
        gesture: board.gesture('Resize'),
        handle,
        from,
        others: this.#others(ids),
        start: start.at
      };
    } else if (hit) {
      if (!board.selection.includes(hit.id)) board.select([...board.selection, hit.id]);
      const ids = withContents(board.selection, board.objects.values());
      const from = new Map<string, Point>();
      for (const id of ids) {
        const o = board.objects.get(id);
        if (o && o.type !== 'thread') from.set(id, { x: o.x, y: o.y });
      }
      this.#doing = {
        k: 'move',
        gesture: board.gesture('Move'),
        from,
        box: boundsOf(this.#selected()) ?? { ...start.at, w: 0, h: 0 },
        others: this.#others(ids),
        start: start.at
      };
    } else {
      this.#doing = {
        k: 'region',
        start: start.at,
        before: start.shift || start.mod ? board.selection : [],
        box: { ...start.at, w: 0, h: 0 }
      };
    }
  }

  #follow(p: Press): void {
    const doing = this.#doing;
    if (!doing || doing.k === 'pressed') return;
    const { board } = this.desk;
    const d = { x: p.at.x - doing.start.x, y: p.at.y - doing.start.y };
    const reach = SNAP / board.camera.z;

    if (doing.k === 'region') {
      doing.box = boxBetween(doing.start, p.at);
      const found = within(this.#inRegion(doing.box), doing.box);
      board.select([...doing.before, ...found]);
    } else if (doing.k === 'move') {
      if (p.shift) {
        // along one axis only
        if (Math.abs(d.x) > Math.abs(d.y)) d.y = 0;
        else d.x = 0;
      }
      const box = { ...doing.box, x: doing.box.x + d.x, y: doing.box.y + d.y };
      const lines = { x: p.shift && d.x === 0 ? OFF : ALL, y: p.shift && d.y === 0 ? OFF : ALL };
      const to = p.alt ? STAY : snap(box, doing.others, reach, lines);
      this.#guides = to.guides;
      board.batch(() => {
        for (const [id, at] of doing.from) {
          doing.gesture.update(id, { x: at.x + d.x + to.dx, y: at.y + d.y + to.dy });
        }
      });
      this.#home = this.#homeOfMoved(doing.from);
      if (!doing.gesture.open) this.#end();
    } else {
      this.#resize(doing, d, p, reach);
      if (!doing.gesture.open) this.#end();
    }
    this.desk.ask();
  }

  #resize(doing: Extract<Doing, { k: 'resize' }>, d: Point, p: Press, reach: number): void {
    const { board } = this.desk;
    const { handle, from, gesture } = doing;
    if (handle === 'a' || handle === 'b') {
      const line = from[0] as ShapeObject;
      const fixed = endOf(line, handle === 'a' ? 'b' : 'a');
      const loose = endOf(line, handle);
      const free = { x: loose.x + d.x, y: loose.y + d.y };
      const to = p.shift ? steady(fixed, free) : free;
      const s = p.alt || p.shift ? STAY : snap({ ...to, w: 0, h: 0 }, doing.others, reach);
      this.#guides = s.guides;
      const end = { x: to.x + s.dx, y: to.y + s.dy };
      gesture.update(line.id, handle === 'a' ? lineBetween(end, fixed) : lineBetween(fixed, end));
      return;
    }
    const alone = from.length === 1;
    const keep = p.shift;
    const box = boundsOf(from)!;
    let to = d;
    this.#guides = [];
    // things that keep their proportions would be pulled apart by snapping both sides
    if (!p.alt && alone && !keep && findKind(from[0].type)?.resize !== 'keep') {
      const s = snap(moved(box, handle, d), doing.others, reach, movingLines(handle));
      to = { x: d.x + s.dx, y: d.y + s.dy };
      this.#guides = s.guides;
    }
    const patches = resized(from, handle, to, keep);
    board.batch(() => {
      for (const [id, patch] of patches) gesture.update(id, patch);
      const along = new Set(from.map(({ id }) => id));
      for (const before of from) {
        const now = board.objects.get(before.id);
        const isSame = now?.w === before.w && now.h === before.h;
        if (now && !isSame) findKind(now.type)?.resized?.(now, before, gesture, along);
      }
    });
  }

  /** While the pointer is held at an edge, the board keeps moving under it. */
  #drift(): void {
    if (this.#drifting || !this.#last) return;
    const step = () => {
      this.#drifting = false;
      const p = this.#last;
      if (!p || !this.dragging) return;
      const { camera } = this.desk.board;
      const { w, h } = camera.screen;
      const pull = (at: number, size: number) => {
        const past = at < EDGE ? at - EDGE : at > size - EDGE ? at - size + EDGE : 0;
        return Math.max(-EDGE, Math.min(EDGE, past)) * 0.5;
      };
      const [dx, dy] = [pull(p.screen.x, w), pull(p.screen.y, h)];
      if (dx === 0 && dy === 0) return;
      camera.panBy(-dx, -dy);
      this.#last = { ...p, at: camera.toBoard(p.screen) };
      this.#follow(this.#last);
      this.#drift();
    };
    if (typeof requestAnimationFrame === 'undefined') return;
    this.#drifting = true;
    requestAnimationFrame(step);
  }

  #inRegion(region: Box): BoardObject[] {
    const { board } = this.desk;
    const objects: BoardObject[] = [];
    for (const id of board.spatial.query(region)) {
      const o = board.objects.get(id);
      if (o) objects.push(o);
    }
    objects.sort((a, b) => board.orderIndex(a.id) - board.orderIndex(b.id));
    return objects;
  }

  #selected(): BoardObject[] {
    const { board } = this.desk;
    return board.selection
      .map((id) => board.objects.get(id))
      .filter((o): o is BoardObject => o !== undefined && o.type !== 'thread');
  }

  /** Boxes to line up with: what is on screen and not moving itself. Ink is too irregular. */
  #others(moving: ReadonlySet<string>): Box[] {
    const { board } = this.desk;
    const view = board.camera.view;
    const boxes: Box[] = [];
    for (const o of board.objects.values()) {
      if (moving.has(o.id) || o.type === 'thread' || o.type === 'ink') continue;
      if (overlaps(o, view)) boxes.push(o);
    }
    return boxes.length > 200 ? [] : boxes;
  }

  #homeOfMoved(from: ReadonlyMap<string, Point>): string | null {
    const { board } = this.desk;
    const ideas = [...board.objects.values()].filter(isIdea).filter((i) => !from.has(i.id));
    if (ideas.length === 0) return null;
    const first = board.objects.get(board.selection[0]);
    return first && !isIdea(first) ? homeOf(first, ideas) : null;
  }

  // ——— handles ———

  #handleAt(screen: Point, kind: PointerKind): HandleName | null {
    const { board } = this.desk;
    if (board.tool !== 'select') return null;
    const objects = this.#selected();
    const names = handlesOf(objects);
    const box = names.length > 0 ? boundsOf(objects) : null;
    if (!box) return null;
    const raw = board.camera.boxToScreen(box);
    const s = frameOf(raw, objects);
    const radius = kind === 'mouse' ? 8 : kind === 'pen' ? 12 : 22;
    const line = names[0] === 'a' ? objects[0] : undefined;
    const small = !line && Math.min(s.w, s.h) < 48;
    const inside =
      screen.x >= raw.x &&
      screen.x <= raw.x + raw.w &&
      screen.y >= raw.y &&
      screen.y <= raw.y + raw.h;
    if (small && inside) return null;
    let best: HandleName | null = null;
    let closest = Infinity;
    for (const name of names) {
      // Skip side handles on short axes so dragging tiny objects never accidentally resizes them.
      if (!line && (name === 'n' || name === 's') && s.w < 44) continue;
      if (!line && (name === 'e' || name === 'w') && s.h < 44) continue;
      const at = line ? board.camera.toScreen(handlePoint(box, name, line)) : handlePoint(s, name);
      const d = this.#toHandle(screen, at, name, s);
      if (d > radius || d >= closest) continue;
      // on something small, the middle is for moving it
      const c = centreOf(s);
      const middle = Math.abs(screen.x - c.x) < s.w / 4 && Math.abs(screen.y - c.y) < s.h / 4;
      if (middle && !line) continue;
      best = name;
      closest = d;
    }
    return best;
  }

  /** Corners are points; a side can be taken anywhere along it. */
  #toHandle(p: Point, at: Point, name: HandleName, s: Box): number {
    if (name.length === 2 || name === 'a' || name === 'b') return distance(p, at);
    if (name === 'n' || name === 's') {
      return p.x > s.x && p.x < s.x + s.w ? Math.abs(p.y - at.y) + 1 : Infinity;
    }
    return p.y > s.y - 4 && p.y < s.y + s.h + 4 ? Math.abs(p.x - at.x) + 1 : Infinity;
  }

  // ——— on top of the board ———

  paint(ctx: CanvasRenderingContext2D, _: Camera, colors: Colors): void {
    const { board } = this.desk;
    const { camera } = board;
    if (this.#home) {
      const idea = board.objects.get(this.#home);
      if (idea) {
        const s = camera.boxToScreen(idea);
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(s.x, s.y, s.w, s.h, 16 * camera.z);
        ctx.stroke();
      }
    }
    paintGuides(ctx, camera, this.#guides, colors);
    if (this.#doing?.k === 'region') {
      const s = camera.boxToScreen(this.#doing.box);
      ctx.fillStyle = colors.accent;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, Math.round(s.w), Math.round(s.h));
    }
  }
}

const OFF = [false, false, false] as const;
const STAY = { dx: 0, dy: 0, guides: [] as Guide[] };

/** A box with the sides of a handle moved, for snapping them. */
function moved(box: Box, handle: HandleName, d: Point): Box {
  const x0 = box.x + (handle.includes('w') ? d.x : 0);
  const y0 = box.y + (handle.includes('n') ? d.y : 0);
  const x1 = box.x + box.w + (handle.includes('e') ? d.x : 0);
  const y1 = box.y + box.h + (handle.includes('s') ? d.y : 0);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
