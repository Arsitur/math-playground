/** Small neural networks: what they are made of, what they learn from, and how. */

export { Batch, machineOf, type Samples } from './batch';
export { remember, strideOf } from './history';
export { bell, fits, moved, placesOf, sizeOf, startOf, type Activation, type Place, type Plan } from './plan';
export { inputsOf, REACH, samplesFrom, samplesOf, type SampleKind } from './samples';
export { Trainer, type Memory, type Outcome, type Way } from './trainer';
