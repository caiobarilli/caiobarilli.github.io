import { afterEach, describe, expect, it, vi } from "vitest";
import { GardenAudioEngine } from "./engine";
import { generatePinkNoiseSamples, generateWhiteNoiseSamples } from "./noise";

type FakeParam = {
  value: number;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
};

function createFakeParam(initial = 0): FakeParam {
  const param: FakeParam = {
    value: initial,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    linearRampToValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    exponentialRampToValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    setTargetAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
  };
  return param;
}

function createFakeAudioContext() {
  let state: AudioContextState = "suspended";
  let oscCreated = 0;
  let bufferSourcesCreated = 0;

  const baseNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  });

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    get state() {
      return state;
    },
    destination: baseNode(),
    resume: vi.fn(async () => {
      state = "running";
    }),
    suspend: vi.fn(async () => {
      state = "suspended";
    }),
    close: vi.fn(async () => {
      state = "closed";
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const channelData = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => channelData,
      };
    }),
    createBufferSource: vi.fn(() => {
      bufferSourcesCreated += 1;
      return {
        ...baseNode(),
        buffer: null,
        loop: false,
        playbackRate: createFakeParam(1),
        onended: null as (() => void) | null,
        start: vi.fn(),
        stop: vi.fn(),
      };
    }),
    createGain: vi.fn(() => ({
      ...baseNode(),
      gain: createFakeParam(1),
    })),
    createBiquadFilter: vi.fn(() => ({
      ...baseNode(),
      type: "lowpass",
      frequency: createFakeParam(350),
      Q: createFakeParam(1),
    })),
    createOscillator: vi.fn(() => {
      oscCreated += 1;
      return {
        ...baseNode(),
        type: "sine",
        frequency: createFakeParam(440),
        onended: null as (() => void) | null,
        start: vi.fn(),
        stop: vi.fn(),
      };
    }),
    createStereoPanner: vi.fn(() => ({
      ...baseNode(),
      pan: createFakeParam(0),
    })),
    createDelay: vi.fn(() => ({
      ...baseNode(),
      delayTime: createFakeParam(0),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      ...baseNode(),
      threshold: createFakeParam(-24),
      knee: createFakeParam(30),
      ratio: createFakeParam(12),
      attack: createFakeParam(0.003),
      release: createFakeParam(0.25),
    })),
    counts: () => ({ oscCreated, bufferSourcesCreated }),
  };

  return ctx;
}

describe("procedural noise generators", () => {
  it("generates bounded, finite pink and white noise with continuous loop boundaries", () => {
    for (const samples of [
      generatePinkNoiseSamples(4096),
      generateWhiteNoiseSamples(4096),
    ]) {
      expect(samples).toHaveLength(4096);
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i] ?? 0;
        expect(Number.isFinite(s)).toBe(true);
        peak = Math.max(peak, Math.abs(s));
      }
      expect(peak).toBeGreaterThan(0.5);
      expect(peak).toBeLessThanOrEqual(0.95);

      // Seamless loop crossfade keeps start and end aligned.
      const first = samples[0] ?? 0;
      const last = samples[samples.length - 1] ?? 0;
      expect(Math.abs(first - last)).toBeLessThan(0.25);
    }
  });
});

describe("GardenAudioEngine", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays off and does not create an AudioContext until user interaction", () => {
    const createContext = vi.fn(() => createFakeAudioContext() as unknown as AudioContext);
    const engine = new GardenAudioEngine({ createContext, bufferSeconds: 0.1 });

    expect(engine.getStatus()).toBe("off");
    engine.playHover();
    engine.playOpen();
    engine.playClose();
    expect(createContext).not.toHaveBeenCalled();

    engine.dispose();
  });

  it("transitions off -> initializing -> on, suspends after fade-out, and closes cleanly on dispose", async () => {
    vi.useFakeTimers();
    const fakeCtx = createFakeAudioContext();
    const statuses: string[] = [];

    const engine = new GardenAudioEngine({
      createContext: () => fakeCtx as unknown as AudioContext,
      bufferSeconds: 0.1,
    });
    engine.subscribe(() => statuses.push(engine.getStatus()));

    engine.enable();
    expect(engine.getStatus()).toBe("initializing");
    expect(fakeCtx.resume).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    await Promise.resolve();
    expect(engine.getStatus()).toBe("on");
    expect(statuses).toEqual(["initializing", "on"]);

    // Interaction SFX only fire while running; hover respects cooldown.
    const beforeSfx = fakeCtx.counts();
    engine.playHover();
    engine.playHover(); // blocked by 130ms cooldown
    engine.playOpen();
    engine.playClose();
    const afterSfx = fakeCtx.counts();
    expect(afterSfx.bufferSourcesCreated - beforeSfx.bufferSourcesCreated).toBe(1);
    expect(afterSfx.oscCreated - beforeSfx.oscCreated).toBe(3);

    // Disabling fades out and suspends the context so idle CPU drops to zero.
    engine.disable();
    expect(engine.getStatus()).toBe("off");
    expect(fakeCtx.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(fakeCtx.suspend).toHaveBeenCalledTimes(1);

    engine.dispose();
    expect(fakeCtx.close).toHaveBeenCalledTimes(1);
  });

  it("suspends when tab becomes hidden and resumes smoothly when visible again", async () => {
    vi.useFakeTimers();
    const fakeCtx = createFakeAudioContext();
    const engine = new GardenAudioEngine({
      createContext: () => fakeCtx as unknown as AudioContext,
      bufferSeconds: 0.1,
    });

    engine.enable();
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.getStatus()).toBe("on");

    engine.handleVisibilityChange(true);
    vi.advanceTimersByTime(250);
    expect(fakeCtx.suspend).toHaveBeenCalledTimes(1);

    engine.handleVisibilityChange(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(fakeCtx.resume).toHaveBeenCalledTimes(2);
    expect(engine.getStatus()).toBe("on");

    engine.dispose();
  });

  it("clamps volume between 0 and 100 and ramps master gain smoothly while active", async () => {
    vi.useFakeTimers();
    const fakeCtx = createFakeAudioContext();
    const engine = new GardenAudioEngine({
      createContext: () => fakeCtx as unknown as AudioContext,
      bufferSeconds: 0.1,
    });

    expect(engine.getVolume()).toBe(75);
    engine.setVolume(140);
    expect(engine.getVolume()).toBe(100);
    engine.setVolume(-10);
    expect(engine.getVolume()).toBe(0);
    engine.setVolume(42);
    expect(engine.getVolume()).toBe(42);

    engine.enable();
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.getStatus()).toBe("on");

    const masterNode = fakeCtx.createGain.mock.results[0]?.value as { gain: FakeParam };
    const beforeCalls = masterNode.gain.setTargetAtTime.mock.calls.length;
    engine.setVolume(80);
    expect(masterNode.gain.setTargetAtTime.mock.calls.length).toBe(beforeCalls + 1);
    expect(engine.getVolume()).toBe(80);

    engine.dispose();
  });
});
