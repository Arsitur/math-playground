import { describe, expect, it } from 'vitest';
import {
  Batch,
  fits,
  inputsOf,
  machineOf,
  moved,
  placesOf,
  REACH,
  remember,
  samplesFrom,
  samplesOf,
  sizeOf,
  startOf,
  strideOf,
  Trainer,
  type Activation,
  type Plan,
  type SampleKind,
  type Samples
} from '../../../src/lib/math/net';
import { seeded } from '../../../src/lib/math/num/builtins';

const KINDS: SampleKind[] = ['circle', 'xor', 'moons', 'spiral', 'line', 'curve'];
const ACTIVATIONS: Activation[] = ['tanh', 'relu', 'sigmoid', 'linear'];

/** Any samples at all, for a network of any shape. */
function anySamples({ layers }: Plan, count: number): Samples {
  const random = seeded('any');
  const make = (n: number) => Float64Array.from({ length: n * count }, () => 4 * random() - 2);
  return { count, inputs: make(layers[0]), targets: make(layers[layers.length - 1]) };
}

const lossOf = (plan: Plan, params: Float64Array, samples: Samples): number => {
  const batch = new Batch(plan, samples.count);
  batch.forward(params, samples.inputs);
  return batch.loss(samples.targets);
};

describe('the numbers of a network', () => {
  it('are weights and then biases, layer by layer', () => {
    expect(sizeOf([2, 3, 1])).toBe(2 * 3 + 3 + 3 + 1);
    expect(placesOf([2, 3, 1])).toEqual([
      { from: 2, to: 3, weights: 0, biases: 6 },
      { from: 3, to: 1, weights: 9, biases: 12 }
    ]);
    expect(sizeOf([4])).toBe(0);
  });

  it('mean what they say', () => {
    // tanh(1·x − 2·y + 0.5) · 3 − 1
    const run = machineOf({ layers: [2, 1, 1], activation: 'tanh' }, [1, -2, 0.5, 3, -1]);
    expect(run(0.3, -0.2)).toBeCloseTo(3 * Math.tanh(0.3 + 0.4 + 0.5) - 1, 14);
    const relu = machineOf({ layers: [1, 2, 1], activation: 'relu' }, [1, -1, 0, 0, 1, 1, 0]);
    expect([relu(-3), relu(0), relu(2)]).toEqual([3, 0, 2]);
    const two = machineOf({ layers: [1, 2], activation: 'tanh' }, [2, 3, 1, 0]);
    expect(two(2)).toEqual([5, 6]);
  });

  it('fit when there are as many as the layers need', () => {
    expect(fits([2, 1], [1, 2, 3])).toBe(true);
    expect(fits([2, 1], [1, 2])).toBe(false);
    expect(fits([2, 1], [1, NaN, 3])).toBe(false);
  });

  it('are the same for the same seed', () => {
    const plan: Plan = { layers: [2, 8, 8, 1], activation: 'tanh' };
    expect(startOf(plan, 'a')).toEqual(startOf(plan, 'a'));
    expect(startOf(plan, 'a')).not.toEqual(startOf(plan, 'b'));
    expect(startOf(plan, 'a').every(Number.isFinite)).toBe(true);
  });
});

describe('forward and backward', () => {
  it('says the same for many as for each alone', () => {
    for (const activation of ACTIVATIONS) {
      const plan: Plan = { layers: [2, 5, 3, 2], activation };
      const params = startOf(plan, 'many');
      const { count, inputs } = anySamples(plan, 7);
      const all = new Batch(plan, count).forward(params, inputs);
      const run = machineOf(plan, params);
      for (let s = 0; s < count; s++) {
        const one = run(inputs[s], inputs[count + s]) as number[];
        expect(one[0]).toBeCloseTo(all[s], 12);
        expect(one[1]).toBeCloseTo(all[count + s], 12);
      }
    }
  });

  it('finds the slopes that small differences find', () => {
    for (const activation of ACTIVATIONS) {
      for (const layers of [[1, 1], [2, 4, 1], [1, 5, 3, 1], [3, 4, 4, 2]]) {
        const plan: Plan = { layers, activation };
        const samples = anySamples(plan, 9);
        const params = startOf(plan, `slopes ${layers}`);
        const batch = new Batch(plan, samples.count);
        batch.forward(params, samples.inputs);
        const slopes = batch.backward(params, samples.targets).slice();
        for (let k = 0; k < params.length; k++) {
          const h = 1e-6;
          const at = (x: number) => {
            const near = params.slice();
            near[k] += x;
            return lossOf(plan, near, samples);
          };
          const measured = (at(h) - at(-h)) / (2 * h);
          expect(Math.abs(slopes[k] - measured)).toBeLessThan(1e-6 * (1 + Math.abs(measured)));
        }
      }
    }
  });
});

describe('learning', () => {
  const plans: Record<SampleKind, number[]> = {
    circle: [2, 4, 1],
    xor: [2, 4, 1],
    moons: [2, 4, 1],
    spiral: [2, 8, 8, 1],
    line: [1, 1],
    curve: [1, 6, 1]
  };

  it('lowers the loss of everything there is to learn', () => {
    for (const kind of KINDS) {
      for (const way of ['descent', 'adam'] as const) {
        const plan: Plan = { layers: plans[kind], activation: 'tanh' };
        const samples = samplesOf(kind, 0.1, 1);
        const trainer = new Trainer(plan, startOf(plan, 'learn'), samples, { way, rate: 0.05 });
        const before = trainer.loss;
        for (let k = 0; k < 400; k++) trainer.step();
        expect(trainer.loss, `${kind} ${way}`).toBeLessThan(0.95 * before);
        expect(trainer.loss).toBeCloseTo(lossOf(plan, trainer.params, samples), 12);
      }
    }
  });

  it('goes the same way from the same start', () => {
    const plan: Plan = { layers: [2, 4, 1], activation: 'tanh' };
    const run = () => {
      const how = { way: 'descent', rate: 0.1 } as const;
      const trainer = new Trainer(plan, startOf(plan, 'same'), samplesOf('xor', 0.1, 5), how);
      for (let k = 0; k < 50; k++) trainer.step();
      return trainer.params;
    };
    expect(run()).toEqual(run());
  });

  it('is a step down the slope, as long as the learning rate says', () => {
    const plan: Plan = { layers: [1, 1], activation: 'linear' };
    const samples = { count: 1, inputs: Float64Array.of(2), targets: Float64Array.of(1) };
    // the loss is (2w + b − 1)², with slopes 4(2w + b − 1) and 2(2w + b − 1)
    const trainer = new Trainer(plan, [1, 0], samples, { way: 'descent', rate: 0.1 });
    trainer.step();
    expect(trainer.params[0]).toBeCloseTo(1 - 0.1 * 4, 14);
    expect(trainer.params[1]).toBeCloseTo(0 - 0.1 * 2, 14);
  });

  it('notices when the steps are too large', () => {
    const plan: Plan = { layers: [2, 4, 1], activation: 'tanh' };
    const how = { way: 'descent', rate: 5 } as const;
    const trainer = new Trainer(plan, startOf(plan, 'large'), samplesOf('circle', 0.1, 1), how);
    let outcome = trainer.step();
    for (let k = 0; k < 500 && outcome === 'going'; k++) outcome = trainer.step();
    expect(outcome).toBe('blown');
  });

  it('notices when there is nothing left to gain', () => {
    const plan: Plan = { layers: [1, 1], activation: 'linear' };
    const how = { way: 'descent', rate: 0.05 } as const;
    const trainer = new Trainer(plan, startOf(plan, 'end'), samplesOf('line', 0.2, 1), how);
    let outcome = trainer.step();
    while (outcome === 'going' && trainer.steps < 20_000) outcome = trainer.step();
    expect(outcome).toBe('settled');
  });

  it('goes on with what Adam remembers', () => {
    const plan: Plan = { layers: [2, 4, 1], activation: 'tanh' };
    const samples = samplesOf('moons', 0.1, 1);
    const how = { way: 'adam', rate: 0.03 } as const;
    const whole = new Trainer(plan, startOf(plan, 'go'), samples, how);
    for (let k = 0; k < 40; k++) whole.step();
    const first = new Trainer(plan, startOf(plan, 'go'), samples, how);
    for (let k = 0; k < 20; k++) first.step();
    const second = new Trainer(plan, first.params, samples, { ...how, memory: first.memory });
    for (let k = 0; k < 20; k++) second.step();
    expect(second.params).toEqual(whole.params);
  });
});

describe('changing the layers', () => {
  const before: Plan = { layers: [2, 4, 1], activation: 'tanh' };
  const params = startOf(before, 'old');
  const says = (plan: Plan, numbers: Float64Array) => machineOf(plan, numbers)(0.7, -1.1) as number;

  it('changes nothing at first when a neuron joins', () => {
    const after: Plan = { layers: [2, 6, 1], activation: 'tanh' };
    const next = moved(params, before, after, 'new');
    expect(next).toHaveLength(sizeOf(after.layers));
    expect(says(after, next)).toBeCloseTo(says(before, params), 12);
  });

  it('keeps the neurons that stay', () => {
    const next = moved(params, before, { layers: [2, 3, 1], activation: 'tanh' }, 'new');
    expect([...next.slice(0, 6)]).toEqual([...params.slice(0, 6)]);
  });

  it('keeps the first layer when another one comes after it', () => {
    const next = moved(params, before, { layers: [2, 4, 4, 1], activation: 'tanh' }, 'new');
    expect([...next.slice(0, 12)]).toEqual([...params.slice(0, 12)]);
    expect(next.every(Number.isFinite)).toBe(true);
  });

  it('works for any two networks', () => {
    const shapes = [[2, 1], [1, 1], [1, 3, 1], [2, 8, 8, 1], [2, 2, 5, 3, 1]];
    for (const a of shapes) {
      for (const b of shapes) {
        const from: Plan = { layers: a, activation: 'relu' };
        const next = moved(startOf(from, 'a'), from, { layers: b, activation: 'relu' }, 'b');
        expect(fits(b, next), `${a} to ${b}`).toBe(true);
      }
    }
  });
});

describe('what there is to learn', () => {
  it('is the same for the same seed, and inside the picture', () => {
    for (const kind of KINDS) {
      const samples = samplesOf(kind, 0.2, 7);
      expect(samplesOf(kind, 0.2, 7)).toEqual(samples);
      expect(samplesOf(kind, 0.2, 8).inputs).not.toEqual(samples.inputs);
      expect(samples.inputs).toHaveLength(inputsOf(kind) * samples.count);
      expect(samples.inputs.every((x) => Math.abs(x) <= REACH)).toBe(true);
      expect(samples.targets.every(Number.isFinite)).toBe(true);
    }
  });

  it('has as many points of one kind as of the other', () => {
    for (const kind of ['circle', 'xor', 'moons', 'spiral'] as const) {
      const { targets, count } = samplesOf(kind, 0, 3);
      expect(targets.reduce((sum, t) => sum + t, 0)).toBe(0);
      expect(targets.every((t) => Math.abs(t) === 1)).toBe(true);
      expect(count).toBe(200);
    }
  });

  it('moves the same points further with more noise', () => {
    const [calm, some, more] = [0, 0.1, 0.2].map((noise) => samplesOf('curve', noise, 2));
    expect(some.inputs).toEqual(calm.inputs);
    for (let k = 0; k < calm.count; k++) {
      const a = some.targets[k] - calm.targets[k];
      expect(more.targets[k] - calm.targets[k]).toBeCloseTo(2 * a, 12);
    }
  });

  it('can come from a function', () => {
    const one = samplesFrom((x) => x ** 2, 1, [-1, 1], 0, 0)!;
    expect(one.inputs[0]).toBe(-1);
    expect(one.inputs[one.count - 1]).toBe(1);
    one.inputs.forEach((x, k) => expect(one.targets[k]).toBeCloseTo(x * x, 14));
    const two = samplesFrom((x, y) => x - 2 * y, 2, [0, 3], 0, 0)!;
    for (let k = 0; k < two.count; k++) {
      expect(two.targets[k]).toBeCloseTo(two.inputs[k] - 2 * two.inputs[two.count + k], 14);
    }
  });

  it('leaves out the places where a function has no value', () => {
    const { count, inputs } = samplesFrom(Math.log, 1, [-3, 3], 0, 0)!;
    expect(count).toBe(50);
    expect(inputs.every((x) => x > 0)).toBe(true);
    expect(samplesFrom(() => NaN, 2, [-3, 3], 0, 0)).toBeNull();
  });
});

describe('the losses that are kept', () => {
  const learn = (steps: number) => {
    let history: readonly number[] = [];
    for (let step = 0; step <= steps; step++) history = remember(history, step, step);
    return history;
  };

  it('are all of them at first, and then every other one', () => {
    expect(learn(5)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const steps of [255, 256, 257, 1000, 5000]) {
      const history = learn(steps);
      const stride = strideOf(steps);
      expect(history.length).toBeLessThanOrEqual(256);
      expect(history.length).toBe(Math.floor(steps / stride) + 1);
      history.forEach((loss, k) => expect(loss).toBe(k * stride));
    }
  });

  it('are made up for when they are missing', () => {
    expect(remember([], 3, 0.5)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(remember([3, 2, 1, 0], 2, 9)).toEqual([3, 2, 9]);
  });
});
