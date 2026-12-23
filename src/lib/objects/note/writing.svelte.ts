import type { Editing } from './editing';

/** The note that is being written in, for the buttons that belong to it. */
class Writing {
  now: Editing | null = $state.raw(null);
}

export const writing = new Writing();
