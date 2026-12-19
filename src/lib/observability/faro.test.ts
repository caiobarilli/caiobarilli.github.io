import { TransportItemType, type TransportItem } from "@grafana/faro-web-sdk";
import { describe, expect, it, vi } from "vitest";
import {
  createFaroTelemetrySink,
  FARO_ALLOWED_ORIGIN,
  FARO_APP_NAME,
  FARO_BUNDLE_ID_GLOBAL_KEY,
  FARO_COLLECTOR_URL,
  getFaroAppVersion,
  getFaroInstance,
  initFaro,
  sanitizeFaroItem,
  sanitizeUrl,
  shouldEnableFaro,
} from "./faro";
import { LocalRingBufferSink } from "./telemetry";

describe("Faro Layer 1 observability", () => {
  it("exports expected production origin, collector URL, app name, and bundle ID global key", () => {
    expect(FARO_ALLOWED_ORIGIN).toBe("https://caiobarilli.github.io");
    expect(FARO_COLLECTOR_URL).toBe(
      "https://faro-collector-prod-sa-east-1.grafana.net/collect/5ea11ff19ce74e77d311768f98ab2e21",
    );
    expect(FARO_APP_NAME).toBe("portfolio");
    expect(FARO_BUNDLE_ID_GLOBAL_KEY).toBe("__faroBundleId_portfolio");
  });

  it("resolves NEXT_PUBLIC_FARO_APP_VERSION safely and omits blank values", () => {
    expect(getFaroAppVersion(undefined)).toBeUndefined();
    expect(getFaroAppVersion("")).toBeUndefined();
    expect(getFaroAppVersion("   ")).toBeUndefined();
    expect(getFaroAppVersion("a1b2c3d4e5f6")).toBe("a1b2c3d4e5f6");
    expect(getFaroAppVersion("  9f8e7d6c  ")).toBe("9f8e7d6c");
  });

  it("enables Faro strictly on the production origin", () => {
    expect(shouldEnableFaro("http://localhost:4173")).toBe(false);
    expect(shouldEnableFaro("http://localhost:3000")).toBe(false);
    expect(shouldEnableFaro("https://caiobarilli.github.io.evil.example")).toBe(false);
    expect(shouldEnableFaro(undefined)).toBe(false);
    expect(shouldEnableFaro("https://caiobarilli.github.io")).toBe(true);
  });

  it("does not initialize Faro or perform network calls outside production", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      expect(initFaro()).toBeNull();
      expect(getFaroInstance()).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("sanitizes URL query strings, hashes, and strips user metadata in beforeSend", () => {
    expect(sanitizeUrl("https://caiobarilli.github.io/en/projects/?token=secret#top")).toBe(
      "https://caiobarilli.github.io/en/projects/",
    );
    expect(sanitizeUrl("/pt-br/contact/?utm_source=x#form")).toBe("/pt-br/contact/");

    const item: TransportItem = {
      type: TransportItemType.EVENT,
      payload: {
        name: "garden_stage_ready",
        timestamp: "2026-01-01T00:00:00.000Z",
        attributes: {
          backend: "webgl2",
          url: "https://caiobarilli.github.io/en/?debug=1#garden",
          referrer: "https://example.com/path?q=secret",
        },
      },
      meta: {
        user: { id: "u-1", email: "test@example.com" },
        page: {
          url: "https://caiobarilli.github.io/pt-br/?foo=bar#hero",
          attributes: {
            href: "https://caiobarilli.github.io/pt-br/?a=1",
          },
        },
      },
    };

    const sanitized = sanitizeFaroItem(item);
    expect(sanitized.meta.user).toBeUndefined();
    expect(sanitized.meta.page?.url).toBe("https://caiobarilli.github.io/pt-br/");
    expect(sanitized.meta.page?.attributes?.href).toBe("https://caiobarilli.github.io/pt-br/");
    expect((sanitized.payload as { attributes?: Record<string, string> }).attributes).toEqual({
      backend: "webgl2",
      url: "https://caiobarilli.github.io/en/",
      referrer: "https://example.com/path",
    });
  });

  it("forwards Layer 0 events and errors when active and is a safe no-op when inactive", () => {
    const ring = new LocalRingBufferSink();
    const pushEvent = vi.fn();
    const pushError = vi.fn();

    const inactiveSink = createFaroTelemetrySink(null);
    const unsubInactive = ring.subscribe(inactiveSink);
    ring.track({ type: "webgl_context_lost" });
    ring.captureError(new Error("ignored"), { stage: "mount" });
    unsubInactive();
    expect(pushEvent).not.toHaveBeenCalled();
    expect(pushError).not.toHaveBeenCalled();

    const activeSink = createFaroTelemetrySink({
      api: { pushEvent, pushError },
    });
    const unsubActive = ring.subscribe(activeSink);
    ring.track({ type: "garden_stage_ready", backend: "webgpu", initMs: 42, dpr: 2 });
    ring.captureError(new Error("canvas crashed"), { stage: "canvas" });
    unsubActive();

    expect(pushEvent).toHaveBeenCalledTimes(1);
    expect(pushEvent).toHaveBeenCalledWith("garden_stage_ready", {
      backend: "webgpu",
      initMs: "42",
      dpr: "2",
    });
    expect(pushError).toHaveBeenCalledTimes(1);
    expect(pushError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect((pushError.mock.calls[0]?.[0] as Error).message).toBe("canvas crashed");
    expect(pushError.mock.calls[0]?.[1]).toEqual({ context: { stage: "canvas" } });
  });
});
