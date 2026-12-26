import type { Fun, Node } from '../ast';
import type { Line } from '../world-types';
import type { Entry } from './entry';
import { inputsOf, kindOf, type Inputs } from './kinds';
import { isCombined, undoneIn, withInputs } from './reread';

interface Names {
  lookup(name: string, from: Line): Entry | undefined;
}

/**
 * A function written without its input as one that has it: `f′` is `x ↦ f′(x)`, `f g` is
 * `x ↦ f(x) g(x)`, and so is `f + x` with an `x` that means the input as well. Undefined for
 * everything that is no function.
 */
export function asFunction(node: Node, line: Line, names: Names, inputs?: Inputs): Fun | undefined {
  if (node.k === 'fun') return node;
  const params = inputsOf(node, line, names, inputs);
  if (!params.length) return undefined;
  const body = withInputs(node, params, (n) => kindOf(n, line, names, inputs));
  return { k: 'fun', params: [...params], body, at: node.at };
}

/** The same for functions made of others only: `f`, `f′` and `x ↦ x²` stay what they are. */
export function combined(node: Node, line: Line, names: Names, inputs?: Inputs): Fun | undefined {
  return isCombined(node) || undoneIn(node) ? asFunction(node, line, names, inputs) : undefined;
}

/**
 * `f` where a quantity is expected means `f(x)`, at whatever `x` is: in `∫ f dx`, `d/dx f`, `df`
 * and `d(fg)`.
 */
export const applied = (node: Node, line: Line, names: Names, inputs?: Inputs): Node =>
  (node.k !== 'fun' && asFunction(node, line, names, inputs)?.body) || node;
