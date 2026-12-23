import Image from '@lucide/svelte/icons/image';
import { register } from '../registry';
import View from './View.svelte';

// Made by dropping, pasting or choosing a file, so there is no `create`: see `board/pictures.ts`.
register({
  type: 'image',
  label: 'Picture',
  icon: Image,
  view: View,
  resize: 'keep',
  min: { w: 24, h: 24 }
});
