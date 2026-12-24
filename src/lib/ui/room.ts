import { MediaQuery } from 'svelte/reactivity';

/** Whether there is room for the zoom control beside the tools, which are larger for fingers. */
export const besideTools = new MediaQuery('(min-width: 940px) and (pointer: fine), (min-width: 1164px)');
