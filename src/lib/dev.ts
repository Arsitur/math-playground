import { board, keeper, live } from './board/current.svelte';
import { newId } from './board/ids';
import { readObjects } from './board/validate';
import { layoutOf } from './objects/net/layout';
import { mathNode } from './objects/note/doc';
import { fitPlane } from './objects/plane/fit';
import { scenes } from './objects/plane/scene.svelte';
import { windowOf } from './objects/plane/window';
import { findKind, kindOf, register } from './objects/registry';
import { newRow } from './objects/rows/rows';
import { waysFor } from './objects/see';
import { Lens, Room } from './objects/space/lens';
import { scenes as spaces } from './objects/space/scene.svelte';
import { theme } from './theme/theme.svelte';

/**
 * What can be reached from the console, and by the tests, as `window.playground`. Only in
 * development: importing a file there by its address gives a second copy of it once it was edited.
 */
export const playground = {
  board,
  /** The boards that come with the app. */
  examples: () => import('./examples'),
  live,
  Lens,
  Room,
  theme,
  keeper,
  findKind,
  fitPlane,
  kindOf,
  layoutOf,
  mathNode,
  newId,
  newRow,
  readObjects,
  register,
  scenes,
  spaces,
  waysFor,
  windowOf
};
