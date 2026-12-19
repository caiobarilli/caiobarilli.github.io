/**
 * Layer 0 local-only telemetry for garden animations.
 * Strictly in-memory ring buffer — zero network calls, zero cookies, zero PII.
 */

export type TelemetryEvent =
  | {
      type: "garden_stage_ready";
      backend: "webgpu" | "webgl2";
      initMs: number;
      dpr: number;
    }
  | {
      type: "garden_fallback";
      reason: string;
      stage: string;
    }
  | {
      type: "webgl_context_lost";
    }
  | {
      type: "webgl_context_restored";
    }
  | {
      type: "garden_perf_downgrade";
      tier: "reduced" | "static";
      fps: number;
    }
  | {
      type: "garden_auto_decision";
      mode: "activate" | "defer" | "deny";
      reason: string;
    };

export type TelemetryPrimitive = string | number | boolean | null;
export type TelemetryContext = Record<string, TelemetryPrimitive>;

export type TelemetryErrorRecord = {
  name: string;
  message: string;
  context?: TelemetryContext;
};

export type TelemetryEntry =
  | {
      kind: "event";
      timestamp: number;
      event: TelemetryEvent;
    }
  | {
      kind: "error";
      timestamp: number;
      error: TelemetryErrorRecord;
    };

export type GardenTelemetrySnapshot = {
  capacity: number;
  entries: readonly TelemetryEntry[];
  events: readonly TelemetryEvent[];
  errors: readonly TelemetryErrorRecord[];
  counts: {
    total: number;
    errors: number;
    contextLost: number;
    contextRestored: number;
    fallbacks: number;
    perfDowngrades: number;
  };
  lastStageReady: Extract<TelemetryEvent, { type: "garden_stage_ready" }> | null;
  lastAutoDecision: Extract<TelemetryEvent, { type: "garden_auto_decision" }> | null;
};

export interface TelemetrySink {
  track(event: TelemetryEvent): void;
  captureError(error: unknown, context?: TelemetryContext): void;
}

const DEFAULT_RING_CAPACITY = 64;
const MAX_ERROR_MESSAGE_LENGTH = 240;

function sanitizeString(value: string): string {
  return value.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function sanitizeContext(context?: TelemetryContext): TelemetryContext | undefined {
  if (!context) return undefined;
  const cleaned: TelemetryContext = {};
  let hasEntries = false;
  for (const [key, val] of Object.entries(context)) {
    if (
      typeof val === "string" ||
      typeof val === "number" ||
      typeof val === "boolean" ||
      val === null
    ) {
      cleaned[key] = typeof val === "string" ? sanitizeString(val) : val;
      hasEntries = true;
    }
  }
  return hasEntries ? cleaned : undefined;
}

function normalizeError(error: unknown, context?: TelemetryContext): TelemetryErrorRecord {
  const cleanedContext = sanitizeContext(context);
  if (error instanceof Error) {
    return {
      name: sanitizeString(error.name || "Error"),
      message: sanitizeString(error.message || "Unknown error"),
      ...(cleanedContext ? { context: cleanedContext } : {}),
    };
  }
  return {
    name: "Error",
    message: sanitizeString(typeof error === "string" ? error : String(error)),
    ...(cleanedContext ? { context: cleanedContext } : {}),
  };
}

/**
 * Fixed-capacity in-memory ring buffer sink for local diagnostics.
 */
export class LocalRingBufferSink implements TelemetrySink {
  private readonly capacity: number;
  private readonly buffer: TelemetryEntry[] = [];
  private readonly now: () => number;
  private readonly subscribers = new Set<TelemetrySink>();

  constructor(options?: { capacity?: number; now?: () => number }) {
    const requested = options?.capacity ?? DEFAULT_RING_CAPACITY;
    this.capacity = Number.isFinite(requested) && requested >= 1 ? Math.floor(requested) : DEFAULT_RING_CAPACITY;
    this.now = options?.now ?? (() => Date.now());
  }

  private pushEntry(entry: TelemetryEntry): void {
    if (this.buffer.length >= this.capacity) {
      this.buffer.shift();
    }
    this.buffer.push(entry);
  }

  subscribe(sink: TelemetrySink): () => void {
    this.subscribers.add(sink);
    return () => {
      this.subscribers.delete(sink);
    };
  }

  track(event: TelemetryEvent): void {
    this.pushEntry({
      kind: "event",
      timestamp: this.now(),
      event: { ...event },
    });
    for (const subscriber of this.subscribers) {
      try {
        subscriber.track(event);
      } catch {
        // Never let a Layer 1 subscriber break Layer 0 diagnostics.
      }
    }
  }

  captureError(error: unknown, context?: TelemetryContext): void {
    this.pushEntry({
      kind: "error",
      timestamp: this.now(),
      error: normalizeError(error, context),
    });
    for (const subscriber of this.subscribers) {
      try {
        subscriber.captureError(error, context);
      } catch {
        // Never let a Layer 1 subscriber break Layer 0 diagnostics.
      }
    }
  }

  clear(): void {
    this.buffer.length = 0;
  }

  getSnapshot(): GardenTelemetrySnapshot {
    const entries = this.buffer.map((entry) =>
      entry.kind === "event"
        ? { kind: "event" as const, timestamp: entry.timestamp, event: { ...entry.event } }
        : {
            kind: "error" as const,
            timestamp: entry.timestamp,
            error: {
              ...entry.error,
              ...(entry.error.context ? { context: { ...entry.error.context } } : {}),
            },
          },
    );

    const events: TelemetryEvent[] = [];
    const errors: TelemetryErrorRecord[] = [];
    let contextLost = 0;
    let contextRestored = 0;
    let fallbacks = 0;
    let perfDowngrades = 0;
    let lastStageReady: Extract<TelemetryEvent, { type: "garden_stage_ready" }> | null = null;
    let lastAutoDecision: Extract<TelemetryEvent, { type: "garden_auto_decision" }> | null = null;

    for (const entry of entries) {
      if (entry.kind === "error") {
        errors.push(entry.error);
        continue;
      }
      const ev = entry.event;
      events.push(ev);
      switch (ev.type) {
        case "webgl_context_lost":
          contextLost += 1;
          break;
        case "webgl_context_restored":
          contextRestored += 1;
          break;
        case "garden_fallback":
          fallbacks += 1;
          break;
        case "garden_perf_downgrade":
          perfDowngrades += 1;
          break;
        case "garden_stage_ready":
          lastStageReady = ev;
          break;
        case "garden_auto_decision":
          lastAutoDecision = ev;
          break;
      }
    }

    return {
      capacity: this.capacity,
      entries,
      events,
      errors,
      counts: {
        total: entries.length,
        errors: errors.length,
        contextLost,
        contextRestored,
        fallbacks,
        perfDowngrades,
      },
      lastStageReady,
      lastAutoDecision,
    };
  }
}

export const gardenTelemetry = new LocalRingBufferSink();

/**
 * Returns a read-only snapshot of local garden diagnostics.
 */
export function getGardenTelemetrySnapshot(): GardenTelemetrySnapshot {
  return gardenTelemetry.getSnapshot();
}

/**
 * Exposes read-only local diagnostics on `window.__GARDEN_DIAGNOSTICS__` when in a browser.
 */
export function installGardenDiagnostics(): void {
  if (typeof window === "undefined") return;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(window, "__GARDEN_DIAGNOSTICS__");
    if (descriptor && !descriptor.configurable) return;
    if (!descriptor) {
      Object.defineProperty(window, "__GARDEN_DIAGNOSTICS__", {
        configurable: true,
        enumerable: false,
        get: () => getGardenTelemetrySnapshot(),
      });
    }
  } catch {
    // Ignore in locked-down environments.
  }
}

installGardenDiagnostics();

declare global {
  interface Window {
    readonly __GARDEN_DIAGNOSTICS__?: GardenTelemetrySnapshot;
  }
}
