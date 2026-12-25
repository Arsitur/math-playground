import type { Node } from '../ast';
import { call as callBuiltin } from '../num/builtins';
import { alone } from '../num/calculus';
import { isList, isVector, MathError, type Value } from '../value';
import { arithmetic } from './arithmetic';
import { everyMember, type RunningAxis } from './axis';
import { mix, spread, type Code } from './code';
import type { Compiler } from './compile';
import type { Kept, Locals } from './entry';
import type { Env, Frame } from './frame';
import { runningIn } from './gather';
import { newPile } from './pile';

/** `cumsum`: everything up to and including this member. `diff`: from this member to the next. */
export function scan(c: Compiler, name: string, body: Node, env: Env): Code {
  const here = c.code(body, env);
  const running = runningIn(c, body, here, env);
  if (!running.length) return listScan(name, here);
  if (running.length > 1) {
    const names = running.map((e) => e.name).join(' and ');
    throw new MathError(`${names} both run here, and ${name} can only follow one of them.`);
  }
  const [entry] = running;
  if (name === 'diff') {
    const next = c.code(body, { ...env, level: env.level + 1, only: entry });
    return arithmetic(c, '-', next, here);
  }

  const over = env.folded.get(entry);
  const axis = over?.axis ?? entry.axis!;
  const { level } = env;
  const at = (base: number): Env => ({ ...env, folded: new Map(env.folded).set(entry, { axis, base }) });
  const piece = level > 0 ? c.code(body, at(level)) : here;
  let total = runningSum(c, axis, piece, env.frame);
  // nudging x moves everyone to the next member, whose total has one more piece
  const moved = c.hasNudge(entry.name!, entry, env) ? level - (over?.base ?? 0) : 0;
  for (let k = 1; k <= moved; k++) total = arithmetic(c, '+', total, c.code(body, at(level - k)));
  return total;
}

function runningSum(c: Compiler, axis: RunningAxis, body: Code, frame: Frame): Code {
  const kept = new KeptScan(c, axis, body, frame);
  c.kept.push(kept);
  const js =
    body.js && !body.js.bool && !body.reads.length
      ? { pre: '', out: `${c.w.hold(kept)}.data()[${c.w.place([axis])}]` }
      : undefined;
  return { ...mix([body], (v) => kept.data(v)[axis.i], js), axes: [axis] };
}

class KeptScan implements Kept {
  private values: Float64Array | Value[] | undefined;
  private laid = -1;
  private last: readonly Value[] = [];

  constructor(
    private readonly c: Compiler,
    private readonly axis: RunningAxis,
    private readonly body: Code,
    private readonly frame: Frame
  ) {}

  data(v: Locals = new Array(this.frame.size)): Float64Array | Value[] {
    const { axis, body } = this;
    const stale = this.laid !== axis.laid || body.reads.some((slot, k) => this.last[k] !== v[slot]);
    if (this.values && !stale) return this.values;
    this.laid = axis.laid;
    this.last = body.reads.map((slot) => v[slot]);
    this.c.host.spend(axis.n);
    const pile = newPile('sum');
    const run = (w: Locals) => {
      pile.add(body.run(w));
      return pile.total;
    };
    this.values = alone(() => spread([axis], run, v, undefined, everyMember));
    return this.values;
  }

  clear(): () => void {
    const { values, laid, last } = this;
    this.values = undefined;
    return () => {
      this.values = values;
      this.laid = laid;
      this.last = last;
    };
  }
}

/** The same for a list or a vector. */
function listScan(name: string, body: Code): Code {
  return mix([body], (v) => {
    const x = body.run(v);
    if (!isList(x) && !isVector(x)) {
      throw new MathError(`Nothing runs in here. ${name} needs a list, or something like x = 0 → 3.`);
    }
    return callBuiltin(name, [x], { random: () => 0 });
  });
}
