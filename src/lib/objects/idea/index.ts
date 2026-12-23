import Frame from '@lucide/svelte/icons/frame';
import { register } from '../registry';
import Bar from './Bar.svelte';
import View from './View.svelte';

register<'idea'>({
  type: 'idea',
  label: 'Idea',
  icon: Frame,
  view: View,
  bar: Bar,
  resize: 'free',
  min: { w: 120, h: 80 },
  // going inside an idea means naming it: what it holds can be reached at any time
  inside: true,
  create: (at, init) => ({
    type: 'idea',
    title: '',
    mood: 'none',
    color: 'ink',
    w: 520,
    h: 360,
    x: at.x,
    y: at.y,
    ...init
  }),
  words: (object) => object.title
});
