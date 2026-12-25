import type { Sight } from '../../draw/sight';

/** Why there is nothing to see of a line in a drawing, or not all of it. */
export interface Unseen {
  say: string;
  /** Shows more, so that it can be seen. */
  show?: () => void;
}

/** In words, for something that is there but cannot be seen, and for what is nowhere at all. */
export function wordsFor(
  sight: Sight | undefined,
  { isEquation, show }: { isEquation: boolean; show: () => void }
): Unseen | undefined {
  switch (sight) {
    case 'shadow':
      return { say: 'Seen from above: its third coordinate is not shown.' };
    case 'thin':
      return { say: 'Its two sides only touch, and that is not drawn in space.' };
    case 'outside':
      return { say: 'Out of sight.', show };
    case 'nowhere':
      return { say: isEquation ? 'No solutions found.' : 'Undefined everywhere here.' };
    case 'soon':
      return { say: 'Still being drawn.' };
    case 'partly':
      return { say: 'Some of it takes too long to draw.' };
    case 'roughly':
      return { say: 'Drawn only roughly, the rest takes too long.' };
    case 'never':
      return { say: 'This takes too long to draw.' };
    default:
      return undefined;
  }
}
