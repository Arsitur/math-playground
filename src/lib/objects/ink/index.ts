import Pen from '@lucide/svelte/icons/pen-line';
import { register } from '../registry';

// Painted by `board/ink-layer.ts`, so there is no component.
register({
  type: 'ink',
  label: 'Stroke',
  icon: Pen,
  // scaling the two sides differently would flatten the width of the pen
  resize: 'keep',
  min: { w: 4, h: 4 }
});
