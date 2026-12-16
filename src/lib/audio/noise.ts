/**
 * Pure procedural noise generators for Web Audio API buffers.
 * Zero dependencies, deterministic PRNG option, and seamless loop crossfade.
 */

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Applies a short cosine crossfade across the loop boundary (overlap-add from
 * tail into head, plus 16-sample edge taper) so looped AudioBufferSourceNodes
 * never click at wrap-around.
 */
function applyLoopCrossfade(samples: Float32Array, fadeFraction = 0.05): Float32Array {
  const len = samples.length;
  const fadeLen = Math.min(Math.floor(len * fadeFraction), Math.floor(len / 4));
  if (fadeLen <= 1) return samples;

  for (let i = 0; i < fadeLen; i++) {
    const t = i / fadeLen;
    const fadeIn = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const fadeOut = 1 - fadeIn;
    const tailIndex = len - fadeLen + i;
    samples[i] = (samples[i] ?? 0) * fadeIn + (samples[tailIndex] ?? 0) * fadeOut;
  }

  const edge = Math.min(16, Math.floor(fadeLen / 2));
  for (let i = 0; i < edge; i++) {
    const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / edge);
    samples[i] = (samples[i] ?? 0) * w;
    samples[len - 1 - i] = (samples[len - 1 - i] ?? 0) * w;
  }

  return samples;
}

function normalizeSamples(samples: Float32Array, targetPeak = 0.9): Float32Array {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i] ?? 0);
    if (abs > maxAbs) maxAbs = abs;
  }
  if (maxAbs <= 0) return samples;
  const scale = targetPeak / maxAbs;
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (samples[i] ?? 0) * scale;
  }
  return samples;
}

/**
 * Generates white noise in [-targetPeak, targetPeak] with seamless loop edges.
 */
export function generateWhiteNoiseSamples(length: number, seed = 0x51a7c0de): Float32Array {
  const rand = createPrng(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = rand() * 2 - 1;
  }
  return normalizeSamples(applyLoopCrossfade(out), 0.9);
}

/**
 * Generates pink noise (-3 dB/octave) using Paul Kellet's 7-stage filter,
 * normalized and crossfaded for click-free looping.
 */
export function generatePinkNoiseSamples(length: number, seed = 0x9e3779b9): Float32Array {
  const rand = createPrng(seed);
  const out = new Float32Array(length);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  // Warm up the filter state so the start of the buffer has natural pink spectrum.
  for (let i = 0; i < 64; i++) {
    const white = rand() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    b6 = white * 0.115926;
  }

  for (let i = 0; i < length; i++) {
    const white = rand() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    out[i] = pink * 0.11;
  }

  return normalizeSamples(applyLoopCrossfade(out), 0.9);
}

export function createMonoAudioBuffer(ctx: AudioContext, samples: Float32Array): AudioBuffer {
  const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
  buffer.getChannelData(0).set(samples);
  return buffer;
}
