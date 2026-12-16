/**
 * Procedural wind bed + foliage rustle layer.
 * - Wind: looped pink noise through dual-LFO modulated bandpass + lowpass.
 * - Foliage: looped white noise through high-frequency bandpass with organic gust envelopes.
 */

export type WindLayer = {
  startGusts: () => void;
  stopGusts: () => void;
  dispose: () => void;
};

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function createWindLayer(
  ctx: AudioContext,
  destination: AudioNode,
  pinkBuffer: AudioBuffer,
  whiteBuffer: AudioBuffer,
): WindLayer {
  // --- Ambient wind bed ---
  const windSrc = ctx.createBufferSource();
  windSrc.buffer = pinkBuffer;
  windSrc.loop = true;

  const windBand = ctx.createBiquadFilter();
  windBand.type = "bandpass";
  windBand.frequency.value = 320;
  windBand.Q.value = 1.5;

  const windLowpass = ctx.createBiquadFilter();
  windLowpass.type = "lowpass";
  windLowpass.frequency.value = 880;
  windLowpass.Q.value = 0.7;

  const windGain = ctx.createGain();
  windGain.gain.value = 0.15;

  // Dual non-harmonic LFOs modulate filter cutoff for slow, organic air movement.
  const freqLfo1 = ctx.createOscillator();
  freqLfo1.type = "sine";
  freqLfo1.frequency.value = 0.053;
  const freqLfo1Depth = ctx.createGain();
  freqLfo1Depth.gain.value = 135;

  const freqLfo2 = ctx.createOscillator();
  freqLfo2.type = "sine";
  freqLfo2.frequency.value = 0.097;
  const freqLfo2Depth = ctx.createGain();
  freqLfo2Depth.gain.value = 70;

  // Slow amplitude swell for gentle gusts.
  const ampLfo = ctx.createOscillator();
  ampLfo.type = "sine";
  ampLfo.frequency.value = 0.041;
  const ampLfoDepth = ctx.createGain();
  ampLfoDepth.gain.value = 0.045;

  freqLfo1.connect(freqLfo1Depth);
  freqLfo1Depth.connect(windBand.frequency);
  freqLfo2.connect(freqLfo2Depth);
  freqLfo2Depth.connect(windBand.frequency);
  ampLfo.connect(ampLfoDepth);
  ampLfoDepth.connect(windGain.gain);

  windSrc.connect(windBand);
  windBand.connect(windLowpass);
  windLowpass.connect(windGain);
  windGain.connect(destination);

  // --- Foliage rustle layer ---
  const leafSrc = ctx.createBufferSource();
  leafSrc.buffer = whiteBuffer;
  leafSrc.loop = true;
  leafSrc.playbackRate.value = 0.96;

  const leafHighpass = ctx.createBiquadFilter();
  leafHighpass.type = "highpass";
  leafHighpass.frequency.value = 1400;

  const leafBand = ctx.createBiquadFilter();
  leafBand.type = "bandpass";
  leafBand.frequency.value = 3200;
  leafBand.Q.value = 2.6;

  const leafLowpass = ctx.createBiquadFilter();
  leafLowpass.type = "lowpass";
  leafLowpass.frequency.value = 6000;

  const leafGain = ctx.createGain();
  leafGain.gain.value = 0.0025;

  const leafPanner =
    typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;

  leafSrc.connect(leafHighpass);
  leafHighpass.connect(leafBand);
  leafBand.connect(leafLowpass);
  leafLowpass.connect(leafGain);
  if (leafPanner) {
    leafGain.connect(leafPanner);
    leafPanner.connect(destination);
  } else {
    leafGain.connect(destination);
  }

  windSrc.start();
  leafSrc.start();
  freqLfo1.start();
  freqLfo2.start();
  ampLfo.start();

  let gustTimer: ReturnType<typeof setTimeout> | null = null;
  let active = false;

  const scheduleNextGust = (initial = false) => {
    if (!active) return;
    const delayMs = initial ? randomRange(900, 2200) : randomRange(2200, 5200);
    gustTimer = setTimeout(() => {
      gustTimer = null;
      if (!active || ctx.state !== "running") return;

      const now = ctx.currentTime;
      const peakGain = randomRange(0.016, 0.034);
      const attackTc = randomRange(0.14, 0.28);
      const holdSec = randomRange(0.22, 0.45);
      const releaseTc = randomRange(0.32, 0.65);

      leafBand.frequency.setTargetAtTime(randomRange(2500, 4400), now, 0.25);
      if (leafPanner) {
        leafPanner.pan.setTargetAtTime(randomRange(-0.45, 0.45), now, 0.35);
      }

      leafGain.gain.cancelScheduledValues(now);
      leafGain.gain.setValueAtTime(Math.max(leafGain.gain.value, 0.0001), now);
      leafGain.gain.setTargetAtTime(peakGain, now, attackTc);
      leafGain.gain.setTargetAtTime(0.0025, now + holdSec, releaseTc);

      scheduleNextGust(false);
    }, delayMs);
  };

  const stopGusts = () => {
    active = false;
    if (gustTimer !== null) {
      clearTimeout(gustTimer);
      gustTimer = null;
    }
    const now = ctx.currentTime;
    leafGain.gain.cancelScheduledValues(now);
    leafGain.gain.setValueAtTime(Math.max(leafGain.gain.value, 0.0001), now);
    leafGain.gain.setTargetAtTime(0.002, now, 0.12);
  };

  const startGusts = () => {
    if (active) return;
    active = true;
    scheduleNextGust(true);
  };

  const dispose = () => {
    stopGusts();
    for (const node of [windSrc, leafSrc, freqLfo1, freqLfo2, ampLfo]) {
      try {
        node.stop();
      } catch {
        // Ignore if already stopped.
      }
      node.disconnect();
    }
    for (const node of [
      windBand,
      windLowpass,
      windGain,
      freqLfo1Depth,
      freqLfo2Depth,
      ampLfoDepth,
      leafHighpass,
      leafBand,
      leafLowpass,
      leafGain,
      leafPanner,
    ]) {
      node?.disconnect();
    }
  };

  return { startGusts, stopGusts, dispose };
}
