/**
 * Procedural birdsong synthesizer with sparse stochastic scheduling,
 * soft FM vibrato/trills, stereo placement, and a lightweight open-air echo send.
 */

export type BirdLayer = {
  start: () => void;
  stop: () => void;
  dispose: () => void;
};

type Syllable = {
  offset: number;
  duration: number;
  startFreq: number;
  endFreq: number;
  fmRate: number;
  fmDepth: number;
  gain: number;
};

const MAX_ACTIVE_VOICES = 2;

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function buildBirdPhrase(): Syllable[] {
  const variant = Math.floor(Math.random() * 3);
  const transpose = randomRange(0.92, 1.12);

  if (variant === 0) {
    // Gentle two-note ascending garden chirp.
    return [
      {
        offset: 0,
        duration: 0.085,
        startFreq: 2700 * transpose,
        endFreq: 3650 * transpose,
        fmRate: 26,
        fmDepth: 65,
        gain: 0.028,
      },
      {
        offset: 0.145,
        duration: 0.11,
        startFreq: 3100 * transpose,
        endFreq: 4200 * transpose,
        fmRate: 30,
        fmDepth: 85,
        gain: 0.032,
      },
    ];
  }

  if (variant === 1) {
    // Soft three-syllable warble.
    return [
      {
        offset: 0,
        duration: 0.065,
        startFreq: 3300 * transpose,
        endFreq: 2850 * transpose,
        fmRate: 22,
        fmDepth: 45,
        gain: 0.024,
      },
      {
        offset: 0.1,
        duration: 0.075,
        startFreq: 3050 * transpose,
        endFreq: 3900 * transpose,
        fmRate: 34,
        fmDepth: 90,
        gain: 0.029,
      },
      {
        offset: 0.21,
        duration: 0.095,
        startFreq: 3750 * transpose,
        endFreq: 3200 * transpose,
        fmRate: 20,
        fmDepth: 55,
        gain: 0.025,
      },
    ];
  }

  // Single delicate trill.
  return [
    {
      offset: 0,
      duration: 0.12,
      startFreq: 2550 * transpose,
      endFreq: 3450 * transpose,
      fmRate: 38,
      fmDepth: 110,
      gain: 0.027,
    },
  ];
}

export function createBirdLayer(ctx: AudioContext, destination: AudioNode): BirdLayer {
  // Shared subtle open-air echo bus for distance & depth.
  const bus = ctx.createGain();
  bus.gain.value = 1;

  const dry = ctx.createGain();
  dry.gain.value = 0.85;

  const delay = ctx.createDelay(0.5);
  delay.delayTime.value = 0.17;

  const echoFilter = ctx.createBiquadFilter();
  echoFilter.type = "lowpass";
  echoFilter.frequency.value = 2300;

  const feedback = ctx.createGain();
  feedback.gain.value = 0.18;

  const wet = ctx.createGain();
  wet.gain.value = 0.24;

  bus.connect(dry);
  dry.connect(destination);

  bus.connect(delay);
  delay.connect(echoFilter);
  echoFilter.connect(feedback);
  feedback.connect(delay);
  echoFilter.connect(wet);
  wet.connect(destination);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let activeVoices = 0;

  const triggerBird = () => {
    if (!active || ctx.state !== "running" || activeVoices >= MAX_ACTIVE_VOICES) return;

    const now = ctx.currentTime + 0.02;
    const phrase = buildBirdPhrase();
    const pan = randomRange(-0.65, 0.65);

    const panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = pan;
      panner.connect(bus);
    }

    const voiceTarget: AudioNode = panner ?? bus;
    activeVoices += 1;

    let remaining = phrase.length;
    const releaseVoice = () => {
      remaining -= 1;
      if (remaining <= 0) {
        activeVoices = Math.max(0, activeVoices - 1);
        panner?.disconnect();
      }
    };

    for (const syl of phrase) {
      const t0 = now + syl.offset;
      const tEnd = t0 + syl.duration;

      const carrier = ctx.createOscillator();
      carrier.type = "sine";
      carrier.frequency.setValueAtTime(syl.startFreq, t0);
      carrier.frequency.exponentialRampToValueAtTime(syl.endFreq, tEnd);

      const mod = ctx.createOscillator();
      mod.type = "sine";
      mod.frequency.setValueAtTime(syl.fmRate, t0);

      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(syl.fmDepth, t0);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(syl.gain, t0 + Math.min(0.016, syl.duration * 0.25));
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(env);
      env.connect(voiceTarget);

      carrier.onended = () => {
        carrier.disconnect();
        mod.disconnect();
        modGain.disconnect();
        env.disconnect();
        releaseVoice();
      };

      mod.start(t0);
      carrier.start(t0);
      mod.stop(tEnd + 0.02);
      carrier.stop(tEnd + 0.02);
    }
  };

  const scheduleNext = (initial = false) => {
    if (!active) return;
    const delayMs = initial ? randomRange(1600, 3200) : randomRange(5500, 14000);
    timer = setTimeout(() => {
      timer = null;
      if (!active) return;
      triggerBird();
      scheduleNext(false);
    }, delayMs);
  };

  const start = () => {
    if (active) return;
    active = true;
    scheduleNext(true);
  };

  const stop = () => {
    active = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const dispose = () => {
    stop();
    for (const node of [bus, dry, delay, echoFilter, feedback, wet]) {
      node.disconnect();
    }
  };

  return { start, stop, dispose };
}
