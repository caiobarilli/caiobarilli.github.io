import { createBirdLayer, type BirdLayer } from "./birds";
import {
  createMonoAudioBuffer,
  generatePinkNoiseSamples,
  generateWhiteNoiseSamples,
} from "./noise";
import { createGardenSfx, type GardenSfx } from "./sfx";
import { createWindLayer, type WindLayer } from "./wind";

export type AudioStatus = "off" | "initializing" | "on";

type AudioContextConstructor = new () => AudioContext;

export type GardenAudioEngineOptions = {
  createContext?: () => AudioContext | null;
  bufferSeconds?: number;
  initialVolume?: number;
};

const DEFAULT_BUFFER_SECONDS = 4;
export const DEFAULT_GARDEN_VOLUME = 75;
const MAX_MASTER_GAIN = 1.0;
const FADE_IN_TC = 0.3;
const FADE_OUT_TC = 0.11;
const VOLUME_CHANGE_TC = 0.045;
const SUSPEND_AFTER_FADEOUT_MS = 420;
const VISIBILITY_FADEOUT_TC = 0.06;
const VISIBILITY_SUSPEND_MS = 220;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GARDEN_VOLUME;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function defaultCreateContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor: AudioContextConstructor | undefined =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Ctor) return null;
  return new Ctor();
}

function rampGain(
  param: AudioParam,
  ctx: AudioContext,
  target: number,
  timeConstant: number,
): void {
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(Math.max(param.value, 0.0001), now);
  param.setTargetAtTime(target, now, timeConstant);
}

export class GardenAudioEngine {
  private readonly createContext: () => AudioContext | null;
  private readonly bufferSeconds: number;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private windLayer: WindLayer | null = null;
  private birdLayer: BirdLayer | null = null;
  private sfx: GardenSfx | null = null;

  private status: AudioStatus = "off";
  private volume: number;
  private desiredOn = false;
  private pausedByVisibility = false;
  private opGeneration = 0;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  constructor(options: GardenAudioEngineOptions = {}) {
    this.createContext = options.createContext ?? defaultCreateContext;
    this.bufferSeconds = options.bufferSeconds ?? DEFAULT_BUFFER_SECONDS;
    this.volume = clampVolume(options.initialVolume ?? DEFAULT_GARDEN_VOLUME);
  }

  getStatus(): AudioStatus {
    return this.status;
  }

  getVolume(): number {
    return this.volume;
  }

  private targetMasterGain(): number {
    if (this.volume <= 0) return 0.0001;
    // Slight perceptual curve (power 1.35) so lower percentages feel natural.
    return Math.max(0.0001, Math.pow(this.volume / 100, 1.35) * MAX_MASTER_GAIN);
  }

  setVolume(next: number): void {
    const clamped = clampVolume(next);
    if (clamped === this.volume) return;
    this.volume = clamped;

    if (this.ctx && this.masterGain && this.status === "on" && !this.pausedByVisibility) {
      rampGain(this.masterGain.gain, this.ctx, this.targetMasterGain(), VOLUME_CHANGE_TC);
    }

    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setStatus(next: AudioStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private ensureGraph(ctx: AudioContext): void {
    if (this.masterGain) return;

    const master = ctx.createGain();
    master.gain.value = 0.0001;

    if (typeof ctx.createDynamicsCompressor === "function") {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 3;
      comp.attack.value = 0.015;
      comp.release.value = 0.25;
      master.connect(comp);
      comp.connect(ctx.destination);
      this.compressor = comp;
    } else {
      master.connect(ctx.destination);
    }

    const sampleCount = Math.max(1024, Math.floor(ctx.sampleRate * this.bufferSeconds));
    const pinkBuffer = createMonoAudioBuffer(ctx, generatePinkNoiseSamples(sampleCount));
    const whiteBuffer = createMonoAudioBuffer(ctx, generateWhiteNoiseSamples(sampleCount));

    this.masterGain = master;
    this.windLayer = createWindLayer(ctx, master, pinkBuffer, whiteBuffer);
    this.birdLayer = createBirdLayer(ctx, master);
    this.sfx = createGardenSfx(ctx, master, whiteBuffer);
  }

  /**
   * Must be invoked synchronously inside a user gesture handler (click/tap)
   * so iOS Safari unlocks AudioContext without blocking.
   */
  enable(): void {
    if (this.status === "on" || this.status === "initializing") return;

    this.clearSuspendTimer();
    this.desiredOn = true;
    this.pausedByVisibility = false;
    const gen = ++this.opGeneration;

    // Create & resume synchronously inside the user gesture call stack.
    let ctx = this.ctx;
    const isColdStart = !ctx;
    if (!ctx) {
      try {
        ctx = this.createContext();
      } catch {
        ctx = null;
      }
      if (!ctx) {
        this.desiredOn = false;
        this.setStatus("off");
        return;
      }
      this.ctx = ctx;
    }

    this.setStatus("initializing");

    const resumePromise =
      ctx.state !== "running" && typeof ctx.resume === "function"
        ? ctx.resume().catch(() => {})
        : Promise.resolve();

    const finishInit = () => {
      if (gen !== this.opGeneration || !this.desiredOn || !this.ctx) return;

      this.ensureGraph(this.ctx);

      const finalize = () => {
        if (gen !== this.opGeneration || !this.desiredOn || !this.ctx || !this.masterGain) return;
        this.windLayer?.startGusts();
        this.birdLayer?.start();
        rampGain(this.masterGain.gain, this.ctx, this.targetMasterGain(), FADE_IN_TC);
        this.setStatus("on");
      };

      void resumePromise.then(finalize);
    };

    if (isColdStart && typeof requestAnimationFrame === "function") {
      // Yield one paint frame on cold start so the discrete loader renders
      // before building the noise buffers on slower mobile devices.
      requestAnimationFrame(finishInit);
    } else {
      finishInit();
    }
  }

  disable(): void {
    this.desiredOn = false;
    this.pausedByVisibility = false;
    this.opGeneration += 1;
    this.clearSuspendTimer();

    if (this.status === "off") return;

    this.windLayer?.stopGusts();
    this.birdLayer?.stop();

    const ctx = this.ctx;
    const master = this.masterGain;
    if (ctx && master && ctx.state === "running") {
      rampGain(master.gain, ctx, 0.0001, FADE_OUT_TC);
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null;
        if (!this.desiredOn && this.ctx && this.ctx.state === "running") {
          this.ctx.suspend().catch(() => {});
        }
      }, SUSPEND_AFTER_FADEOUT_MS);
    }

    this.setStatus("off");
  }

  toggle(): void {
    if (this.status === "off") {
      this.enable();
    } else {
      this.disable();
    }
  }

  handleVisibilityChange(hidden: boolean): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || !this.desiredOn) return;

    if (hidden) {
      this.pausedByVisibility = true;
      this.clearSuspendTimer();
      this.windLayer?.stopGusts();
      this.birdLayer?.stop();
      if (ctx.state === "running") {
        rampGain(master.gain, ctx, 0.0001, VISIBILITY_FADEOUT_TC);
        this.suspendTimer = setTimeout(() => {
          this.suspendTimer = null;
          if (this.pausedByVisibility && this.ctx && this.ctx.state === "running") {
            this.ctx.suspend().catch(() => {});
          }
        }, VISIBILITY_SUSPEND_MS);
      }
      return;
    }

    if (this.pausedByVisibility) {
      this.pausedByVisibility = false;
      this.clearSuspendTimer();
      const resume =
        ctx.state !== "running" && typeof ctx.resume === "function"
          ? ctx.resume().catch(() => {})
          : Promise.resolve();
      void resume.then(() => {
        if (!this.desiredOn || this.pausedByVisibility || !this.ctx || !this.masterGain) return;
        this.windLayer?.startGusts();
        this.birdLayer?.start();
        rampGain(this.masterGain.gain, this.ctx, this.targetMasterGain(), FADE_IN_TC);
      });
    }
  }

  playHover(): void {
    if (this.status !== "on" || this.pausedByVisibility) return;
    this.sfx?.playHover();
  }

  playOpen(): void {
    if (this.status !== "on" || this.pausedByVisibility) return;
    this.sfx?.playOpen();
  }

  playClose(): void {
    if (this.status !== "on" || this.pausedByVisibility) return;
    this.sfx?.playClose();
  }

  dispose(): void {
    this.desiredOn = false;
    this.pausedByVisibility = false;
    this.opGeneration += 1;
    this.clearSuspendTimer();

    this.windLayer?.dispose();
    this.birdLayer?.dispose();
    this.masterGain?.disconnect();
    this.compressor?.disconnect();

    this.windLayer = null;
    this.birdLayer = null;
    this.sfx = null;
    this.masterGain = null;
    this.compressor = null;

    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && typeof ctx.close === "function") {
      ctx.close().catch(() => {});
    }

    this.setStatus("off");
  }
}
