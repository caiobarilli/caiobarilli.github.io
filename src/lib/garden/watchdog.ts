export type GardenPerfTier = "full" | "reduced" | "static";

export type GardenPerfDowngradeReason = "low-fps" | "long-tasks" | "extreme-long-task";

export type GardenPerfDowngradeEvent = {
  tier: "reduced" | "static";
  fps: number;
  reason: GardenPerfDowngradeReason;
};

export type GardenPerfWatchdogOptions = {
  now?: () => number;
  onDowngrade: (event: GardenPerfDowngradeEvent) => void;
  warmupGraceMs?: number;
  resumeGraceMs?: number;
  postDowngradeGraceMs?: number;
};

type FrameSample = {
  time: number;
  deltaMs: number;
};

type LongTaskSample = {
  time: number;
  durationMs: number;
};

const DEFAULT_WARMUP_GRACE_MS = 1500;
const DEFAULT_RESUME_GRACE_MS = 1000;
const DEFAULT_POST_DOWNGRADE_GRACE_MS = 1500;

const STEP1_FPS_WINDOW_MS = 2500;
const STEP1_MIN_FPS = 30;
const STEP1_LONG_TASK_THRESHOLD_MS = 60;
const STEP1_LONG_TASK_WINDOW_MS = 3000;
const STEP1_LONG_TASK_COUNT = 2;

const STEP2_FPS_WINDOW_MS = 3000;
const STEP2_MIN_FPS = 20;
const STEP2_LONG_TASK_THRESHOLD_MS = 80;
const STEP2_LONG_TASK_WINDOW_MS = 4000;
const STEP2_LONG_TASK_COUNT = 3;
const STEP2_EXTREME_LONG_TASK_MS = 250;

const MIN_FRAME_SAMPLES_FOR_AVERAGE = 3;

function defaultNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function roundFps(fps: number): number {
  if (!Number.isFinite(fps) || fps < 0) return 0;
  return Math.round(fps * 10) / 10;
}

/**
 * Two-step FPS + LongTask watchdog that degrades `"full"` -> `"reduced"` -> `"static"`.
 */
export class GardenPerfWatchdog {
  private readonly now: () => number;
  private readonly onDowngrade: (event: GardenPerfDowngradeEvent) => void;
  private readonly warmupGraceMs: number;
  private readonly resumeGraceMs: number;
  private readonly postDowngradeGraceMs: number;

  private tier: GardenPerfTier = "full";
  private paused = false;
  private graceUntil: number;
  private frameSamples: FrameSample[] = [];
  private longTasks: LongTaskSample[] = [];

  constructor(options: GardenPerfWatchdogOptions) {
    this.now = options.now ?? defaultNow;
    this.onDowngrade = options.onDowngrade;
    this.warmupGraceMs = options.warmupGraceMs ?? DEFAULT_WARMUP_GRACE_MS;
    this.resumeGraceMs = options.resumeGraceMs ?? DEFAULT_RESUME_GRACE_MS;
    this.postDowngradeGraceMs = options.postDowngradeGraceMs ?? DEFAULT_POST_DOWNGRADE_GRACE_MS;
    this.graceUntil = this.now() + this.warmupGraceMs;
  }

  getTier(): GardenPerfTier {
    return this.tier;
  }

  isPaused(): boolean {
    return this.paused;
  }

  pause(): void {
    this.paused = true;
    this.frameSamples = [];
    this.longTasks = [];
  }

  resume(): void {
    this.paused = false;
    this.frameSamples = [];
    this.longTasks = [];
    this.graceUntil = this.now() + this.resumeGraceMs;
  }

  reset(): void {
    this.tier = "full";
    this.paused = false;
    this.frameSamples = [];
    this.longTasks = [];
    this.graceUntil = this.now() + this.warmupGraceMs;
  }

  private currentEstimatedFps(fallbackDurationMs = 0): number {
    if (this.frameSamples.length > 0) {
      let sum = 0;
      for (const sample of this.frameSamples) {
        sum += sample.deltaMs;
      }
      const avg = sum / this.frameSamples.length;
      if (avg > 0) {
        return roundFps(1000 / avg);
      }
    }
    if (fallbackDurationMs > 0) {
      return roundFps(1000 / fallbackDurationMs);
    }
    return 0;
  }

  private triggerDowngrade(
    nextTier: "reduced" | "static",
    fps: number,
    reason: GardenPerfDowngradeReason,
    timestamp: number,
  ): void {
    this.tier = nextTier;
    this.frameSamples = [];
    this.longTasks = [];
    if (nextTier === "reduced") {
      this.graceUntil = timestamp + this.postDowngradeGraceMs;
    }
    this.onDowngrade({ tier: nextTier, fps, reason });
  }

  recordFrame(deltaMs: number): void {
    if (this.paused || this.tier === "static") return;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;

    const t = this.now();
    if (t < this.graceUntil) return;

    const windowMs = this.tier === "full" ? STEP1_FPS_WINDOW_MS : STEP2_FPS_WINDOW_MS;
    const minFps = this.tier === "full" ? STEP1_MIN_FPS : STEP2_MIN_FPS;

    this.frameSamples.push({ time: t, deltaMs });

    const cutoff = t - windowMs;
    while (this.frameSamples.length > 0 && (this.frameSamples[0]?.time ?? t) < cutoff) {
      this.frameSamples.shift();
    }

    if (this.frameSamples.length < MIN_FRAME_SAMPLES_FOR_AVERAGE) return;

    let totalDeltaMs = 0;
    for (const sample of this.frameSamples) {
      totalDeltaMs += sample.deltaMs;
    }

    if (totalDeltaMs < windowMs) return;

    const avgDeltaMs = totalDeltaMs / this.frameSamples.length;
    const avgFps = 1000 / avgDeltaMs;

    if (avgFps < minFps) {
      const nextTier = this.tier === "full" ? "reduced" : "static";
      this.triggerDowngrade(nextTier, roundFps(avgFps), "low-fps", t);
    }
  }

  recordLongTask(durationMs: number): void {
    if (this.paused || this.tier === "static") return;
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;

    const t = this.now();
    if (t < this.graceUntil) return;

    if (this.tier === "reduced" && durationMs > STEP2_EXTREME_LONG_TASK_MS) {
      this.triggerDowngrade("static", this.currentEstimatedFps(durationMs), "extreme-long-task", t);
      return;
    }

    this.longTasks.push({ time: t, durationMs });

    const windowMs =
      this.tier === "full" ? STEP1_LONG_TASK_WINDOW_MS : STEP2_LONG_TASK_WINDOW_MS;
    const thresholdMs =
      this.tier === "full" ? STEP1_LONG_TASK_THRESHOLD_MS : STEP2_LONG_TASK_THRESHOLD_MS;
    const maxCount = this.tier === "full" ? STEP1_LONG_TASK_COUNT : STEP2_LONG_TASK_COUNT;

    const cutoff = t - windowMs;
    while (this.longTasks.length > 0 && (this.longTasks[0]?.time ?? t) < cutoff) {
      this.longTasks.shift();
    }

    let matchingCount = 0;
    for (const task of this.longTasks) {
      if (task.durationMs > thresholdMs) {
        matchingCount += 1;
      }
    }

    if (matchingCount >= maxCount) {
      const nextTier = this.tier === "full" ? "reduced" : "static";
      this.triggerDowngrade(nextTier, this.currentEstimatedFps(durationMs), "long-tasks", t);
    }
  }
}

/**
 * Attaches a browser `PerformanceObserver` for `"longtask"` entries when supported.
 */
export function observeLongTasks(watchdog: GardenPerfWatchdog): () => void {
  if (typeof PerformanceObserver === "undefined") {
    return () => {};
  }
  const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: readonly string[] })
    .supportedEntryTypes;
  if (!Array.isArray(supported) || !supported.includes("longtask")) {
    return () => {};
  }

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        watchdog.recordLongTask(entry.duration);
      }
    });
    observer.observe({ entryTypes: ["longtask"] });
    return () => {
      try {
        observer.disconnect();
      } catch {
        // Ignore disconnect errors during teardown.
      }
    };
  } catch {
    return () => {};
  }
}
