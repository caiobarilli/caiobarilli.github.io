import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GARDEN_ITEMS, GARDEN_SHELF_LAYOUT } from "@/content/garden";
import { LocalRingBufferSink } from "@/lib/observability/telemetry";
import {
  ANIMATIONS_BREAKER_KEY,
  ANIMATIONS_PREF_KEY,
  createBrowserStorageAdapter,
  GardenAnimationEngine,
  type GardenStageHandleLike,
  type GardenStorageAdapter,
} from "./animation-controller";
import {
  buildLeafSwayWeights,
  computeButterflyWingspanPx,
  computeGardenLayout,
  computeLeafSwayWeight,
  FALLBACK_SHELF_ASPECT,
  GARDEN_PLANT_AURA_PALETTES,
  GARDEN_PLANT_LANDING_ANCHORS,
  GARDEN_PLANT_POT_TOP_V,
  pickGardenBreakpoint,
  resolveNaturalSpriteSize,
  resolvePlantAuraBounds,
  resolvePlantLandingPoint,
} from "./layout";
import {
  evaluateGardenMotionPolicy,
  isGardenHomePathname,
  type GardenCapabilitySnapshot,
} from "./motion-policy";
import { GardenPerfWatchdog, type GardenPerfDowngradeEvent } from "./watchdog";

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const fullPath = join(dir, name);
    if (statSync(fullPath).isDirectory()) {
      return listSourceFiles(fullPath);
    }
    return fullPath.endsWith(".ts") || fullPath.endsWith(".tsx") ? [fullPath] : [];
  });
}

function makeCapableSnapshot(
  overrides: Partial<GardenCapabilitySnapshot> = {},
): GardenCapabilitySnapshot {
  return {
    isHomeRoute: true,
    prefersReducedMotion: false,
    storedPreference: null,
    circuitBreakerTripped: false,
    documentHidden: false,
    gardenInViewport: true,
    webgl2Available: true,
    webgl2MaxTextureSize: 4096,
    onLine: true,
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
    saveData: false,
    effectiveType: "4g",
    downlink: 10,
    rtt: 50,
    navigationType: "navigate",
    domInteractiveMs: 650,
    loadEventEndMs: 1100,
    mainThreadMaxFrameMs: 18,
    mainThreadMedianFrameMs: 16.6,
    ...overrides,
  };
}

function createMemoryStorage(initial?: {
  pref?: "on" | "off" | null;
  breaker?: boolean;
}): GardenStorageAdapter & {
  prefWrites: Array<"on" | "off">;
  breakerTrips: number;
} {
  let pref = initial?.pref ?? null;
  let breaker = initial?.breaker ?? false;
  const prefWrites: Array<"on" | "off"> = [];
  let breakerTrips = 0;

  return {
    prefWrites,
    get breakerTrips() {
      return breakerTrips;
    },
    readPreference: () => pref,
    writePreference: (next) => {
      pref = next;
      prefWrites.push(next);
    },
    isBreakerTripped: () => breaker,
    tripBreaker: () => {
      breaker = true;
      breakerTrips += 1;
    },
  };
}

function createMockHandle(
  overrides: Partial<GardenStageHandleLike> = {},
): GardenStageHandleLike & {
  destroyCalls: number;
  pauseCalls: number;
  resumeCalls: number;
} {
  const handle = {
    backend: "webgl2" as const,
    dpr: 2,
    destroyCalls: 0,
    pauseCalls: 0,
    resumeCalls: 0,
    syncLayout: vi.fn(),
    pause: vi.fn(() => {
      handle.pauseCalls += 1;
    }),
    resume: vi.fn(() => {
      handle.resumeCalls += 1;
    }),
    setTier: vi.fn(),
    emitModalDissolve: vi.fn(),
    setHoveredPlant: vi.fn(),
    destroy: vi.fn(() => {
      handle.destroyCalls += 1;
    }),
    ...overrides,
  };
  return handle;
}

describe("static import & Layer 0 telemetry guards", () => {
  it("restricts pixi.js and gsap imports exclusively to src/lib/garden/pixi-stage.ts", () => {
    const files = listSourceFiles("src");
    const offenders: string[] = [];
    const importLinePattern =
      /^\s*(?:import|export)\b[^;\n]*\bfrom\s+["'](?:pixi\.js(?:\/[^"']*)?|gsap(?:\/[^"']*)?|@gsap\/react)["']/m;
    const dynamicImportPattern =
      /\bimport\s*\(\s*["'](?:pixi\.js(?:\/[^"']*)?|gsap(?:\/[^"']*)?|@gsap\/react)["']\s*\)/;

    for (const file of files) {
      const normalized = relative(".", file).replace(/\\/g, "/");
      if (normalized === "src/lib/garden/pixi-stage.ts") continue;
      const content = readFileSync(file, "utf8");
      if (importLinePattern.test(content) || dynamicImportPattern.test(content)) {
        offenders.push(normalized);
      }
    }

    expect(offenders).toEqual([]);
    const pixiStageContent = readFileSync("src/lib/garden/pixi-stage.ts", "utf8");
    expect(pixiStageContent).toMatch(/from\s+["']pixi\.js["']/);
    expect(pixiStageContent).toMatch(/from\s+["']gsap["']/);
  });

  it("keeps telemetry strictly local in a 64-entry ring buffer without network APIs", () => {
    const telemetrySource = readFileSync("src/lib/observability/telemetry.ts", "utf8");
    expect(telemetrySource).not.toMatch(/\b(fetch|sendBeacon|XMLHttpRequest|WebSocket)\b/);

    let clock = 1000;
    const sink = new LocalRingBufferSink({ capacity: 64, now: () => ++clock });
    for (let i = 0; i < 70; i++) {
      sink.track({
        type: "garden_auto_decision",
        mode: "deny",
        reason: `reason-${i}`,
      });
    }
    sink.track({ type: "webgl_context_lost" });
    sink.track({ type: "garden_perf_downgrade", tier: "reduced", fps: 26 });
    sink.captureError(new Error("boom"), { stage: "mount" });

    const snap = sink.getSnapshot();
    expect(snap.entries).toHaveLength(64);
    expect(snap.counts.total).toBe(64);
    expect(snap.counts.contextLost).toBe(1);
    expect(snap.counts.perfDowngrades).toBe(1);
    expect(snap.counts.errors).toBe(1);
    expect(snap.errors[0]?.message).toBe("boom");
    expect(snap.events[0]).toEqual({
      type: "garden_auto_decision",
      mode: "deny",
      reason: "reason-9",
    });
  });

  it("places balloon exiting rules in @layer utilities so border-color and box-shadow override Tailwind utilities", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const utilIdx = css.indexOf("@layer utilities");
    expect(utilIdx).toBeGreaterThan(-1);
    const utilSection = css.slice(utilIdx);
    expect(utilSection).toMatch(/\.balloon-desktop\[data-state="exiting"\]\s*\{[\s\S]*border-color:\s*transparent;/);
    expect(utilSection).toMatch(/\.balloon-desktop\[data-state="exiting"\]\s*\{[\s\S]*box-shadow:\s*none;/);
    expect(utilSection).toMatch(/\.balloon-mobile\[data-state="exiting"\]\s*\{[\s\S]*border-color:\s*transparent;/);
    expect(utilSection).toMatch(/\.balloon-mobile\[data-state="exiting"\]\s*\{[\s\S]*box-shadow:\s*none;/);
  });
});

describe("evaluateGardenMotionPolicy", () => {
  it("recognizes localized home pathnames", () => {
    expect(isGardenHomePathname("/en/")).toBe(true);
    expect(isGardenHomePathname("/en")).toBe(true);
    expect(isGardenHomePathname("/pt-br/")).toBe(true);
    expect(isGardenHomePathname("/pt-br")).toBe(true);
    expect(isGardenHomePathname("/en/projects/")).toBe(false);
    expect(isGardenHomePathname("/pt-br/about/")).toBe(false);
  });

  it("enforces P0 (!isHomeRoute) for both auto and manual triggers", () => {
    const snap = makeCapableSnapshot({ isHomeRoute: false, storedPreference: "on" });
    expect(evaluateGardenMotionPolicy(snap, "auto")).toMatchObject({
      shouldActivate: false,
      mode: "deny",
      reason: "not-home-route",
    });
    expect(evaluateGardenMotionPolicy(snap, "manual")).toMatchObject({
      shouldActivate: false,
      mode: "deny",
      reason: "not-home-route",
    });
  });

  it("enforces P1 (prefers-reduced-motion): blocks auto even with stored 'on', allows non-persisted manual override", () => {
    const snap = makeCapableSnapshot({
      prefersReducedMotion: true,
      storedPreference: "on",
    });
    expect(evaluateGardenMotionPolicy(snap, "auto")).toMatchObject({
      shouldActivate: false,
      mode: "deny",
      reason: "prefers-reduced-motion",
      persistOnSuccess: false,
    });
    expect(evaluateGardenMotionPolicy(snap, "manual")).toMatchObject({
      shouldActivate: true,
      mode: "activate",
      persistOnSuccess: false,
    });
    expect(
      evaluateGardenMotionPolicy({ ...snap, webgl2Available: false }, "manual"),
    ).toMatchObject({
      shouldActivate: false,
      mode: "deny",
      reason: "webgl2-unavailable",
    });
  });

  it("enforces P2 (saveData & circuitBreakerTripped) and P3 (storedPreference 'off')", () => {
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({ saveData: true, storedPreference: "on" }),
        "auto",
      ),
    ).toMatchObject({ shouldActivate: false, mode: "deny", reason: "save-data" });

    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({ circuitBreakerTripped: true, storedPreference: "on" }),
        "auto",
      ),
    ).toMatchObject({ shouldActivate: false, mode: "deny", reason: "circuit-breaker-tripped" });

    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ storedPreference: "off" }), "auto"),
    ).toMatchObject({ shouldActivate: false, mode: "deny", reason: "stored-preference-off" });

    // Manual overrides P2/P3 when WebGL2 is available, but still denies without WebGL2.
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ circuitBreakerTripped: true }), "manual"),
    ).toMatchObject({ shouldActivate: true, mode: "activate", persistOnSuccess: true });
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({ storedPreference: "off", webgl2Available: false }),
        "manual",
      ),
    ).toMatchObject({ shouldActivate: false, mode: "deny", reason: "webgl2-unavailable" });
  });

  it("enforces P4 (storedPreference 'on'): skips heuristic checks but enforces P1/P2/WebGL2/online/P6", () => {
    const weakWithPrefOn = makeCapableSnapshot({
      storedPreference: "on",
      hardwareConcurrency: 2,
      deviceMemoryGb: 1,
      effectiveType: "2g",
      domInteractiveMs: 6000,
      loadEventEndMs: 9000,
      mainThreadMaxFrameMs: 120,
      mainThreadMedianFrameMs: 90,
    });
    expect(evaluateGardenMotionPolicy(weakWithPrefOn, "auto")).toMatchObject({
      shouldActivate: true,
      mode: "activate",
      reason: "stored-preference-on",
    });

    expect(
      evaluateGardenMotionPolicy({ ...weakWithPrefOn, webgl2Available: false }, "auto"),
    ).toMatchObject({ shouldActivate: false, mode: "deny", reason: "webgl2-unavailable" });

    expect(
      evaluateGardenMotionPolicy({ ...weakWithPrefOn, onLine: false }, "auto"),
    ).toMatchObject({ shouldActivate: false, mode: "deny", reason: "offline" });

    expect(
      evaluateGardenMotionPolicy({ ...weakWithPrefOn, documentHidden: true }, "auto"),
    ).toMatchObject({ shouldActivate: false, mode: "defer", reason: "document-hidden" });
  });

  it("enforces P5 boundaries, Safari/Firefox compensatory timing, back_forward nav, and privacy guard", () => {
    // Exact boundary pass
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({
          hardwareConcurrency: 4,
          deviceMemoryGb: 4,
          downlink: 1.5,
          rtt: 300,
          domInteractiveMs: 2499,
          loadEventEndMs: 4499,
          mainThreadMaxFrameMs: 50,
          mainThreadMedianFrameMs: 42,
        }),
        "auto",
      ),
    ).toMatchObject({ shouldActivate: true, mode: "activate" });

    // Hardware & network failures
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ hardwareConcurrency: 3 }), "auto").reason,
    ).toBe("low-cpu-cores");
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ deviceMemoryGb: 2 }), "auto").reason,
    ).toBe("low-device-memory");
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ effectiveType: "3g" }), "auto").reason,
    ).toBe("slow-network");
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ downlink: 1.4 }), "auto").reason,
    ).toBe("slow-network");
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ rtt: 301 }), "auto").reason,
    ).toBe("slow-network");
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ mainThreadMaxFrameMs: 51 }), "auto").reason,
    ).toBe("main-thread-jank");
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ mainThreadMedianFrameMs: 43 }), "auto")
        .reason,
    ).toBe("main-thread-jank");

    // Safari / Firefox (network unknown -> compensatory timing < 2000ms & < 3000ms)
    const safariPass = makeCapableSnapshot({
      deviceMemoryGb: null,
      effectiveType: null,
      downlink: null,
      rtt: null,
      domInteractiveMs: 1900,
      loadEventEndMs: 2900,
    });
    expect(evaluateGardenMotionPolicy(safariPass, "auto")).toMatchObject({
      shouldActivate: true,
      mode: "activate",
    });

    const safariTooSlow = makeCapableSnapshot({
      ...safariPass,
      domInteractiveMs: 2100,
      loadEventEndMs: 2900,
    });
    expect(evaluateGardenMotionPolicy(safariTooSlow, "auto")).toMatchObject({
      shouldActivate: false,
      mode: "deny",
      reason: "slow-page-load",
    });

    // Unknown platform hints (Safari, Firefox, privacy browsers) activate by default,
    // relying on the runtime FPS watchdog to downgrade if needed.
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({
          hardwareConcurrency: null,
          deviceMemoryGb: null,
          effectiveType: null,
          downlink: null,
          rtt: null,
        }),
        "auto",
      ),
    ).toMatchObject({
      shouldActivate: true,
      mode: "activate",
      reason: "auto-capable",
    });

    // Zeroed connection hints (downlink === 0 && rtt === 0) yield unknown network -> default ON
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({
          hardwareConcurrency: null,
          deviceMemoryGb: null,
          downlink: 0,
          rtt: 0,
        }),
        "auto",
      ),
    ).toMatchObject({
      shouldActivate: true,
      mode: "activate",
      reason: "auto-capable",
    });

    // back_forward navigation activates by default even when connection hints are absent
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({ navigationType: "back_forward", loadEventEndMs: 0 }),
        "auto",
      ),
    ).toMatchObject({ shouldActivate: true, mode: "activate" });

    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({
          navigationType: "back_forward",
          effectiveType: null,
          downlink: null,
          rtt: null,
        }),
        "auto",
      ),
    ).toMatchObject({
      shouldActivate: true,
      mode: "activate",
      reason: "auto-capable",
    });
  });

  it("enforces P6 deferral when hidden or out of viewport in auto mode", () => {
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ gardenInViewport: false }), "auto"),
    ).toMatchObject({
      shouldActivate: false,
      mode: "defer",
      reason: "out-of-viewport",
    });
    expect(
      evaluateGardenMotionPolicy(makeCapableSnapshot({ documentHidden: true }), "auto"),
    ).toMatchObject({
      shouldActivate: false,
      mode: "defer",
      reason: "document-hidden",
    });
    expect(
      evaluateGardenMotionPolicy(
        makeCapableSnapshot({ documentHidden: true, gardenInViewport: false }),
        "manual",
      ),
    ).toMatchObject({
      shouldActivate: true,
      mode: "activate",
    });
  });
});

describe("GardenPerfWatchdog", () => {
  it("ignores low FPS and long tasks during 1500ms warmup grace", () => {
    let now = 0;
    const events: GardenPerfDowngradeEvent[] = [];
    const watchdog = new GardenPerfWatchdog({
      now: () => now,
      onDowngrade: (e) => events.push(e),
    });

    for (let i = 0; i < 30; i++) {
      now += 45; // < 1350ms total
      watchdog.recordFrame(45);
    }
    watchdog.recordLongTask(120);
    watchdog.recordLongTask(120);

    expect(watchdog.getTier()).toBe("full");
    expect(events).toHaveLength(0);
  });

  it("downgrades full -> reduced -> static on sustained low FPS with post-downgrade grace", () => {
    let now = 0;
    const events: GardenPerfDowngradeEvent[] = [];
    const watchdog = new GardenPerfWatchdog({
      now: () => now,
      onDowngrade: (e) => events.push(e),
    });

    // Clear 1500ms warmup
    now = 1600;

    // Feed 2500ms+ of 25 FPS frames (40ms each) -> triggers Step 1
    for (let i = 0; i < 65; i++) {
      now += 40;
      watchdog.recordFrame(40);
    }
    expect(watchdog.getTier()).toBe("reduced");
    expect(events).toHaveLength(1);
    expect(events[0]?.tier).toBe("reduced");
    expect(events[0]?.fps).toBe(25);

    // Next 1500ms post-downgrade grace must be ignored even with 15 FPS frames
    const graceStart = now;
    while (now - graceStart < 1400) {
      now += 70;
      watchdog.recordFrame(70);
    }
    expect(watchdog.getTier()).toBe("reduced");
    expect(events).toHaveLength(1);

    // Clear grace and sustain < 20 FPS for 3000ms -> triggers Step 2
    now += 200;
    for (let i = 0; i < 55; i++) {
      now += 60; // 16.7 FPS
      watchdog.recordFrame(60);
    }
    expect(watchdog.getTier()).toBe("static");
    expect(events).toHaveLength(2);
    expect(events[1]?.tier).toBe("static");
  });

  it("downgrades on long task rules and respects pause/resume grace", () => {
    let now = 2000;
    const events: GardenPerfDowngradeEvent[] = [];
    const watchdog = new GardenPerfWatchdog({
      now: () => now,
      onDowngrade: (e) => events.push(e),
    });

    // Warmup ends at 3500; a single > 60ms long task keeps tier at "full"
    now = 3600;
    watchdog.recordLongTask(70);
    now += 500;
    watchdog.recordLongTask(45); // <= 60ms does not trigger Step 1
    expect(watchdog.getTier()).toBe("full");

    // Pause clears prior 70ms sample; resume grants 1000ms grace
    watchdog.pause();
    watchdog.resume();
    now += 500;
    watchdog.recordLongTask(90); // inside 1000ms resume grace -> ignored
    expect(watchdog.getTier()).toBe("full");

    now += 700; // past resume grace
    watchdog.recordLongTask(70);
    now += 400;
    watchdog.recordLongTask(75);
    expect(watchdog.getTier()).toBe("reduced");

    // Move past 1500ms post-downgrade grace and test extreme > 250ms long task
    now += 1600;
    watchdog.recordLongTask(260);
    expect(watchdog.getTier()).toBe("static");
    expect(events.map((e) => e.tier)).toEqual(["reduced", "static"]);
  });
});

describe("computeGardenLayout", () => {
  it("picks expected breakpoints across desktop and mobile widths", () => {
    expect(pickGardenBreakpoint(1280).aspect).toBe(2.177);
    expect(pickGardenBreakpoint(900).aspect).toBe(1.85);
    expect(pickGardenBreakpoint(600).aspect).toBe(1.55);
    expect(pickGardenBreakpoint(375).aspect).toBe(1.3);
  });

  it("computes exact shelf rects, plant rects, marker coordinates, and mobile tablet exclusion", () => {
    const desktopWidth = 1104;
    const desktopAspect = GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT;
    const desktopHeight = desktopWidth / desktopAspect;
    const desktop = computeGardenLayout(
      { width: desktopWidth, height: desktopHeight, aspect: desktopAspect },
      FALLBACK_SHELF_ASPECT,
      false,
    );

    expect(desktop.scaleFactor).toBe(1);
    expect(desktop.shelf1.left).toBeCloseTo(GARDEN_SHELF_LAYOUT.SHELF_L * desktopWidth, 6);
    expect(desktop.shelf1.width).toBeCloseTo(GARDEN_SHELF_LAYOUT.SHELF_W * desktopWidth, 6);
    expect(desktop.shelf2.top).toBeGreaterThan(desktop.shelf1.top);
    expect(desktop.items).toHaveLength(GARDEN_ITEMS.length);
    expect(desktop.itemsById["tablet"]).toBeDefined();
    expect(desktop.itemsById["tablet"]?.markerData).toBeUndefined();
    expect(desktop.itemsById["piteco"]?.markerData).toBeUndefined();
    expect(desktop.itemsById["lavanda"]?.markerData).toBeDefined();
    expect(desktop.itemsById["bordo"]?.btnLeft).not.toBeNaN();

    const mobileWidth = 360;
    const mobileAspect = 1.3;
    const mobile = computeGardenLayout(
      { width: mobileWidth, height: mobileWidth / mobileAspect, aspect: mobileAspect },
      FALLBACK_SHELF_ASPECT,
      true,
    );

    expect(mobile.scaleFactor).toBeCloseTo(mobileAspect / desktopAspect, 6);
    expect(mobile.items).toHaveLength(GARDEN_ITEMS.length - 1);
    expect(mobile.itemsById["tablet"]).toBeUndefined();
    // mobileX is used on mobile layout for items that define it (bordo: 22.2 vs 22.5, espada: 79.2 vs 72)
    const bordoDesktop = desktop.itemsById["bordo"]!;
    const bordoMobile = mobile.itemsById["bordo"]!;
    expect((bordoDesktop.contentLeft + bordoDesktop.contentW / 2) / desktopWidth).toBeCloseTo(
      0.225,
      6,
    );
    expect((bordoMobile.contentLeft + bordoMobile.contentW / 2) / mobileWidth).toBeCloseTo(
      0.222,
      6,
    );
    const espadaDesktop = desktop.itemsById["espada"]!;
    const espadaMobile = mobile.itemsById["espada"]!;
    expect((espadaDesktop.contentLeft + espadaDesktop.contentW / 2) / desktopWidth).toBeCloseTo(
      0.72,
      6,
    );
    expect((espadaMobile.contentLeft + espadaMobile.contentW / 2) / mobileWidth).toBeCloseTo(
      0.792,
      6,
    );
  });

  it("matches DOM height:auto natural aspect ratio for all garden artwork including bromelia (683x1024)", async () => {
    const desktop = computeGardenLayout(
      { width: 1104, height: 1104 / GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT, aspect: GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT },
      FALLBACK_SHELF_ASPECT,
      false,
    );

    for (const entry of desktop.items) {
      const meta = await sharp(join(process.cwd(), "public", entry.item.img.replace(/^\//, ""))).metadata();
      expect(meta.width).toBeGreaterThan(0);
      expect(meta.height).toBeGreaterThan(0);
      const natural = resolveNaturalSpriteSize(
        entry.imgW,
        entry.imgH,
        meta.width ?? 0,
        meta.height ?? 0,
      );
      expect(natural.width).toBeCloseTo(entry.imgW, 4);
      expect(natural.height).toBeCloseTo(entry.imgW * ((meta.height ?? 1) / (meta.width ?? 1)), 4);
    }

    // Regression check: bromelia (plant-16.webp) is 683x1024 while item.ar is 0.75;
    // PixiJS must preserve its natural rendered height instead of squashing to imgH.
    const bromelia = desktop.itemsById["bromelia"]!;
    const bromeliaNatural = resolveNaturalSpriteSize(bromelia.imgW, bromelia.imgH, 683, 1024);
    expect(bromeliaNatural.height).toBeGreaterThan(bromelia.imgH * 1.1);
    expect(bromeliaNatural.height).toBeCloseTo(bromelia.imgW * (1024 / 683), 4);
  });

  it("keeps pot zone vertices strictly zero and applies smoothstep foliage weights for all 14 plants", () => {
    const plants = GARDEN_ITEMS.filter((item) => !item.decorative && item.kind !== "tablet");
    expect(plants).toHaveLength(14);

    for (const plant of plants) {
      const potTopV = GARDEN_PLANT_POT_TOP_V[plant.id];
      expect(potTopV, `missing calibrated potTopV for ${plant.id}`).toBeDefined();
      expect(potTopV!).toBeGreaterThan(plant.ref.ft);
      expect(potTopV!).toBeLessThan(plant.ref.fb);

      const weights = buildLeafSwayWeights(6, 12, plant.ref.ft, potTopV!);
      expect(weights).toHaveLength(72);

      let prevRowWeight = 1;
      for (let iy = 0; iy < 12; iy += 1) {
        const v = iy / 11;
        const rowWeight = weights[iy * 6]!;

        // Every column in the same row shares the identical vertical weight
        for (let ix = 0; ix < 6; ix += 1) {
          expect(weights[iy * 6 + ix]).toBe(rowWeight);
        }

        if (v >= potTopV!) {
          expect(rowWeight, `${plant.id} row ${iy} (v=${v.toFixed(3)}) must be immobile`).toBe(0);
        } else if (v <= plant.ref.ft) {
          expect(rowWeight, `${plant.id} top row ${iy} must have full sway`).toBe(1);
        } else {
          expect(rowWeight).toBeGreaterThan(0);
          expect(rowWeight).toBeLessThan(1);
        }

        expect(rowWeight).toBeLessThanOrEqual(prevRowWeight);
        prevRowWeight = rowWeight;
      }

      // Pot bottom row (v = 1) must always be strictly zero
      expect(weights[11 * 6]).toBe(0);
    }

    expect(computeLeafSwayWeight(0.6, 0.15, 0.6)).toBe(0);
    expect(computeLeafSwayWeight(0.85, 0.15, 0.6)).toBe(0);
    expect(computeLeafSwayWeight(0.15, 0.15, 0.6)).toBe(1);
  });

  it("provides 3-tone botanical aura palettes and landing anchors for all 14 interactive plants", async () => {
    const plants = GARDEN_ITEMS.filter((item) => !item.decorative && item.kind !== "tablet");
    expect(plants).toHaveLength(14);
    expect(Object.keys(GARDEN_PLANT_AURA_PALETTES).sort()).toEqual(
      plants.map((p) => p.id).sort(),
    );
    expect(Object.keys(GARDEN_PLANT_LANDING_ANCHORS).sort()).toEqual(
      plants.map((p) => p.id).sort(),
    );

    for (const plant of plants) {
      const palette = GARDEN_PLANT_AURA_PALETTES[plant.id];
      expect(palette, `missing aura palette for ${plant.id}`).toBeDefined();
      expect(palette!).toHaveLength(3);
      for (const tone of palette!) {
        expect(Number.isInteger(tone)).toBe(true);
        expect(tone).toBeGreaterThanOrEqual(0x000000);
        expect(tone).toBeLessThanOrEqual(0xffffff);
      }
      expect(new Set(palette).size).toBe(3);
    }

    const desktop = computeGardenLayout(
      { width: 1104, height: 1104 / GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT, aspect: GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    const mobile = computeGardenLayout(
      { width: 360, height: 360 / 1.3, aspect: 1.3 },
      FALLBACK_SHELF_ASPECT,
      true,
    );

    const desktopSpan = computeButterflyWingspanPx(desktop);
    const mobileSpan = computeButterflyWingspanPx(mobile);
    expect(desktopSpan).toBeGreaterThanOrEqual(48);
    expect(desktopSpan).toBeLessThanOrEqual(58);
    expect(mobileSpan).toBeLessThan(desktopSpan);
    expect(mobileSpan).toBeGreaterThanOrEqual(22);

    const lavanda = desktop.itemsById["lavanda"]!;
    const lavandaPerch = resolvePlantLandingPoint(lavanda);
    const lavandaRelY = (lavandaPerch.y - lavanda.contentTop) / lavanda.contentH;
    expect(lavandaRelY).toBeGreaterThanOrEqual(0.22);
    expect(lavandaRelY).toBeLessThanOrEqual(0.28);

    for (const plant of plants) {
      const entry = desktop.itemsById[plant.id]!;
      const auraBounds = resolvePlantAuraBounds(entry);
      expect(auraBounds.width).toBeGreaterThan(entry.contentW);
      expect(auraBounds.height).toBeGreaterThan(entry.contentH * 0.7);
    }

    const wingLeftMeta = await sharp(
      join(process.cwd(), "public/images/garden/butterfly-wing-left.webp"),
    ).metadata();
    const wingRightMeta = await sharp(
      join(process.cwd(), "public/images/garden/butterfly-wing-right.webp"),
    ).metadata();
    const bodyMeta = await sharp(
      join(process.cwd(), "public/images/garden/butterfly-body.webp"),
    ).metadata();
    expect([wingLeftMeta.width, wingLeftMeta.height]).toEqual([184, 256]);
    expect([wingRightMeta.width, wingRightMeta.height]).toEqual([184, 256]);
    expect([bodyMeta.width, bodyMeta.height]).toEqual([116, 256]);
  });
});

describe("GardenAnimationEngine & Storage Resilience", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("cancels mid-import and mid-init mounts via opGeneration without leaking stages", async () => {
    let resolveImport!: (mod: { mountGardenPixiStage: () => Promise<GardenStageHandleLike> }) => void;
    let markImportCalled!: () => void;
    const importCalled = new Promise<void>((res) => {
      markImportCalled = res;
    });
    const importPromise = new Promise<{
      mountGardenPixiStage: () => Promise<GardenStageHandleLike>;
    }>((res) => {
      resolveImport = res;
    });

    const storage = createMemoryStorage();
    const mountStageSpy = vi.fn();
    const engine = new GardenAnimationEngine({
      storage,
      isHomeRoute: () => true,
      probeCapabilities: async () => makeCapableSnapshot(),
      loadStageModule: () => {
        markImportCalled();
        return importPromise;
      },
    });

    const fakeHost = {} as HTMLElement;
    const layout = computeGardenLayout(
      { width: 1000, height: 1000 / 2.177, aspect: 2.177 },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    engine.registerHost(fakeHost, layout);

    const enablePromise = engine.enable("manual");
    await importCalled;
    expect(engine.getStatus()).toBe("loading");

    // User clicks OFF while dynamic import is still in flight
    engine.disable({ persist: true });
    expect(engine.getStatus()).toBe("off");
    expect(storage.prefWrites).toEqual(["off"]);

    const lateHandle = createMockHandle();
    resolveImport({
      mountGardenPixiStage: async () => {
        mountStageSpy();
        return lateHandle;
      },
    });
    await enablePromise;

    expect(engine.getStatus()).toBe("off");
    expect(engine.isCanvasReady()).toBe(false);
    expect(mountStageSpy).not.toHaveBeenCalled();
    expect(lateHandle.destroyCalls).toBe(0);

    // Case 2: Cancel while mountGardenPixiStage is pending -> late handle must be destroyed immediately
    let resolveMount!: (handle: GardenStageHandleLike) => void;
    let markMountCalled!: () => void;
    const mountCalled = new Promise<void>((res) => {
      markMountCalled = res;
    });
    const mountPromise = new Promise<GardenStageHandleLike>((res) => {
      resolveMount = res;
    });
    const engine2 = new GardenAnimationEngine({
      storage: createMemoryStorage(),
      isHomeRoute: () => true,
      probeCapabilities: async () => makeCapableSnapshot(),
      loadStageModule: async () => ({
        mountGardenPixiStage: () => {
          markMountCalled();
          return mountPromise;
        },
      }),
    });
    engine2.registerHost(fakeHost, layout);
    const enable2 = engine2.enable("manual");
    await mountCalled;
    expect(engine2.getStatus()).toBe("loading");

    engine2.unregisterHost(fakeHost); // simulates route leave mid-init
    const orphanedHandle = createMockHandle();
    resolveMount(orphanedHandle);
    await enable2;

    expect(orphanedHandle.destroyCalls).toBe(1);
    expect(engine2.getStatus()).toBe("off");
  });

  it("handles manual reduced-motion override without persisting 'on', and preserves 'on' on navigation leave", async () => {
    const storage = createMemoryStorage();
    const sink = new LocalRingBufferSink();
    const handle = createMockHandle();
    let reduced = true;

    const engine = new GardenAnimationEngine({
      storage,
      telemetry: sink,
      isHomeRoute: () => true,
      waitForAutoIdle: async () => {},
      probeCapabilities: async (opts) =>
        makeCapableSnapshot({
          prefersReducedMotion: reduced,
          storedPreference: opts.storedPreference ?? null,
          circuitBreakerTripped: opts.circuitBreakerTripped ?? false,
        }),
      loadStageModule: async () => ({
        mountGardenPixiStage: async (opts) => {
          opts.onFirstFrame?.();
          return handle;
        },
      }),
    });

    const fakeHost = {} as HTMLElement;
    const layout = computeGardenLayout(
      { width: 1000, height: 1000 / 2.177, aspect: 2.177 },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    engine.registerHost(fakeHost, layout);

    // Auto blocked by reduced motion
    await engine.scheduleAutoEvaluation();
    expect(engine.getStatus()).toBe("off");
    expect(sink.getSnapshot().lastAutoDecision).toMatchObject({
      mode: "deny",
      reason: "prefers-reduced-motion",
    });

    // Manual overrides reduced motion for the session without persisting "on"
    await engine.enable("manual");
    expect(engine.getStatus()).toBe("on");
    expect(engine.isCanvasReady()).toBe(true);
    expect(storage.readPreference()).toBeNull();

    // Disable & enable with reduced motion OFF -> persists "on"
    engine.disable({ persist: true });
    expect(storage.readPreference()).toBe("off");

    reduced = false;
    await engine.enable("manual");
    expect(engine.getStatus()).toBe("on");
    expect(storage.readPreference()).toBe("on");

    // Leaving Home unregisters host -> tears down stage, keeps stored "on"
    engine.unregisterHost(fakeHost);
    expect(engine.getStatus()).toBe("off");
    expect(engine.isCanvasReady()).toBe(false);
    expect(handle.destroyCalls).toBeGreaterThanOrEqual(2);
    expect(storage.readPreference()).toBe("on");

    // Returning to Home re-registers host and allows OFF -> ON re-enable cleanly
    engine.registerHost(fakeHost, layout);
    await engine.enable("manual");
    expect(engine.getStatus()).toBe("on");
    expect(engine.isCanvasReady()).toBe(true);
  });

  it("trips sessionStorage circuit breaker on context loss / mount error and pauses/resumes on visibility", async () => {
    const storage = createMemoryStorage({ pref: "on" });
    const sink = new LocalRingBufferSink();
    const handle = createMockHandle();
    let triggerContextLost: (() => void) | undefined;

    const engine = new GardenAnimationEngine({
      storage,
      telemetry: sink,
      isHomeRoute: () => true,
      probeCapabilities: async (opts) =>
        makeCapableSnapshot({
          storedPreference: opts.storedPreference ?? null,
          circuitBreakerTripped: opts.circuitBreakerTripped ?? false,
        }),
      loadStageModule: async () => ({
        mountGardenPixiStage: async (opts) => {
          triggerContextLost = opts.onContextLost;
          opts.onFirstFrame?.();
          return handle;
        },
      }),
    });

    const fakeHost = {} as HTMLElement;
    const layout = computeGardenLayout(
      { width: 1000, height: 1000 / 2.177, aspect: 2.177 },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    engine.registerHost(fakeHost, layout);

    await engine.enable("auto");
    expect(engine.getStatus()).toBe("on");

    engine.handleVisibilityChange(true);
    expect(handle.pauseCalls).toBe(1);
    engine.handleVisibilityChange(false);
    expect(handle.resumeCalls).toBe(1);

    // WebGL context loss falls back cleanly & trips breaker
    triggerContextLost?.();
    expect(engine.getStatus()).toBe("failed");
    expect(engine.isCanvasReady()).toBe(false);
    expect(storage.isBreakerTripped()).toBe(true);
    expect(sink.getSnapshot().counts.contextLost).toBe(1);

    // Subsequent auto attempt is blocked by breaker even though stored pref is "on"
    engine.disable({ persist: false });
    await engine.enable("auto");
    expect(engine.getStatus()).toBe("off");
    expect(sink.getSnapshot().lastAutoDecision).toMatchObject({
      mode: "deny",
      reason: "circuit-breaker-tripped",
    });
  });

  it("resists SecurityError from localStorage and sessionStorage without throwing", () => {
    const securityError = new Error("SecurityError: storage blocked");
    securityError.name = "SecurityError";

    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw securityError;
        },
        setItem: () => {
          throw securityError;
        },
      },
      sessionStorage: {
        getItem: () => {
          throw securityError;
        },
        setItem: () => {
          throw securityError;
        },
      },
    });

    const storage = createBrowserStorageAdapter();
    expect(storage.readPreference()).toBeNull();
    expect(storage.isBreakerTripped()).toBe(false);

    expect(() => storage.writePreference("on")).not.toThrow();
    expect(storage.readPreference()).toBe("on");

    expect(() => storage.tripBreaker()).not.toThrow();
    expect(storage.isBreakerTripped()).toBe(true);

    expect(ANIMATIONS_PREF_KEY).toBe("cb-garden-animations");
    expect(ANIMATIONS_BREAKER_KEY).toBe("cb-garden-anim-breaker");
  });

  it("falls back to static and trips circuit breaker if stage import exceeds 8000ms timeout", async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const sink = new LocalRingBufferSink();
    const engine = new GardenAnimationEngine({
      storage,
      telemetry: sink,
      isHomeRoute: () => true,
      probeCapabilities: async () => makeCapableSnapshot(),
      loadStageModule: () => new Promise(() => {}),
    });

    const fakeHost = {} as HTMLElement;
    const layout = computeGardenLayout(
      { width: 1000, height: 1000 / 2.177, aspect: 2.177 },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    engine.registerHost(fakeHost, layout);

    const pending = engine.enable("manual");
    await vi.advanceTimersByTimeAsync(8050);
    await pending;

    expect(engine.getStatus()).toBe("failed");
    expect(engine.isCanvasReady()).toBe(false);
    expect(storage.isBreakerTripped()).toBe(true);
    expect(sink.getSnapshot().counts.fallbacks).toBe(1);
    expect(sink.getSnapshot().counts.errors).toBe(1);
  });

  it("forwards emitModalDissolve only when active ON and unpaused by visibility or viewport", async () => {
    const handle = createMockHandle();
    const storage = createMemoryStorage();
    const engine = new GardenAnimationEngine({
      storage,
      isHomeRoute: () => true,
      isDocumentHidden: () => false,
      probeCapabilities: async () => makeCapableSnapshot(),
      loadStageModule: async () => ({
        mountGardenPixiStage: async (opts) => {
          opts.onFirstFrame?.();
          return handle;
        },
      }),
    });

    const sampleRect = { left: 120, top: 80, width: 360, height: 240, flip: false };

    // No-op before activation ("off")
    engine.emitModalDissolve(sampleRect);
    expect(handle.emitModalDissolve).not.toHaveBeenCalled();

    const fakeHost = {} as HTMLElement;
    const layout = computeGardenLayout(
      { width: 1000, height: 1000 / 2.177, aspect: 2.177 },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    engine.registerHost(fakeHost, layout);

    await engine.enable("manual");
    expect(engine.getStatus()).toBe("on");

    // Active ON + visible -> forwards rect
    engine.emitModalDissolve(sampleRect);
    expect(handle.emitModalDissolve).toHaveBeenCalledTimes(1);
    expect(handle.emitModalDissolve).toHaveBeenCalledWith(sampleRect);

    // Paused by hidden tab -> strict no-op
    engine.handleVisibilityChange(true);
    engine.emitModalDissolve(sampleRect);
    expect(handle.emitModalDissolve).toHaveBeenCalledTimes(1);

    // Tab visible again, but off-viewport -> strict no-op
    engine.handleVisibilityChange(false);
    engine.setViewportVisible(false);
    engine.emitModalDissolve(sampleRect);
    expect(handle.emitModalDissolve).toHaveBeenCalledTimes(1);

    // Back in viewport -> emits again
    engine.setViewportVisible(true);
    engine.emitModalDissolve({ ...sampleRect, flip: true });
    expect(handle.emitModalDissolve).toHaveBeenCalledTimes(2);
    expect(handle.emitModalDissolve).toHaveBeenLastCalledWith({ ...sampleRect, flip: true });

    // Disabled -> strict no-op
    engine.disable({ persist: true });
    engine.emitModalDissolve(sampleRect);
    expect(handle.emitModalDissolve).toHaveBeenCalledTimes(2);
  });

  it("forwards setHoveredPlant only when active ON and unpaused, deduplicating repeats", async () => {
    const handle = createMockHandle();
    const engine = new GardenAnimationEngine({
      storage: createMemoryStorage(),
      isHomeRoute: () => true,
      isDocumentHidden: () => false,
      probeCapabilities: async () => makeCapableSnapshot(),
      loadStageModule: async () => ({
        mountGardenPixiStage: async (opts) => {
          opts.onFirstFrame?.();
          return handle;
        },
      }),
    });

    // No-op before activation
    engine.setHoveredPlant("lavanda");
    expect(handle.setHoveredPlant).not.toHaveBeenCalled();

    const fakeHost = {} as HTMLElement;
    const layout = computeGardenLayout(
      { width: 1000, height: 1000 / 2.177, aspect: 2.177 },
      FALLBACK_SHELF_ASPECT,
      false,
    );
    engine.registerHost(fakeHost, layout);

    await engine.enable("manual");
    expect(engine.getStatus()).toBe("on");

    // Active ON + visible -> forwards hover transitions and deduplicates repeats
    engine.setHoveredPlant("lavanda");
    engine.setHoveredPlant("lavanda");
    expect(handle.setHoveredPlant).toHaveBeenCalledTimes(1);
    expect(handle.setHoveredPlant).toHaveBeenLastCalledWith("lavanda");

    engine.setHoveredPlant(null);
    expect(handle.setHoveredPlant).toHaveBeenCalledTimes(2);
    expect(handle.setHoveredPlant).toHaveBeenLastCalledWith(null);

    // Paused -> strict no-op
    engine.handleVisibilityChange(true);
    engine.setHoveredPlant("girassol");
    expect(handle.setHoveredPlant).toHaveBeenCalledTimes(2);

    // Disabled -> strict no-op and resets hover tracking for future enable
    engine.handleVisibilityChange(false);
    engine.disable({ persist: true });
    engine.setHoveredPlant("rosa");
    expect(handle.setHoveredPlant).toHaveBeenCalledTimes(2);

    await engine.enable("manual");
    engine.setHoveredPlant("rosa");
    expect(handle.setHoveredPlant).toHaveBeenCalledTimes(3);
    expect(handle.setHoveredPlant).toHaveBeenLastCalledWith("rosa");
  });
});
