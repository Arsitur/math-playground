import type { Desk } from '../desk';
import type { ToolName } from '../store.svelte';
import { EraserTool } from './eraser';
import { LassoTool } from './lasso';
import { PenTool } from './pen';
import { PlaceTool } from './place';
import { SelectTool } from './select';
import { ShapeTool } from './shape';
import type { Press, Tool } from './tool';

export type { Press, Tool } from './tool';

type Maker = (desk: Desk, name: ToolName) => Tool;

const makers = new Map<ToolName, Maker>([
  ['select', (desk) => new SelectTool(desk)],
  // the board itself pans while the hand is active
  ['hand', () => new HandTool()],
  ['pen', (desk) => new PenTool(desk, 'pen')],
  ['marker', (desk) => new PenTool(desk, 'marker')],
  ['eraser', (desk) => new EraserTool(desk)],
  ['line', (desk) => new ShapeTool(desk, 'line')],
  ['arrow', (desk) => new ShapeTool(desk, 'arrow')],
  ['rect', (desk) => new ShapeTool(desk, 'rect')],
  ['ellipse', (desk) => new ShapeTool(desk, 'ellipse')],
  ['lasso', (desk) => new LassoTool(desk)]
]);

/** Adds a tool that is chosen with `board.tool = name`. Call it before the board is shown. */
export function registerTool(name: ToolName, make: Maker): void {
  makers.set(name, make);
}

/** The tools of one board, made when they are first used. */
export class Toolbox {
  readonly #made = new Map<ToolName, Tool>();
  constructor(readonly desk: Desk) {}

  get(name: ToolName): Tool {
    let tool = this.#made.get(name);
    if (!tool) {
      const make =
        makers.get(name) ??
        (name.startsWith('place:')
          ? (desk: Desk) => new PlaceTool(desk, name)
          : (desk: Desk) => new SelectTool(desk));
      tool = make(this.desk, name);
      this.#made.set(name, tool);
    }
    return tool;
  }
}

class HandTool implements Tool {
  readonly name = 'hand';
  readonly cursor = 'grab';
  down(_: Press): void {}
  move(_: Press): void {}
  up(_: Press): void {}
  cancel(): void {}
}
