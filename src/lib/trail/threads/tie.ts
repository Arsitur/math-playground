import { registerTool, type Press, type Tool } from '../../board/tools';
import { ShapeTool } from '../../board/tools/shape';
import { reachOf, slopOf } from '../../board/tools/tool';
import { inOrder, type Desk } from '../../board/desk';
import { distance } from '../../board/geometry';
import type { BoardObject, Camera } from '../../board/types';
import type { Colors } from '../../theme/theme.svelte';
import { holdAt, ties } from './hold';
import { linkThread } from './make';

/**
 * The arrow tool. An arrow from one thing to another ties them together, so that it stays when
 * they move. With Alt, and everywhere else, it is an arrow like before.
 */
class ArrowTool extends ShapeTool implements Tool {
  #start: Press | null = null;
  #from: BoardObject | null = null;
  #to: BoardObject | null = null;

  constructor(desk: Desk) {
    super(desk, 'arrow');
  }

  override down(p: Press): void {
    super.down(p);
    this.#start = p;
    this.#from = this.#at(p);
  }

  override move(p: Press): void {
    super.move(p);
    this.#look(p);
  }

  override up(p: Press): void {
    this.#look(p);
    const [from, to] = [this.#from, this.#to];
    if (!from || !to) {
      super.up(p);
      this.#stop();
      return;
    }
    const { board } = this.desk;
    // takes the loose arrow back as if it had never been there
    super.cancel();
    this.#stop();
    const [id] = board.add(linkThread(from.id, to.id), { label: 'Tie together' });
    board.tool = 'select';
    board.select([id]);
  }

  override cancel(): void {
    super.cancel();
    this.#stop();
  }

  override paint(ctx: CanvasRenderingContext2D, camera: Camera, colors: Colors): void {
    if (!this.#to) {
      super.paint(ctx, camera, colors);
      return;
    }
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.5;
    for (const held of [this.#from, this.#to]) {
      if (!held) continue;
      const { x, y, w, h } = this.desk.board.camera.boxToScreen(held);
      ctx.beginPath();
      ctx.roundRect(x - 5, y - 5, w + 10, h + 10, 10);
      ctx.stroke();
    }
  }

  /** What the arrow would hold on to at its end, if it were let go now. */
  #look(p: Press): void {
    this.#to = null;
    if (!this.#start || p.alt || distance(p.screen, this.#start.screen) < slopOf(p.kind)) return;
    const to = this.#at(p);
    if (ties(this.#from, to)) this.#to = to;
  }

  #at(p: Press): BoardObject | null {
    const { board } = this.desk;
    // not the arrow itself, which is on the board while it is being drawn
    return holdAt(inOrder(board), p.at, reachOf(p.kind) / board.camera.z);
  }

  #stop(): void {
    this.#start = this.#from = this.#to = null;
    this.desk.ask();
  }
}

registerTool('arrow', (desk) => new ArrowTool(desk));
