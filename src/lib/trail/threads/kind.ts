import Spline from '@lucide/svelte/icons/spline';
import { register } from '../../objects/registry';

register<'thread'>({
  type: 'thread',
  label: 'Thread',
  icon: Spline,
  resize: 'none',
  // going inside means writing on it
  inside: true,
  rename: (thread, fresh) =>
    thread.lines
      ? { ...thread, lines: thread.lines.map(([was, is]) => [fresh(was), fresh(is)]) }
      : thread
});
