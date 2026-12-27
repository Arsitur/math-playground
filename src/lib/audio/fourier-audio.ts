/**
 * Native Web Audio API synthesizer for listening to 1D curves as periodic waveforms.
 *
 * Strictly zero external dependencies (no Tone.js). Enforces a hard gain ceiling,
 * smooth attack/release ramps, and an automatic stop timer so a forgotten tab never
 * drones indefinitely.
 */

export const MAX_SAFE_GAIN = 0.22;
export const DEFAULT_BASE_HZ = 220;
export const DEFAULT_HARMONICS = 48;
export const MAX_PLAY_MS = 12_000;
export const RAMP_SEC = 0.025;

export interface SampleWaveOptions {
  from?: number;
  to?: number;
  harmonics?: number;
  samples?: number;
}

export interface WaveCoefficients {
  real: Float32Array<ArrayBuffer>;
  imag: Float32Array<ArrayBuffer>;
  silent: boolean;
}

export interface PlayOptions {
  freq?: number;
  gain?: number;
  maxMs?: number;
}

export interface AudioParamLike {
  value: number;
  cancelScheduledValues(cancelTime: number): void;
  setValueAtTime(value: number, startTime: number): void;
  linearRampToValueAtTime(value: number, endTime: number): void;
}

export interface AudioNodeLike {
  connect?(destination: AudioNodeLike): unknown;
  disconnect?(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  frequency: AudioParamLike;
  setPeriodicWave(wave: PeriodicWave): void;
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  currentTime: number;
  state: AudioContextState | string;
  destination: AudioNodeLike;
  resume(): Promise<void> | void;
  createPeriodicWave(
    real: Float32Array<ArrayBuffer>,
    imag: Float32Array<ArrayBuffer>,
    constraints?: PeriodicWaveConstraints
  ): PeriodicWave;
  createOscillator(): OscillatorNodeLike;
  createGain(): GainNodeLike;
}

/**
 * Samples `f` uniformly across `[from, to)` and computes normalized DFT Fourier
 * coefficients compatible with `AudioContext.createPeriodicWave(real, imag)`.
 */
export function samplePeriodicWave(
  f: (t: number) => number,
  opts?: SampleWaveOptions
): WaveCoefficients {
  const from = opts?.from ?? 0;
  const to = opts?.to ?? 2 * Math.PI;
  const harmonics = Math.max(1, Math.min(64, Math.round(opts?.harmonics ?? DEFAULT_HARMONICS)));
  const samples = Math.max(8, Math.round(opts?.samples ?? 256));

  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);

  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    return { real, imag, silent: true };
  }

  const values = new Float64Array(samples);
  const valid = new Uint8Array(samples);
  const span = to - from;
  let sum = 0;
  let validCount = 0;

  for (let i = 0; i < samples; i++) {
    const t = from + (span * i) / samples;
    let y: number;
    try {
      y = f(t);
    } catch {
      continue;
    }
    if (!Number.isFinite(y)) continue;
    values[i] = y;
    valid[i] = 1;
    sum += y;
    validCount++;
  }

  if (validCount === 0) {
    return { real, imag, silent: true };
  }

  const mean = sum / validCount;
  const step = (2 * Math.PI) / samples;
  const scale = 2 / validCount;
  let peak = 0;

  for (let k = 1; k <= harmonics; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < samples; i++) {
      if (!valid[i]) continue;
      const y = values[i] - mean;
      const angle = k * step * i;
      re += y * Math.cos(angle);
      im += y * Math.sin(angle);
    }
    const a = re * scale;
    const b = im * scale;
    real[k] = a;
    imag[k] = b;
    const mag = Math.hypot(a, b);
    if (mag > peak) peak = mag;
  }

  real[0] = 0;
  imag[0] = 0;

  if (!Number.isFinite(peak) || peak < 1e-6) {
    real.fill(0);
    imag.fill(0);
    return { real, imag, silent: true };
  }

  for (let k = 1; k <= harmonics; k++) {
    real[k] /= peak;
    imag[k] /= peak;
  }

  return { real, imag, silent: false };
}

function defaultCreateContext(): AudioContextLike | null {
  const host = globalThis as typeof globalThis & {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/** Manages a single active oscillator playing a periodic waveform with live updates. */
export class FourierPlayer {
  readonly #createContext: () => AudioContextLike | null;
  #ctx: AudioContextLike | null = null;
  #osc: OscillatorNodeLike | null = null;
  #gain: GainNodeLike | null = null;
  #activeId: string | null = null;
  #autoStopTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #listeners = new Set<(activeId: string | null) => void>();

  constructor(createContext?: () => AudioContextLike) {
    this.#createContext = createContext ?? defaultCreateContext;
  }

  get activeId(): string | null {
    return this.#activeId;
  }

  subscribe(fn: (activeId: string | null) => void): () => void {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  play(id: string, wave: WaveCoefficients, opts?: PlayOptions): boolean {
    if (wave.silent) {
      this.stop();
      return false;
    }

    if (this.#activeId !== null) {
      this.stop();
    }

    const ctx = this.#ensureContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }

    const freq =
      opts?.freq !== undefined && Number.isFinite(opts.freq)
        ? Math.max(20, Math.min(4000, opts.freq))
        : DEFAULT_BASE_HZ;
    const gainValue =
      opts?.gain !== undefined && Number.isFinite(opts.gain)
        ? Math.max(0, Math.min(MAX_SAFE_GAIN, opts.gain))
        : MAX_SAFE_GAIN;
    const maxMs =
      opts?.maxMs !== undefined && Number.isFinite(opts.maxMs)
        ? Math.max(50, Math.min(MAX_PLAY_MS, opts.maxMs))
        : MAX_PLAY_MS;

    const now = ctx.currentTime;
    const periodic = ctx.createPeriodicWave(wave.real, wave.imag);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.frequency.setValueAtTime(freq, now);
    osc.setPeriodicWave(periodic);

    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(gainValue, now + RAMP_SEC);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);

    this.#osc = osc;
    this.#gain = gain;
    this.#activeId = id;
    this.#autoStopTimer = setTimeout(() => {
      if (this.#activeId === id) this.stop(id);
    }, maxMs);

    this.#emit();
    return true;
  }

  /** Swaps the active PeriodicWave in place without restarting the oscillator. */
  update(id: string, wave: WaveCoefficients): boolean {
    if (this.#activeId !== id || !this.#ctx || !this.#osc) return false;
    if (wave.silent) {
      this.stop(id);
      return false;
    }
    const periodic = this.#ctx.createPeriodicWave(wave.real, wave.imag);
    this.#osc.setPeriodicWave(periodic);
    return true;
  }

  stop(id?: string): void {
    if (id !== undefined && this.#activeId !== id) return;

    if (this.#autoStopTimer !== null) {
      clearTimeout(this.#autoStopTimer);
      this.#autoStopTimer = null;
    }

    const osc = this.#osc;
    const gain = this.#gain;
    const ctx = this.#ctx;
    const wasActive = this.#activeId !== null;

    this.#osc = null;
    this.#gain = null;
    this.#activeId = null;

    if (osc && gain && ctx) {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + RAMP_SEC);
        osc.stop(now + RAMP_SEC + 0.005);
      } catch {
        // node may already have stopped
      }
      setTimeout(() => {
        try {
          osc.disconnect();
        } catch {
          // ignore disconnect errors on torn-down nodes
        }
        try {
          gain.disconnect();
        } catch {
          // ignore disconnect errors on torn-down nodes
        }
      }, Math.ceil(RAMP_SEC * 1000) + 20);
    }

    if (wasActive) this.#emit();
  }

  #ensureContext(): AudioContextLike | null {
    if (!this.#ctx) {
      this.#ctx = this.#createContext();
    }
    return this.#ctx;
  }

  #emit(): void {
    for (const fn of this.#listeners) fn(this.#activeId);
  }
}

export const fourierAudio = new FourierPlayer();
