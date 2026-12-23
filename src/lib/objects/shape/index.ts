import Shapes from '@lucide/svelte/icons/shapes';
import type { ShapeObject } from '../../board/types';
import { register } from '../registry';
import Bar from './Bar.svelte';
import View from './View.svelte';

/** What a click with each tool gives, before it is resized. */
const SIZES: Readonly<Record<ShapeObject['kind'], { w: number; h: number }>> = {
  line: { w: 160, h: 0 },
  arrow: { w: 160, h: 0 },
  rect: { w: 160, h: 100 },
  ellipse: { w: 120, h: 120 }
};
const isShape = (how: string | undefined): how is ShapeObject['kind'] =>
  how !== undefined && how in SIZES;

register<'shape'>({
  type: 'shape',
  label: 'Shape',
  icon: Shapes,
  view: View,
  bar: Bar,
  resize: 'free',
  min: { w: 4, h: 4 },
  /** `how` is one of the kinds of shape. */
  create(at, init, how) {
    const kind = isShape(how) ? how : (init?.kind ?? 'rect');
    return {
      type: 'shape',
      kind,
      color: 'ink',
      size: 2,
      fill: false,
      dash: false,
      flip: [false, false],
      ...SIZES[kind],
      x: at.x,
      y: at.y,
      ...init
    };
  }
});
