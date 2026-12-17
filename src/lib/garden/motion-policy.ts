export type SignalState = "pass" | "unknown" | "fail";
export type MotionTrigger = "auto" | "manual";
export type GardenStoredPreference = "on" | "off" | null;

export type GardenCapabilitySnapshot = {
  isHomeRoute: boolean;
  prefersReducedMotion: boolean;
  storedPreference: GardenStoredPreference;
  circuitBreakerTripped: boolean;
  documentHidden: boolean;
  gardenInViewport: boolean;
  webgl2Available: boolean;
  webgl2MaxTextureSize?: number | null;
  onLine?: boolean | null;
  hardwareConcurrency?: number | null;
  deviceMemoryGb?: number | null;
  saveData?: boolean | null;
  effectiveType?: string | null;
  downlink?: number | null;
  rtt?: number | null;
  navigationType?: string | null;
  domInteractiveMs?: number | null;
  loadEventEndMs?: number | null;
  mainThreadMaxFrameMs?: number | null;
  mainThreadMedianFrameMs?: number | null;
};

export type MotionPolicyDecision = {
  shouldActivate: boolean;
  mode: "activate" | "defer" | "deny";
  reason: string;
  persistOnSuccess: boolean;
  signals: Record<string, SignalState>;
};

export type GardenTestOverrides = {
  allowSoftwareWebGL?: boolean;
  disablePerfWatchdog?: boolean;
  forceInitDelayMs?: number;
  forceInitError?: string;
  capabilities?: Partial<GardenCapabilitySnapshot>;
} & Partial<GardenCapabilitySnapshot>;

export type ProbeBrowserCapabilitiesOptions = {
  isHomeRoute?: boolean;
  storedPreference?: GardenStoredPreference;
  circuitBreakerTripped?: boolean;
  gardenInViewport?: boolean;
  skipRafProbe?: boolean;
  pathname?: string;
};

type NetworkInfoLike = {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
};

type NavigatorWithHints = Navigator & {
  deviceMemory?: number;
  connection?: NetworkInfoLike;
  mozConnection?: NetworkInfoLike;
  webkitConnection?: NetworkInfoLike;
};

const MIN_WEBGL2_TEXTURE_SIZE = 2048;
const MIN_CPU_CORES = 4;
const MIN_DEVICE_MEMORY_GB = 4;
const MIN_DOWNLINK_MBPS = 1.5;
const MAX_RTT_MS = 300;
const MAX_FRAME_MS = 50;
const MAX_MEDIAN_FRAME_MS = 42;
const RAF_PROBE_TIMEOUT_MS = 600;

declare global {
  interface Window {
    __GARDEN_TEST_OVERRIDES__?: GardenTestOverrides;
  }
}

/**
 * Returns true when `pathname` points to a localized Home route (`/en/`, `/pt-br/`).
 */
export function isGardenHomePathname(pathname: string): boolean {
  return /^\/(?:en|pt-br)\/?$/.test(pathname);
}

/**
 * Reads explicit Playwright/CI test overrides when present.
 */
export function getGardenTestOverrides(): GardenTestOverrides | undefined {
  if (typeof window === "undefined") return undefined;
  return window.__GARDEN_TEST_OVERRIDES__;
}

function evaluateWebgl2Signal(snapshot: GardenCapabilitySnapshot): SignalState {
  if (!snapshot.webgl2Available) return "fail";
  if (
    typeof snapshot.webgl2MaxTextureSize === "number" &&
    (!Number.isFinite(snapshot.webgl2MaxTextureSize) ||
      snapshot.webgl2MaxTextureSize < MIN_WEBGL2_TEXTURE_SIZE)
  ) {
    return "fail";
  }
  return "pass";
}

function evaluateMinThresholdSignal(value: number | null | undefined, min: number): SignalState {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return "unknown";
  }
  return value >= min ? "pass" : "fail";
}

function evaluateNetworkSignal(snapshot: GardenCapabilitySnapshot): SignalState {
  if (snapshot.saveData === true) return "fail";

  const hasEffectiveType =
    typeof snapshot.effectiveType === "string" && snapshot.effectiveType.length > 0;
  const hasDownlink = typeof snapshot.downlink === "number" && Number.isFinite(snapshot.downlink);
  const hasRtt = typeof snapshot.rtt === "number" && Number.isFinite(snapshot.rtt);

  if (!hasEffectiveType && !hasDownlink && !hasRtt) {
    return "unknown";
  }
  if (hasEffectiveType && snapshot.effectiveType !== "4g") {
    return "fail";
  }
  if (
    hasDownlink &&
    (snapshot.downlink as number) > 0 &&
    (snapshot.downlink as number) < MIN_DOWNLINK_MBPS
  ) {
    return "fail";
  }
  if (hasRtt && (snapshot.rtt as number) > MAX_RTT_MS) {
    return "fail";
  }
  if (snapshot.downlink === 0 && snapshot.rtt === 0) {
    return "unknown";
  }
  return "pass";
}

function evaluateLoadTimingSignal(
  snapshot: GardenCapabilitySnapshot,
  networkSignal: SignalState,
): SignalState {
  if (snapshot.navigationType === "back_forward") {
    return "unknown";
  }
  const loadEnd = snapshot.loadEventEndMs;
  const domInteractive = snapshot.domInteractiveMs;
  if (typeof loadEnd !== "number" || !Number.isFinite(loadEnd) || loadEnd <= 0) {
    return "unknown";
  }
  if (
    typeof domInteractive !== "number" ||
    !Number.isFinite(domInteractive) ||
    domInteractive < 0
  ) {
    return "unknown";
  }

  // Safari and Firefox omit navigator.connection; compensate with a stricter timing ceiling.
  const domThreshold = networkSignal === "unknown" ? 2000 : 2500;
  const loadThreshold = networkSignal === "unknown" ? 3000 : 4500;
  return domInteractive < domThreshold && loadEnd < loadThreshold ? "pass" : "fail";
}

function evaluateMainThreadSignal(snapshot: GardenCapabilitySnapshot): SignalState {
  const maxMs = snapshot.mainThreadMaxFrameMs;
  const medianMs = snapshot.mainThreadMedianFrameMs;
  if (
    typeof maxMs !== "number" ||
    !Number.isFinite(maxMs) ||
    typeof medianMs !== "number" ||
    !Number.isFinite(medianMs)
  ) {
    return "unknown";
  }
  return maxMs <= MAX_FRAME_MS && medianMs <= MAX_MEDIAN_FRAME_MS ? "pass" : "fail";
}

/**
 * Evaluates deterministic P0-P6 precedence for activating the adaptive PixiJS garden stage.
 */
export function evaluateGardenMotionPolicy(
  snapshot: GardenCapabilitySnapshot,
  trigger: MotionTrigger = "auto",
): MotionPolicyDecision {
  const network = evaluateNetworkSignal(snapshot);
  const signals: Record<string, SignalState> = {
    homeRoute: snapshot.isHomeRoute ? "pass" : "fail",
    reducedMotion: snapshot.prefersReducedMotion ? "fail" : "pass",
    saveData:
      snapshot.saveData === true ? "fail" : snapshot.saveData === false ? "pass" : "unknown",
    circuitBreaker: snapshot.circuitBreakerTripped ? "fail" : "pass",
    webgl2: evaluateWebgl2Signal(snapshot),
    onLine: snapshot.onLine === false ? "fail" : snapshot.onLine === true ? "pass" : "unknown",
    hardwareConcurrency: evaluateMinThresholdSignal(snapshot.hardwareConcurrency, MIN_CPU_CORES),
    deviceMemoryGb: evaluateMinThresholdSignal(snapshot.deviceMemoryGb, MIN_DEVICE_MEMORY_GB),
    network,
    loadTiming: evaluateLoadTimingSignal(snapshot, network),
    mainThread: evaluateMainThreadSignal(snapshot),
    visibility: !snapshot.documentHidden && snapshot.gardenInViewport ? "pass" : "fail",
  };

  const deny = (reason: string): MotionPolicyDecision => ({
    shouldActivate: false,
    mode: "deny",
    reason,
    persistOnSuccess: false,
    signals,
  });

  const defer = (reason: string): MotionPolicyDecision => ({
    shouldActivate: false,
    mode: "defer",
    reason,
    persistOnSuccess: false,
    signals,
  });

  const activate = (reason: string, persistOnSuccess: boolean): MotionPolicyDecision => ({
    shouldActivate: true,
    mode: "activate",
    reason,
    persistOnSuccess,
    signals,
  });

  // P0: Garden stage mounts exclusively on localized Home routes.
  if (!snapshot.isHomeRoute) {
    return deny("not-home-route");
  }

  // P1: prefers-reduced-motion blocks auto even if storedPreference === "on";
  // manual allows a session-only override without persisting "on".
  if (snapshot.prefersReducedMotion) {
    if (trigger === "auto") {
      return deny("prefers-reduced-motion");
    }
    if (signals.webgl2 === "fail") {
      return deny("webgl2-unavailable");
    }
    return activate("manual-reduced-motion-override", false);
  }

  // P2: Save-Data or session circuit breaker blocks auto; manual overrides except hardware WebGL2 loss.
  if (snapshot.saveData === true || snapshot.circuitBreakerTripped) {
    if (trigger === "auto") {
      return deny(snapshot.circuitBreakerTripped ? "circuit-breaker-tripped" : "save-data");
    }
    if (signals.webgl2 === "fail") {
      return deny("webgl2-unavailable");
    }
    return activate(
      snapshot.circuitBreakerTripped ? "manual-override-circuit-breaker" : "manual-override-save-data",
      true,
    );
  }

  // P3: Explicit stored "off" blocks auto; manual overrides.
  if (snapshot.storedPreference === "off") {
    if (trigger === "auto") {
      return deny("stored-preference-off");
    }
    if (signals.webgl2 === "fail") {
      return deny("webgl2-unavailable");
    }
    return activate("manual-override-stored-off", true);
  }

  // Manual activation always overrides heuristic and viewport deferral when WebGL2 exists.
  if (trigger === "manual") {
    if (signals.webgl2 === "fail") {
      return deny("webgl2-unavailable");
    }
    return activate("manual-enable", true);
  }

  // P4 & P5 shared hardware / environmental gates.
  if (signals.webgl2 === "fail") {
    return deny("webgl2-unavailable");
  }
  if (signals.onLine === "fail") {
    return deny("offline");
  }

  // P4: Explicit stored "on" skips CPU/RAM/network/load heuristics but still obeys P1/P2/P6 & hardware gates.
  if (snapshot.storedPreference === "on") {
    if (snapshot.documentHidden || !snapshot.gardenInViewport) {
      return defer(snapshot.documentHidden ? "document-hidden" : "out-of-viewport");
    }
    return activate("stored-preference-on", false);
  }

  // P5: First-time visitor tri-state capability gate.
  if (signals.hardwareConcurrency === "fail") {
    return deny("low-cpu-cores");
  }
  if (signals.deviceMemoryGb === "fail") {
    return deny("low-device-memory");
  }
  if (signals.network === "fail") {
    return deny("slow-network");
  }

  // Privacy browser guard: refuse auto-activation when all three platform signals are hidden.
  if (
    signals.hardwareConcurrency === "unknown" &&
    signals.deviceMemoryGb === "unknown" &&
    signals.network === "unknown"
  ) {
    return deny("blocked-insufficient-signals");
  }

  if (signals.loadTiming === "fail") {
    return deny("slow-page-load");
  }

  const timingAllowed =
    signals.loadTiming === "pass" ||
    (signals.loadTiming === "unknown" &&
      signals.network === "pass" &&
      signals.hardwareConcurrency === "pass");

  if (!timingAllowed) {
    return deny("blocked-insufficient-signals");
  }

  if (signals.mainThread === "fail") {
    return deny("main-thread-jank");
  }

  // P6: Defer auto-activation while tab is hidden or garden hero is scrolled out of view.
  if (snapshot.documentHidden || !snapshot.gardenInViewport) {
    return defer(snapshot.documentHidden ? "document-hidden" : "out-of-viewport");
  }

  if (signals.mainThread !== "pass") {
    return deny("main-thread-jank");
  }

  return activate("auto-capable", false);
}

function probeWebGL2(allowSoftwareWebGL: boolean): {
  available: boolean;
  maxTextureSize: number | null;
} {
  if (typeof document === "undefined") {
    return { available: false, maxTextureSize: null };
  }
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const gl = canvas.getContext("webgl2", {
      failIfMajorPerformanceCaveat: !allowSoftwareWebGL,
      powerPreference: "high-performance",
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) {
      return { available: false, maxTextureSize: null };
    }
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const loseExt = gl.getExtension("WEBGL_lose_context");
    loseExt?.loseContext();
    return {
      available: Number.isFinite(maxTextureSize) && maxTextureSize >= MIN_WEBGL2_TEXTURE_SIZE,
      maxTextureSize: Number.isFinite(maxTextureSize) ? maxTextureSize : null,
    };
  } catch {
    return { available: false, maxTextureSize: null };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

function measureThreeFrameRaf(): Promise<{
  maxFrameMs: number | null;
  medianFrameMs: number | null;
}> {
  if (
    typeof window === "undefined" ||
    typeof requestAnimationFrame !== "function" ||
    typeof performance === "undefined"
  ) {
    return Promise.resolve({ maxFrameMs: null, medianFrameMs: null });
  }

  return new Promise((resolve) => {
    let settled = false;
    let rafId = 0;
    const timestamps: number[] = [];

    const finish = (maxFrameMs: number | null, medianFrameMs: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (rafId) cancelAnimationFrame(rafId);
      resolve({ maxFrameMs, medianFrameMs });
    };

    const timer = setTimeout(() => {
      finish(null, null);
    }, RAF_PROBE_TIMEOUT_MS);

    const step = (now: number) => {
      if (settled) return;
      timestamps.push(now);
      if (timestamps.length < 4) {
        rafId = requestAnimationFrame(step);
        return;
      }
      const d0 = (timestamps[1] ?? 0) - (timestamps[0] ?? 0);
      const d1 = (timestamps[2] ?? 0) - (timestamps[1] ?? 0);
      const d2 = (timestamps[3] ?? 0) - (timestamps[2] ?? 0);
      const sorted = [d0, d1, d2].sort((a, b) => a - b);
      finish(sorted[2] ?? null, sorted[1] ?? null);
    };

    rafId = requestAnimationFrame(step);
  });
}

function readOverrideSnapshot(overrides?: GardenTestOverrides): Partial<GardenCapabilitySnapshot> {
  if (!overrides) return {};
  const merged: Partial<GardenCapabilitySnapshot> = {};
  const assign = <K extends keyof GardenCapabilitySnapshot>(
    key: K,
    val: GardenCapabilitySnapshot[K] | undefined,
  ) => {
    if (val !== undefined) {
      merged[key] = val;
    }
  };
  const nested = overrides.capabilities;
  const keys: (keyof GardenCapabilitySnapshot)[] = [
    "isHomeRoute",
    "prefersReducedMotion",
    "storedPreference",
    "circuitBreakerTripped",
    "documentHidden",
    "gardenInViewport",
    "webgl2Available",
    "webgl2MaxTextureSize",
    "onLine",
    "hardwareConcurrency",
    "deviceMemoryGb",
    "saveData",
    "effectiveType",
    "downlink",
    "rtt",
    "navigationType",
    "domInteractiveMs",
    "loadEventEndMs",
    "mainThreadMaxFrameMs",
    "mainThreadMedianFrameMs",
  ];
  for (const key of keys) {
    assign(key, overrides[key]);
    if (nested) {
      assign(key, nested[key]);
    }
  }
  return merged;
}

/**
 * Probes live browser capabilities (WebGL2, rAF frame stability, NavigationTiming, NetworkInfo, HW).
 * Respects `window.__GARDEN_TEST_OVERRIDES__` for headless/SwiftShader Playwright CI.
 */
export async function probeBrowserCapabilities(
  options: ProbeBrowserCapabilitiesOptions = {},
): Promise<GardenCapabilitySnapshot> {
  const overrides = getGardenTestOverrides();
  const overrideCaps = readOverrideSnapshot(overrides);

  const isHomeRoute =
    overrideCaps.isHomeRoute ??
    options.isHomeRoute ??
    (typeof window !== "undefined"
      ? isGardenHomePathname(options.pathname ?? window.location.pathname)
      : false);

  const prefersReducedMotion =
    overrideCaps.prefersReducedMotion ??
    (typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false);

  const storedPreference = overrideCaps.storedPreference ?? options.storedPreference ?? null;
  const circuitBreakerTripped =
    overrideCaps.circuitBreakerTripped ?? options.circuitBreakerTripped ?? false;
  const documentHidden =
    overrideCaps.documentHidden ??
    (typeof document !== "undefined" ? document.hidden : false);
  const gardenInViewport = overrideCaps.gardenInViewport ?? options.gardenInViewport ?? true;

  const nav =
    typeof navigator !== "undefined" ? (navigator as NavigatorWithHints) : undefined;
  const conn = nav?.connection ?? nav?.mozConnection ?? nav?.webkitConnection;

  const onLine =
    overrideCaps.onLine !== undefined ? overrideCaps.onLine : nav?.onLine ?? null;
  const hardwareConcurrency =
    overrideCaps.hardwareConcurrency !== undefined
      ? overrideCaps.hardwareConcurrency
      : typeof nav?.hardwareConcurrency === "number"
        ? nav.hardwareConcurrency
        : null;
  const deviceMemoryGb =
    overrideCaps.deviceMemoryGb !== undefined
      ? overrideCaps.deviceMemoryGb
      : typeof nav?.deviceMemory === "number"
        ? nav.deviceMemory
        : null;
  const saveData =
    overrideCaps.saveData !== undefined
      ? overrideCaps.saveData
      : typeof conn?.saveData === "boolean"
        ? conn.saveData
        : null;
  const effectiveType =
    overrideCaps.effectiveType !== undefined
      ? overrideCaps.effectiveType
      : typeof conn?.effectiveType === "string"
        ? conn.effectiveType
        : null;
  const downlink =
    overrideCaps.downlink !== undefined
      ? overrideCaps.downlink
      : typeof conn?.downlink === "number"
        ? conn.downlink
        : null;
  const rtt =
    overrideCaps.rtt !== undefined
      ? overrideCaps.rtt
      : typeof conn?.rtt === "number"
        ? conn.rtt
        : null;

  const navEntry =
    typeof performance !== "undefined" && typeof performance.getEntriesByType === "function"
      ? (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)
      : undefined;

  const navigationType =
    overrideCaps.navigationType !== undefined
      ? overrideCaps.navigationType
      : navEntry?.type ?? null;
  const domInteractiveMs =
    overrideCaps.domInteractiveMs !== undefined
      ? overrideCaps.domInteractiveMs
      : typeof navEntry?.domInteractive === "number"
        ? navEntry.domInteractive
        : null;
  const loadEventEndMs =
    overrideCaps.loadEventEndMs !== undefined
      ? overrideCaps.loadEventEndMs
      : typeof navEntry?.loadEventEnd === "number"
        ? navEntry.loadEventEnd
        : null;

  const webglProbe =
    overrideCaps.webgl2Available !== undefined
      ? {
          available: overrideCaps.webgl2Available,
          maxTextureSize: overrideCaps.webgl2MaxTextureSize ?? null,
        }
      : probeWebGL2(Boolean(overrides?.allowSoftwareWebGL));

  const webgl2Available = webglProbe.available;
  const webgl2MaxTextureSize =
    overrideCaps.webgl2MaxTextureSize !== undefined
      ? overrideCaps.webgl2MaxTextureSize
      : webglProbe.maxTextureSize;

  let mainThreadMaxFrameMs = overrideCaps.mainThreadMaxFrameMs ?? null;
  let mainThreadMedianFrameMs = overrideCaps.mainThreadMedianFrameMs ?? null;

  const shouldMeasureRaf =
    overrideCaps.mainThreadMaxFrameMs === undefined &&
    overrideCaps.mainThreadMedianFrameMs === undefined &&
    !options.skipRafProbe &&
    isHomeRoute &&
    !documentHidden &&
    gardenInViewport &&
    !prefersReducedMotion &&
    !circuitBreakerTripped &&
    saveData !== true &&
    storedPreference === null &&
    webgl2Available;

  if (shouldMeasureRaf) {
    const rafResult = await measureThreeFrameRaf();
    mainThreadMaxFrameMs = rafResult.maxFrameMs;
    mainThreadMedianFrameMs = rafResult.medianFrameMs;
  }

  return {
    isHomeRoute,
    prefersReducedMotion,
    storedPreference,
    circuitBreakerTripped,
    documentHidden,
    gardenInViewport,
    webgl2Available,
    webgl2MaxTextureSize,
    onLine,
    hardwareConcurrency,
    deviceMemoryGb,
    saveData,
    effectiveType,
    downlink,
    rtt,
    navigationType,
    domInteractiveMs,
    loadEventEndMs,
    mainThreadMaxFrameMs,
    mainThreadMedianFrameMs,
  };
}
