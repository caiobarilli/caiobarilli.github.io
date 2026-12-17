"use client";

import { useSyncExternalStore } from "react";
import {
  gardenTelemetry,
  installGardenDiagnostics,
  type TelemetrySink,
} from "@/lib/observability/telemetry";
import { type GardenComputedLayout, type GardenModalDissolveRect } from "./layout";
import {
  evaluateGardenMotionPolicy,
  getGardenTestOverrides,
  isGardenHomePathname,
  probeBrowserCapabilities,
  type GardenCapabilitySnapshot,
  type GardenStoredPreference,
  type MotionTrigger,
  type ProbeBrowserCapabilitiesOptions,
} from "./motion-policy";
import { type GardenPerfDowngradeEvent, type GardenPerfTier } from "./watchdog";

export type AnimationStatus = "off" | "evaluating" | "loading" | "on" | "failed";

export const ANIMATIONS_PREF_KEY = "cb-garden-animations";
export const ANIMATIONS_BREAKER_KEY = "cb-garden-anim-breaker";
export const STAGE_IMPORT_TIMEOUT_MS = 8000;

export type GardenStageHandleLike = {
  backend: "webgpu" | "webgl2";
  dpr: number;
  syncLayout: (layout: GardenComputedLayout) => void;
  pause: () => void;
  resume: () => void;
  setTier: (tier: GardenPerfTier) => void;
  emitModalDissolve?: (rect: GardenModalDissolveRect) => void;
  setHoveredPlant?: (id: string | null) => void;
  destroy: () => void;
};

export type GardenStageModuleLike = {
  mountGardenPixiStage: (options: {
    host: HTMLElement;
    layout: GardenComputedLayout;
    isCancelled: () => boolean;
    onFirstFrame?: () => void;
    onContextLost?: () => void;
    onContextRestored?: () => void;
    onPerfDowngrade?: (event: GardenPerfDowngradeEvent) => void;
  }) => Promise<GardenStageHandleLike>;
};

export type GardenStorageAdapter = {
  readPreference: () => GardenStoredPreference;
  writePreference: (pref: "on" | "off") => void;
  isBreakerTripped: () => boolean;
  tripBreaker: () => void;
};

export type GardenAnimationEngineOptions = {
  loadStageModule?: () => Promise<GardenStageModuleLike>;
  probeCapabilities?: (
    options: ProbeBrowserCapabilitiesOptions,
  ) => Promise<GardenCapabilitySnapshot>;
  storage?: GardenStorageAdapter;
  telemetry?: TelemetrySink;
  isHomeRoute?: () => boolean;
  isDocumentHidden?: () => boolean;
  waitForAutoIdle?: (isCancelled: () => boolean) => Promise<void>;
  now?: () => number;
  mountTimeoutMs?: number;
};

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  if (timeoutMs <= 0) {
    return Promise.reject(new Error(message));
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function createBrowserStorageAdapter(): GardenStorageAdapter {
  let memoryPref: GardenStoredPreference = null;
  let memoryBreaker = false;

  return {
    readPreference: (): GardenStoredPreference => {
      if (typeof window === "undefined") return memoryPref;
      try {
        const raw = window.localStorage.getItem(ANIMATIONS_PREF_KEY);
        if (raw === "on" || raw === "off") {
          memoryPref = raw;
          return raw;
        }
        return null;
      } catch {
        return memoryPref;
      }
    },
    writePreference: (pref: "on" | "off"): void => {
      memoryPref = pref;
      if (typeof window === "undefined") return;
      try {
        window.localStorage.setItem(ANIMATIONS_PREF_KEY, pref);
      } catch {
        // Storage may throw SecurityError/QuotaExceededError in private/sandboxed browsing.
      }
    },
    isBreakerTripped: (): boolean => {
      if (memoryBreaker) return true;
      if (typeof window === "undefined") return false;
      try {
        const tripped = window.sessionStorage.getItem(ANIMATIONS_BREAKER_KEY) === "1";
        if (tripped) memoryBreaker = true;
        return tripped;
      } catch {
        return memoryBreaker;
      }
    },
    tripBreaker: (): void => {
      memoryBreaker = true;
      if (typeof window === "undefined") return;
      try {
        window.sessionStorage.setItem(ANIMATIONS_BREAKER_KEY, "1");
      } catch {
        // Ignore SecurityError; memoryBreaker keeps circuit tripped for the session.
      }
    },
  };
}

function defaultLoadStageModule(): Promise<GardenStageModuleLike> {
  return import("@/lib/garden/pixi-stage");
}

async function defaultWaitForAutoIdle(isCancelled: () => boolean): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  if (document.readyState !== "complete") {
    await new Promise<void>((resolve) => {
      const onLoad = () => resolve();
      window.addEventListener("load", onLoad, { once: true });
    });
    if (isCancelled()) return;
  }

  await new Promise<void>((resolve) => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => resolve(), { timeout: 250 });
    } else {
      setTimeout(resolve, 32);
    }
  });
}

function defaultIsHomeRoute(): boolean {
  if (typeof window === "undefined") return false;
  const overrides = getGardenTestOverrides();
  const overrideHome = overrides?.capabilities?.isHomeRoute ?? overrides?.isHomeRoute;
  if (typeof overrideHome === "boolean") return overrideHome;
  return isGardenHomePathname(window.location.pathname);
}

function defaultIsDocumentHidden(): boolean {
  if (typeof document === "undefined") return false;
  return document.hidden;
}

function defaultNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Stateful lifecycle engine for the adaptive PixiJS garden stage.
 * Uses `opGeneration` tokens to cancel stale async imports, mounts, or probes.
 */
export class GardenAnimationEngine {
  private readonly loadStageModule: () => Promise<GardenStageModuleLike>;
  private readonly probeCapabilities: (
    options: ProbeBrowserCapabilitiesOptions,
  ) => Promise<GardenCapabilitySnapshot>;
  private readonly storage: GardenStorageAdapter;
  private readonly telemetry: TelemetrySink;
  private readonly isHomeRoute: () => boolean;
  private readonly isDocumentHidden: () => boolean;
  private readonly waitForAutoIdle: (isCancelled: () => boolean) => Promise<void>;
  private readonly now: () => number;
  private readonly mountTimeoutMs: number;

  private status: AnimationStatus = "off";
  private canvasReady = false;
  private liveAnnouncement = "";
  private opGeneration = 0;
  private disposed = false;

  private host: HTMLElement | null = null;
  private layout: GardenComputedLayout | null = null;
  private stageHandle: GardenStageHandleLike | null = null;
  private viewportVisible = true;
  private documentHidden = false;
  private hoveredPlantId: string | null = null;
  private autoScheduled = false;
  private deferredAuto = false;
  private pendingManualEnable = false;

  private readonly listeners = new Set<() => void>();

  constructor(options: GardenAnimationEngineOptions = {}) {
    this.loadStageModule = options.loadStageModule ?? defaultLoadStageModule;
    this.probeCapabilities = options.probeCapabilities ?? probeBrowserCapabilities;
    this.storage = options.storage ?? createBrowserStorageAdapter();
    this.telemetry = options.telemetry ?? gardenTelemetry;
    this.isHomeRoute =
      options.isHomeRoute ??
      (options.probeCapabilities && typeof window === "undefined" ? () => true : defaultIsHomeRoute);
    this.isDocumentHidden = options.isDocumentHidden ?? defaultIsDocumentHidden;
    this.waitForAutoIdle = options.waitForAutoIdle ?? defaultWaitForAutoIdle;
    this.now = options.now ?? defaultNow;
    this.mountTimeoutMs = options.mountTimeoutMs ?? STAGE_IMPORT_TIMEOUT_MS;
    this.documentHidden = this.isDocumentHidden();
  }

  getStatus(): AnimationStatus {
    return this.status;
  }

  isCanvasReady(): boolean {
    return this.canvasReady;
  }

  getLiveAnnouncement(): string {
    return this.liveAnnouncement;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private setStatus(next: AnimationStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.emit();
  }

  private setCanvasReady(next: boolean): void {
    if (this.canvasReady === next) return;
    this.canvasReady = next;
    this.emit();
  }

  private setAnnouncement(next: string): void {
    if (this.liveAnnouncement === next) return;
    this.liveAnnouncement = next;
    this.emit();
  }

  private teardownStage(): void {
    const handle = this.stageHandle;
    this.stageHandle = null;
    if (handle) {
      try {
        handle.destroy();
      } catch {
        // Ignore teardown errors when GPU context is already lost.
      }
    }
  }

  private handleCanvasFailure(reason: string, stage: string): void {
    this.opGeneration += 1;
    this.deferredAuto = false;
    this.pendingManualEnable = false;
    this.storage.tripBreaker();
    this.teardownStage();
    this.setCanvasReady(false);
    this.setStatus("failed");
    this.setAnnouncement("Garden animations unavailable; showing static view");
    this.telemetry.track({ type: "garden_fallback", reason, stage });
  }

  registerHost(host: HTMLElement, layout: GardenComputedLayout): void {
    if (this.disposed) return;
    this.host = host;
    this.layout = layout;
    if (this.stageHandle) {
      this.stageHandle.syncLayout(layout);
    }
    if (this.pendingManualEnable && this.status === "off") {
      this.pendingManualEnable = false;
      void this.enable("manual");
    }
  }

  unregisterHost(host?: HTMLElement): void {
    if (host && this.host && host !== this.host) return;
    this.host = null;
    this.layout = null;
    this.hoveredPlantId = null;
    this.autoScheduled = false;
    this.disable({ persist: false });
  }

  syncLayout(layout: GardenComputedLayout): void {
    this.layout = layout;
    this.stageHandle?.syncLayout(layout);
  }

  setHoveredPlant(id: string | null): void {
    if (
      this.disposed ||
      this.status !== "on" ||
      this.documentHidden ||
      !this.viewportVisible ||
      !this.stageHandle
    ) {
      this.hoveredPlantId = null;
      return;
    }
    if (this.hoveredPlantId === id) return;
    this.hoveredPlantId = id;
    this.stageHandle.setHoveredPlant?.(id);
  }

  emitModalDissolve(rect: GardenModalDissolveRect): void {
    if (
      this.disposed ||
      this.status !== "on" ||
      this.documentHidden ||
      !this.viewportVisible ||
      !this.stageHandle
    ) {
      return;
    }
    this.stageHandle.emitModalDissolve?.(rect);
  }

  setViewportVisible(visible: boolean): void {
    if (this.viewportVisible === visible) return;
    this.viewportVisible = visible;
    if (this.stageHandle && this.status === "on") {
      if (!visible) {
        this.hoveredPlantId = null;
        this.stageHandle.pause();
      } else if (!this.documentHidden) {
        this.stageHandle.resume();
      }
      return;
    }
    if (visible && this.deferredAuto && this.status === "off" && !this.documentHidden) {
      this.deferredAuto = false;
      void this.enable("auto");
    }
  }

  handleVisibilityChange(hidden: boolean): void {
    this.documentHidden = hidden;
    if (this.stageHandle && this.status === "on") {
      if (hidden) {
        this.hoveredPlantId = null;
        this.stageHandle.pause();
      } else if (this.viewportVisible) {
        this.stageHandle.resume();
      }
      return;
    }
    if (!hidden && this.deferredAuto && this.status === "off" && this.viewportVisible) {
      this.deferredAuto = false;
      void this.enable("auto");
    }
  }

  handleReducedMotionChange(matches: boolean): void {
    if (matches) {
      this.deferredAuto = false;
      if (this.status === "on" || this.status === "loading" || this.status === "evaluating") {
        this.disable({ persist: false });
      }
      return;
    }
    if (this.host && this.layout && this.status === "off") {
      void this.scheduleAutoEvaluation();
    }
  }

  handlePageHide(): void {
    this.autoScheduled = false;
    this.disable({ persist: false });
  }

  notifyCanvasError(reason = "canvas_error"): void {
    this.telemetry.captureError(new Error(reason), { stage: "canvas" });
    this.handleCanvasFailure(reason, "canvas_error");
  }

  async scheduleAutoEvaluation(): Promise<void> {
    if (this.disposed || this.autoScheduled || this.status !== "off") return;
    if (!this.isHomeRoute()) return;

    this.autoScheduled = true;
    const gen = this.opGeneration;

    await this.waitForAutoIdle(() => gen !== this.opGeneration || this.disposed);
    if (gen !== this.opGeneration || this.disposed || this.status !== "off") return;

    await this.enable("auto");
  }

  async enable(trigger: MotionTrigger = "manual"): Promise<void> {
    if (this.disposed) return;
    if (this.status === "on" || this.status === "loading" || this.status === "evaluating") {
      return;
    }

    if (trigger === "manual") {
      this.deferredAuto = false;
    }

    if (!this.isHomeRoute()) {
      if (trigger === "auto") {
        this.telemetry.track({
          type: "garden_auto_decision",
          mode: "deny",
          reason: "not-home-route",
        });
      }
      return;
    }

    const storedPreference = this.storage.readPreference();
    const circuitBreakerTripped = this.storage.isBreakerTripped();

    // Fast path for auto denials to avoid flashing an evaluating state.
    if (trigger === "auto") {
      if (circuitBreakerTripped) {
        this.telemetry.track({
          type: "garden_auto_decision",
          mode: "deny",
          reason: "circuit-breaker-tripped",
        });
        return;
      }
      if (storedPreference === "off") {
        this.telemetry.track({
          type: "garden_auto_decision",
          mode: "deny",
          reason: "stored-preference-off",
        });
        return;
      }
    }

    if (trigger === "manual" && (!this.host || !this.layout)) {
      this.pendingManualEnable = true;
      return;
    }

    const gen = ++this.opGeneration;
    this.setStatus("evaluating");

    let snapshot: GardenCapabilitySnapshot;
    try {
      snapshot = await this.probeCapabilities({
        isHomeRoute: this.isHomeRoute(),
        storedPreference,
        circuitBreakerTripped,
        gardenInViewport: this.viewportVisible,
      });
    } catch (error) {
      if (gen !== this.opGeneration || this.disposed) return;
      this.telemetry.captureError(error, { stage: "probe", trigger });
      this.setStatus(trigger === "manual" ? "failed" : "off");
      return;
    }

    if (gen !== this.opGeneration || this.disposed) return;

    const decision = evaluateGardenMotionPolicy(snapshot, trigger);
    if (trigger === "auto") {
      this.telemetry.track({
        type: "garden_auto_decision",
        mode: decision.mode,
        reason: decision.reason,
      });
    }

    if (!decision.shouldActivate) {
      if (decision.mode === "defer") {
        this.deferredAuto = true;
        this.setStatus("off");
        return;
      }
      this.deferredAuto = false;
      if (trigger === "manual") {
        this.telemetry.track({
          type: "garden_fallback",
          reason: decision.reason,
          stage: "policy",
        });
        if (decision.reason === "webgl2-unavailable") {
          this.setAnnouncement("Garden animations unavailable on this device");
          this.setStatus("failed");
        } else {
          this.setStatus("off");
        }
        return;
      }
      this.setStatus("off");
      return;
    }

    if (!this.host || !this.layout) {
      this.setStatus("off");
      return;
    }

    this.setStatus("loading");
    if (trigger === "manual") {
      this.setAnnouncement("Loading garden animations");
    }

    const mountStartedAt = this.now();

    try {
      const stageModule = await withTimeout(
        this.loadStageModule(),
        this.mountTimeoutMs,
        "Garden PixiJS import timed out",
      );

      if (gen !== this.opGeneration || this.disposed || !this.host || !this.layout) {
        return;
      }

      const handle = await withTimeout(
        stageModule.mountGardenPixiStage({
          host: this.host,
          layout: this.layout,
          isCancelled: () => gen !== this.opGeneration || this.disposed,
          onFirstFrame: () => {
            if (gen !== this.opGeneration || this.disposed) return;
            this.setCanvasReady(true);
          },
          onContextLost: () => {
            if (gen !== this.opGeneration || this.disposed) return;
            this.telemetry.track({ type: "webgl_context_lost" });
            this.handleCanvasFailure("webglcontextlost", "webgl_context_lost");
          },
          onContextRestored: () => {
            this.telemetry.track({ type: "webgl_context_restored" });
          },
          onPerfDowngrade: (event) => {
            if (gen !== this.opGeneration || this.disposed) return;
            this.telemetry.track({
              type: "garden_perf_downgrade",
              tier: event.tier,
              fps: event.fps,
            });
            if (event.tier === "static") {
              this.handleCanvasFailure(event.reason, "perf_watchdog_static");
            }
          },
        }),
        this.mountTimeoutMs,
        "Garden PixiJS mount timed out",
      );

      if (gen !== this.opGeneration || this.disposed) {
        handle.destroy();
        return;
      }

      this.teardownStage();
      this.stageHandle = handle;

      if (this.documentHidden || !this.viewportVisible) {
        handle.pause();
      }

      if (trigger === "manual" && decision.persistOnSuccess) {
        this.storage.writePreference("on");
      }

      this.setCanvasReady(true);
      this.setStatus("on");
      if (trigger === "manual") {
        this.setAnnouncement("Garden animations enabled");
      }

      this.telemetry.track({
        type: "garden_stage_ready",
        backend: handle.backend,
        initMs: Math.max(0, Math.round(this.now() - mountStartedAt)),
        dpr: handle.dpr,
      });
    } catch (error) {
      if (gen !== this.opGeneration || this.disposed) {
        return;
      }
      const reason = error instanceof Error ? error.message : String(error);
      this.telemetry.captureError(error, { stage: "mount", trigger });
      this.telemetry.track({ type: "garden_fallback", reason, stage: "mount" });
      this.storage.tripBreaker();
      this.teardownStage();
      this.setCanvasReady(false);
      this.setStatus("failed");
      this.setAnnouncement("Garden animations unavailable; showing static view");
    }
  }

  disable(options: { persist?: boolean } = {}): void {
    const persist = options.persist ?? true;
    this.opGeneration += 1;
    this.deferredAuto = false;
    this.pendingManualEnable = false;
    this.hoveredPlantId = null;

    if (persist) {
      this.storage.writePreference("off");
    }

    this.teardownStage();
    this.setCanvasReady(false);

    const wasActive = this.status !== "off";
    this.setStatus("off");
    if (persist && wasActive) {
      this.setAnnouncement("Garden animations disabled");
    }
  }

  toggle(): void {
    if (this.status === "on" || this.status === "loading" || this.status === "evaluating") {
      this.disable({ persist: true });
    } else {
      void this.enable("manual");
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.opGeneration += 1;
    this.deferredAuto = false;
    this.pendingManualEnable = false;
    this.hoveredPlantId = null;
    this.autoScheduled = false;
    this.host = null;
    this.layout = null;
    this.teardownStage();
    this.setCanvasReady(false);
    this.setStatus("off");
  }
}

let sharedEngine: GardenAnimationEngine | null = null;
let lifecycleBound = false;

function getEngine(): GardenAnimationEngine {
  if (!sharedEngine) {
    installGardenDiagnostics();
    sharedEngine = new GardenAnimationEngine();
  }
  if (!lifecycleBound && typeof window !== "undefined" && typeof document !== "undefined") {
    lifecycleBound = true;
    document.addEventListener("visibilitychange", () => {
      sharedEngine?.handleVisibilityChange(document.hidden);
    });
    window.addEventListener("pagehide", () => {
      sharedEngine?.handlePageHide();
    });
    if (typeof window.matchMedia === "function") {
      const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
      const onChange = (event: MediaQueryListEvent) => {
        sharedEngine?.handleReducedMotionChange(event.matches);
      };
      if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", onChange);
      } else if (typeof mql.addListener === "function") {
        mql.addListener(onChange);
      }
    }
  }
  return sharedEngine;
}

const subscribe = (listener: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  return getEngine().subscribe(listener);
};

const getStatusSnapshot = (): AnimationStatus => {
  if (typeof window === "undefined") return "off";
  return getEngine().getStatus();
};

const getStatusServerSnapshot = (): AnimationStatus => "off";

const getCanvasReadySnapshot = (): boolean => {
  if (typeof window === "undefined") return false;
  return getEngine().isCanvasReady();
};

const getCanvasReadyServerSnapshot = (): boolean => false;

const getAnnouncementSnapshot = (): string => {
  if (typeof window === "undefined") return "";
  return getEngine().getLiveAnnouncement();
};

const getAnnouncementServerSnapshot = (): string => "";

export function toggleGardenAnimations(): void {
  if (typeof window === "undefined") return;
  getEngine().toggle();
}

export function enableGardenAnimations(): void {
  if (typeof window === "undefined") return;
  void getEngine().enable("manual");
}

export function disableGardenAnimations(options?: { persist?: boolean }): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.disable(options);
}

export function leaveGardenHome(): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.unregisterHost();
}

export function registerGardenStageHost(host: HTMLElement, layout: GardenComputedLayout): void {
  if (typeof window === "undefined") return;
  const engine = getEngine();
  engine.registerHost(host, layout);
  void engine.scheduleAutoEvaluation();
}

export function unregisterGardenStageHost(host?: HTMLElement): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.unregisterHost(host);
}

export function syncGardenStageLayout(layout: GardenComputedLayout): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.syncLayout(layout);
}

export function setGardenViewportVisible(visible: boolean): void {
  if (typeof window === "undefined") return;
  getEngine().setViewportVisible(visible);
}

export function emitGardenModalDissolve(rect: GardenModalDissolveRect): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.emitModalDissolve(rect);
}

export function setGardenHoveredPlant(id: string | null): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.setHoveredPlant(id);
}

export function notifyGardenCanvasError(reason?: string): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.notifyCanvasError(reason);
}

export function useGardenAnimations() {
  const status = useSyncExternalStore(subscribe, getStatusSnapshot, getStatusServerSnapshot);
  const canvasReady = useSyncExternalStore(
    subscribe,
    getCanvasReadySnapshot,
    getCanvasReadyServerSnapshot,
  );
  const liveAnnouncement = useSyncExternalStore(
    subscribe,
    getAnnouncementSnapshot,
    getAnnouncementServerSnapshot,
  );

  return {
    status,
    enabled: status === "on",
    loading: status === "evaluating" || status === "loading",
    failed: status === "failed",
    canvasReady,
    liveAnnouncement,
    toggle: toggleGardenAnimations,
    enable: enableGardenAnimations,
    disable: disableGardenAnimations,
    registerHost: registerGardenStageHost,
    unregisterHost: unregisterGardenStageHost,
    syncLayout: syncGardenStageLayout,
    setViewportVisible: setGardenViewportVisible,
    emitModalDissolve: emitGardenModalDissolve,
    setHoveredPlant: setGardenHoveredPlant,
    notifyCanvasError: notifyGardenCanvasError,
  };
}
