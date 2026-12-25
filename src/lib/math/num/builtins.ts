/** Every function in `names.ts`, by name. */

import { builtin } from '../names';
import { MathError, type Value } from '../value';
import { Args, type Ctx, type Table } from './builtin/args';
import { chance } from './builtin/chance';
import { each } from './builtin/each';
import { families } from './builtin/families';
import { learning } from './builtin/learning';
import { numbers } from './builtin/numbers';
import { ofHalfTurns, real } from './builtin/real';
import { shapes } from './builtin/shapes';
import { vectors } from './builtin/vectors';

export { seeded } from './builtin/chance';
export { ofHalfTurns, real };
export type { Ctx };

/** Those that take their arguments as they are. The others are in `real`. */
const WHOLE: Table = {
  ...numbers,
  ...families,
  ...vectors,
  ...shapes,
  ...chance,
  ...learning
};

export const implemented: ReadonlySet<string> = new Set([
  ...Object.keys(real),
  ...Object.keys(WHOLE)
]);

/** Works out `name(…args)` for plain values. What runs has been taken apart by the engine. */
export function call(name: string, args: readonly Value[], ctx: Ctx): Value {
  const info = builtin(name);
  if (!info) throw new MathError(`There is no function called ${name}.`);
  const [least, most] = info.args;
  if (args.length < least || args.length > most) {
    throw new MathError(`Write it as ${info.sig}: ${info.about}.`);
  }
  const a = new Args(info, args, ctx);
  return info.how === 'each' ? each(a) : WHOLE[name](a);
}
