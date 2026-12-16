/**
 * Subtle organic UI interaction sound effects for the Portfolio Garden.
 * All voices are ephemeral, click-free, and auto-disconnected on end.
 */

export type GardenSfx = {
  playHover: () => void;
  playOpen: () => void;
  playClose: () => void;
};

const HOVER_COOLDOWN_MS = 130;

export function createGardenSfx(
  ctx: AudioContext,
  destination: AudioNode,
  whiteBuffer: AudioBuffer,
): GardenSfx {
  let lastHoverAt = 0;

  const playHover = () => {
    if (ctx.state !== "running") return;
    const nowMs = Date.now();
    if (nowMs - lastHoverAt < HOVER_COOLDOWN_MS) return;
    lastHoverAt = nowMs;

    const now = ctx.currentTime;
    const duration = 0.045;

    const src = ctx.createBufferSource();
    src.buffer = whiteBuffer;
    const maxOffset = Math.max(0, whiteBuffer.duration - duration - 0.05);
    const offset = Math.random() * maxOffset;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(2800 + Math.random() * 1000, now);
    filter.Q.setValueAtTime(3.0, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.026, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(destination);

    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      env.disconnect();
    };

    src.start(now, offset, duration + 0.01);
  };

  const playOpen = () => {
    if (ctx.state !== "running") return;
    const now = ctx.currentTime;
    const duration = 0.125;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.045);

    const overtone = ctx.createOscillator();
    overtone.type = "sine";
    overtone.frequency.setValueAtTime(960, now);
    overtone.frequency.exponentialRampToValueAtTime(1440, now + 0.045);

    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.22, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.042, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);
    env.connect(destination);

    osc.onended = () => {
      osc.disconnect();
      overtone.disconnect();
      overtoneGain.disconnect();
      env.disconnect();
    };

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration + 0.01);
    overtone.stop(now + duration + 0.01);
  };

  const playClose = () => {
    if (ctx.state !== "running") return;
    const now = ctx.currentTime;
    const duration = 0.085;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(580, now);
    osc.frequency.exponentialRampToValueAtTime(410, now + 0.055);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.03, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(destination);

    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };

    osc.start(now);
    osc.stop(now + duration + 0.01);
  };

  return { playHover, playOpen, playClose };
}
