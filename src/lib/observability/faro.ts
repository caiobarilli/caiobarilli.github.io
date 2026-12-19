import {
  getWebInstrumentations,
  initializeFaro,
  LogLevel,
  type EventAttributes,
  type Faro,
  type TransportItem,
} from "@grafana/faro-web-sdk";
import type { TelemetryContext, TelemetryEvent, TelemetrySink } from "./telemetry";

export const FARO_ALLOWED_ORIGIN = "https://caiobarilli.github.io";
export const FARO_COLLECTOR_URL =
  "https://faro-collector-prod-sa-east-1.grafana.net/collect/5ea11ff19ce74e77d311768f98ab2e21";
export const FARO_APP_NAME = "portfolio";
export const FARO_BUNDLE_ID_GLOBAL_KEY = `__faroBundleId_${FARO_APP_NAME}`;

const URL_ATTRIBUTE_KEYS = new Set(["url", "page_url", "href", "referrer", "location"]);

let faroInstance: Faro | null = null;

/**
 * Resolves the public app version injected at build time for source-map correlation.
 * Returns undefined when unset or blank so local builds omit version/bundleId cleanly.
 */
export function getFaroAppVersion(
  rawVersion: string | undefined = process.env.NEXT_PUBLIC_FARO_APP_VERSION,
): string | undefined {
  const trimmed = rawVersion?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Returns true only for the exact production GitHub Pages origin.
 */
export function shouldEnableFaro(origin?: string): boolean {
  const resolvedOrigin = origin ?? (typeof window !== "undefined" ? window.location?.origin : undefined);
  return resolvedOrigin === FARO_ALLOWED_ORIGIN;
}

/**
 * Strips query parameters and hash fragments from URLs to avoid leaking tokens or user state.
 */
export function sanitizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.split(/[?#]/, 1)[0] ?? rawUrl;
  }
}

function sanitizeAttributes(attributes: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!attributes) return undefined;
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(attributes)) {
    cleaned[key] = URL_ATTRIBUTE_KEYS.has(key) ? sanitizeUrl(value) : value;
  }
  return cleaned;
}

/**
 * Sanitizes outgoing Faro transport items by stripping URL queries/hashes and removing user metadata.
 */
export function sanitizeFaroItem(item: TransportItem): TransportItem {
  const nextMeta = { ...item.meta };
  if ("user" in nextMeta) {
    delete nextMeta.user;
  }
  if (nextMeta.page?.url) {
    nextMeta.page = {
      ...nextMeta.page,
      url: sanitizeUrl(nextMeta.page.url),
    };
  }
  if (nextMeta.page?.attributes) {
    nextMeta.page = {
      ...nextMeta.page,
      attributes: sanitizeAttributes(nextMeta.page.attributes),
    };
  }

  let nextPayload = item.payload;
  if (nextPayload && typeof nextPayload === "object" && "attributes" in nextPayload && nextPayload.attributes) {
    nextPayload = {
      ...nextPayload,
      attributes: sanitizeAttributes(nextPayload.attributes as Record<string, string>),
    };
  }

  return {
    ...item,
    meta: nextMeta,
    payload: nextPayload,
  };
}

/**
 * Idempotently initializes Grafana Faro only on the allowed production origin.
 * Returns null in development, preview, SSR, and E2E environments.
 */
export function initFaro(): Faro | null {
  if (faroInstance) return faroInstance;
  if (!shouldEnableFaro()) return null;

  try {
    const appVersion = getFaroAppVersion();
    if (appVersion) {
      (globalThis as Record<string, unknown>)[FARO_BUNDLE_ID_GLOBAL_KEY] = appVersion;
    }

    faroInstance = initializeFaro({
      url: FARO_COLLECTOR_URL,
      app: {
        name: FARO_APP_NAME,
        environment: "production",
        ...(appVersion ? { version: appVersion } : {}),
      },
      sessionTracking: {
        enabled: true,
        persistent: false,
      },
      trackResources: false,
      webVitalsInstrumentation: {
        trackAttributionSources: false,
      },
      consoleInstrumentation: {
        disabledLevels: [LogLevel.DEBUG, LogLevel.TRACE, LogLevel.LOG, LogLevel.INFO],
      },
      beforeSend: sanitizeFaroItem,
      instrumentations: [
        ...getWebInstrumentations({
          captureConsole: true,
        }),
      ],
    });
    return faroInstance;
  } catch {
    return null;
  }
}

export function getFaroInstance(): Faro | null {
  return faroInstance;
}

type FaroClientLike = {
  api: Pick<Faro["api"], "pushEvent" | "pushError">;
};

function toStringAttributes(record: Record<string, unknown>): EventAttributes {
  const attributes: EventAttributes = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    attributes[key] = typeof value === "string" ? value : String(value);
  }
  return attributes;
}

/**
 * Creates a Layer 1 TelemetrySink that forwards Layer 0 events and errors to Faro when active.
 */
export function createFaroTelemetrySink(faroOverride?: FaroClientLike | null): TelemetrySink {
  const resolveClient = (): FaroClientLike | null =>
    faroOverride !== undefined ? faroOverride : faroInstance;

  return {
    track(event: TelemetryEvent): void {
      const client = resolveClient();
      if (!client) return;
      try {
        const { type, ...rest } = event;
        const attributes = toStringAttributes(rest);
        client.api.pushEvent(type, Object.keys(attributes).length > 0 ? attributes : undefined);
      } catch {
        // Ignore Layer 1 forwarding errors.
      }
    },
    captureError(error: unknown, context?: TelemetryContext): void {
      const client = resolveClient();
      if (!client) return;
      try {
        const normalized =
          error instanceof Error ? error : new Error(typeof error === "string" ? error : String(error));
        const stringContext = context ? toStringAttributes(context) : undefined;
        client.api.pushError(
          normalized,
          stringContext && Object.keys(stringContext).length > 0 ? { context: stringContext } : undefined,
        );
      } catch {
        // Ignore Layer 1 forwarding errors.
      }
    },
  };
}
