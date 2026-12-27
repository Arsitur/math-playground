import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BASE_HZ,
  DEFAULT_HARMONICS,
  FourierPlayer,
  MAX_PLAY_MS,
  MAX_SAFE_GAIN,
  RAMP_SEC,
  samplePeriodicWave,
  type AudioContextLike,
  type AudioParamLike,
  type GainNodeLike,
  type OscillatorNodeLike
} from '../../../src/lib/audio/fourier-audio';

function makeFakeContext() {
  const oscillators: (OscillatorNodeLike & {
    frequency: AudioParamLike & {
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    setPeriodicWave: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  })[] = [];

  const gains: (GainNodeLike & {
    gain: AudioParamLike & {
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  })[] = [];

  const waves: { real: Float32Array; imag: Float32Array; token: PeriodicWave }[] = [];

  const makeParam = (initial = 0) => {
    const p: AudioParamLike & {
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    } = {
      value: initial,
      cancelScheduledValues: vi.fn<(cancelTime: number) => void>(),
      setValueAtTime: vi.fn((v: number) => {
        p.value = v;
      }),
      linearRampToValueAtTime: vi.fn((v: number) => {
        p.value = v;
      })
    };
    return p;
  };

  const ctx: AudioContextLike & {
    resume: ReturnType<typeof vi.fn>;
    createPeriodicWave: ReturnType<typeof vi.fn>;
    createOscillator: ReturnType<typeof vi.fn>;
    createGain: ReturnType<typeof vi.fn>;
  } = {
    currentTime: 1,
    state: 'suspended',
    destination: {},
    resume: vi.fn(() => {
      ctx.state = 'running';
      return Promise.resolve();
    }),
    createPeriodicWave: vi.fn((real: Float32Array, imag: Float32Array) => {
      const token = {} as PeriodicWave;
      waves.push({ real: new Float32Array(real), imag: new Float32Array(imag), token });
      return token;
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        frequency: makeParam(DEFAULT_BASE_HZ),
        setPeriodicWave: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain = {
        gain: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn()
      };
      gains.push(gain);
      return gain;
    })
  };

  return { ctx, oscillators, gains, waves };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('samplePeriodicWave', () => {
  it('captures sin(t) in imag[1] with zero DC and unit peak', () => {
    const wave = samplePeriodicWave((t) => Math.sin(t));
    expect(wave.silent).toBe(false);
    expect(wave.real.length).toBe(DEFAULT_HARMONICS + 1);
    expect(wave.imag.length).toBe(DEFAULT_HARMONICS + 1);
    expect(wave.real[0]).toBe(0);
    expect(wave.imag[0]).toBe(0);
    expect(wave.imag[1]).toBeCloseTo(1, 5);
    expect(Math.abs(wave.real[1])).toBeLessThan(1e-5);
    expect(Math.abs(wave.imag[2])).toBeLessThan(1e-5);
  });

  it('captures cos(3t) in real[3]', () => {
    const wave = samplePeriodicWave((t) => 4 * Math.cos(3 * t) + 7);
    expect(wave.silent).toBe(false);
    expect(wave.real[0]).toBe(0);
    expect(wave.imag[0]).toBe(0);
    expect(wave.real[3]).toBeCloseTo(1, 5);
    expect(Math.abs(wave.imag[3])).toBeLessThan(1e-5);
    expect(Math.abs(wave.real[1])).toBeLessThan(1e-5);
  });

  it('marks constant and NaN functions as silent', () => {
    const flat = samplePeriodicWave(() => 5);
    expect(flat.silent).toBe(true);
    expect(flat.real.every((v) => v === 0)).toBe(true);
    expect(flat.imag.every((v) => v === 0)).toBe(true);

    const nan = samplePeriodicWave(() => Number.NaN);
    expect(nan.silent).toBe(true);
  });

  it('skips non-finite samples and clamps harmonics to 1..64', () => {
    const holey = samplePeriodicWave((t) => (Math.abs(t - 1) < 0.05 ? Number.NaN : Math.sin(t)), {
      harmonics: 999
    });
    expect(holey.silent).toBe(false);
    expect(holey.real.length).toBe(65);
    expect(holey.imag[1]).toBeGreaterThan(0.9);
  });
});

describe('FourierPlayer', () => {
  it('clamps gain to MAX_SAFE_GAIN, ramps smoothly, and notifies subscribers', () => {
    vi.useFakeTimers();
    const { ctx, oscillators, gains } = makeFakeContext();
    const player = new FourierPlayer(() => ctx);
    const seen: (string | null)[] = [];
    const unsub = player.subscribe((id) => seen.push(id));

    const wave = samplePeriodicWave((t) => Math.sin(t));
    expect(player.play('row-1', wave, { gain: 0.99, freq: 330 })).toBe(true);
    expect(player.activeId).toBe('row-1');
    expect(seen).toEqual(['row-1']);
    expect(ctx.resume).toHaveBeenCalledTimes(1);

    const gain = gains[0];
    expect(gain.gain.setValueAtTime).toHaveBeenCalledWith(0, 1);
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(MAX_SAFE_GAIN, 1 + RAMP_SEC);
    expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(330, 1);
    expect(oscillators[0].start).toHaveBeenCalledWith(1);

    unsub();
    player.stop('row-1');
    expect(player.activeId).toBeNull();
    expect(seen).toEqual(['row-1']);
  });

  it('auto-stops after MAX_PLAY_MS', () => {
    vi.useFakeTimers();
    const { ctx, oscillators, gains } = makeFakeContext();
    const player = new FourierPlayer(() => ctx);

    player.play('row-auto', samplePeriodicWave((t) => Math.sin(t)));
    expect(player.activeId).toBe('row-auto');

    vi.advanceTimersByTime(MAX_PLAY_MS - 1);
    expect(player.activeId).toBe('row-auto');

    vi.advanceTimersByTime(1);
    expect(player.activeId).toBeNull();
    expect(oscillators[0].stop).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(100);
    expect(oscillators[0].disconnect).toHaveBeenCalledTimes(1);
    expect(gains[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('swaps PeriodicWave live via update() without recreating the oscillator', () => {
    vi.useFakeTimers();
    const { ctx, oscillators, waves } = makeFakeContext();
    const player = new FourierPlayer(() => ctx);

    const sinWave = samplePeriodicWave((t) => Math.sin(t));
    const cos3Wave = samplePeriodicWave((t) => Math.cos(3 * t));

    player.play('row-live', sinWave);
    expect(oscillators).toHaveLength(1);
    expect(waves).toHaveLength(1);

    expect(player.update('other-row', cos3Wave)).toBe(false);
    expect(player.update('row-live', cos3Wave)).toBe(true);
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0].setPeriodicWave).toHaveBeenCalledTimes(2);
    expect(oscillators[0].setPeriodicWave).toHaveBeenLastCalledWith(waves[1].token);
  });

  it('stops and disconnects cleanly on stop()', () => {
    vi.useFakeTimers();
    const { ctx, oscillators, gains } = makeFakeContext();
    const player = new FourierPlayer(() => ctx);

    player.play('row-stop', samplePeriodicWave((t) => Math.sin(t)));
    player.stop('wrong-id');
    expect(player.activeId).toBe('row-stop');

    player.stop('row-stop');
    expect(player.activeId).toBeNull();
    expect(oscillators[0].stop).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(Math.ceil(RAMP_SEC * 1000) + 25);
    expect(oscillators[0].disconnect).toHaveBeenCalledTimes(1);
    expect(gains[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('does not start playback for silent waves', () => {
    const { ctx, oscillators } = makeFakeContext();
    const player = new FourierPlayer(() => ctx);

    expect(player.play('flat', samplePeriodicWave(() => 2))).toBe(false);
    expect(player.activeId).toBeNull();
    expect(oscillators).toHaveLength(0);
  });
});
