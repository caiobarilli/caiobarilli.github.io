import gsap from "gsap";
import {
  Application,
  Assets,
  Cache,
  Color,
  Container,
  MeshPlane,
  Sprite,
  Texture,
  WebGLRenderer,
  type Buffer,
  type Ticker,
  type UnresolvedAsset,
} from "pixi.js";
import { GARDEN_ITEMS, GARDEN_SHELF_IMG, type GardenItem } from "@/content/garden";
import {
  buildLeafSwayWeights,
  computeButterflyWingspanPx,
  computeLeafSwayWeight,
  DEFAULT_PLANT_POT_TOP_V,
  GARDEN_PLANT_AURA_PALETTES,
  GARDEN_PLANT_POT_TOP_V,
  resolveNaturalSpriteSize,
  resolvePlantAuraBounds,
  resolvePlantLandingPoint,
  type GardenComputedLayout,
  type GardenModalDissolveRect,
} from "./layout";
import { getGardenTestOverrides } from "./motion-policy";
import {
  GardenPerfWatchdog,
  observeLongTasks,
  type GardenPerfDowngradeEvent,
  type GardenPerfTier,
} from "./watchdog";

export type GardenStageBackend = "webgpu" | "webgl2";

export type GardenPixiStageOptions = {
  host: HTMLElement;
  layout: GardenComputedLayout;
  isCancelled: () => boolean;
  onFirstFrame?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onPerfDowngrade?: (event: GardenPerfDowngradeEvent) => void;
};

export type GardenPixiStageHandle = {
  backend: GardenStageBackend;
  dpr: number;
  syncLayout: (layout: GardenComputedLayout) => void;
  pause: () => void;
  resume: () => void;
  setTier: (tier: GardenPerfTier) => void;
  emitModalDissolve: (rect: GardenModalDissolveRect) => void;
  setHoveredPlant: (id: string | null) => void;
  destroy: () => void;
};

const TEXTURE_BATCH_SIZE = 4;
const STAGE_MOUNT_TIMEOUT_MS = 8000;
const MAX_ANISOTROPY_TARGET = 4;
const PLANT_MESH_VERTICES_X = 6;
const PLANT_MESH_VERTICES_Y = 12;
const HOVER_SPRING_K = 52;
const HOVER_SPRING_DAMP = 5.6;
const HOVER_KICK_VEL_PX = 26;
const REDUCED_TIER_SWAY_SCALE = 0.5;
const MAX_DISSOLVE_PARTICLES_FULL = 42;
const MAX_DISSOLVE_PARTICLES_REDUCED = 18;
const MAX_AURA_PARTICLES_FULL = 56;
const MAX_AURA_PARTICLES_REDUCED = 24;
const AURA_EMIT_RATE_FULL = 12;
const AURA_EMIT_RATE_REDUCED = 6;
const SPORE_TEXTURE_SIZE = 48;
const SPORE_OVERLAP_MARGIN_PX = 48;
const FALLBACK_ACCENT_TINT = 0xbbef68;
const FALLBACK_DEEP_TINT = 0x3b6e26;
const FALLBACK_LEAF_TINT = 0x6ea33f;

const BUTTERFLY_WING_LEFT_URL = "/images/garden/butterfly-wing-left.webp";
const BUTTERFLY_WING_RIGHT_URL = "/images/garden/butterfly-wing-right.webp";
const BUTTERFLY_BODY_URL = "/images/garden/butterfly-body.webp";
const BUTTERFLY_URLS = [
  BUTTERFLY_WING_LEFT_URL,
  BUTTERFLY_WING_RIGHT_URL,
  BUTTERFLY_BODY_URL,
] as const;
const BUTTERFLY_SOURCE_WINGSPAN_PX = 368;
const BUTTERFLY_MIN_FLIGHT_WING_SCALE = 0.18;
const BUTTERFLY_MAX_FLIGHT_WING_SCALE = 1.0;
const BUTTERFLY_MIN_REST_WING_SCALE = 0.38;
const BUTTERFLY_MAX_REST_WING_SCALE = 0.96;
const BUTTERFLY_LANDING_IMPULSE_VEL_PX = 16;
const BUTTERFLY_TAKEOFF_IMPULSE_VEL_PX = 10;

export type GardenStageSpriteRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type GardenButterflyPhase = "entering" | "flying" | "landed" | "idle";

export type GardenButterflyDebugState = {
  active: boolean;
  phase: GardenButterflyPhase;
  targetPlantId: string | null;
  landedPlantId: string | null;
  x: number;
  y: number;
  activeAuraPlants: string[];
};

declare global {
  interface Window {
    __GARDEN_STAGE_RECTS__?: Record<string, GardenStageSpriteRect>;
    __GARDEN_BUTTERFLY_STATE__?: GardenButterflyDebugState;
  }
}

const activeUrlOwners = new Map<string, number>();
let pendingAssetsUnload: Promise<void> = Promise.resolve();

function claimGardenUrls(urls: readonly string[], ownedByStage: Set<string>): void {
  for (const url of urls) {
    if (ownedByStage.has(url)) continue;
    ownedByStage.add(url);
    activeUrlOwners.set(url, (activeUrlOwners.get(url) ?? 0) + 1);
  }
}

function releaseGardenUrls(urls: readonly string[]): string[] {
  const unowned: string[] = [];
  for (const url of urls) {
    const prev = activeUrlOwners.get(url) ?? 0;
    if (prev <= 1) {
      activeUrlOwners.delete(url);
      unowned.push(url);
    } else {
      activeUrlOwners.set(url, prev - 1);
    }
  }
  return unowned;
}

function createAbortError(message = "Garden stage mount cancelled"): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function getEffectiveDpr(): number {
  if (typeof window === "undefined") return 1;
  return Math.min(window.devicePixelRatio || 1, 2);
}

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

function nextAnimationFrame(isCancelled: () => boolean): Promise<void> {
  if (typeof requestAnimationFrame !== "function") {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (isCancelled()) reject(createAbortError());
        else resolve();
      }, 16);
    });
  }
  return new Promise((resolve, reject) => {
    requestAnimationFrame(() => {
      if (isCancelled()) {
        reject(createAbortError());
      } else {
        resolve();
      }
    });
  });
}

function queueAssetsUnload(urls: readonly string[]): void {
  if (urls.length === 0) return;

  pendingAssetsUnload = pendingAssetsUnload
    .catch(() => {})
    .then(async () => {
      const cachedUrls = urls.filter(
        (url) => (activeUrlOwners.get(url) ?? 0) === 0 && Cache.has(url),
      );
      if (cachedUrls.length === 0) return;
      try {
        await Assets.unload(cachedUrls);
      } catch {
        // Ignore cache unload errors during teardown.
      }
    });
}

type AnimatedPlant = {
  id: string;
  plane: MeshPlane;
  geometry: MeshPlane["geometry"];
  posBuffer: Buffer;
  restPositions: Float32Array;
  weights: Float32Array;
  invScaleX: number;
  invScaleY: number;
  ampPx: number;
  ampFactor: number;
  breathAmpPx: number;
  freq1: number;
  freq2: number;
  breathFreq: number;
  phase1: number;
  phase2: number;
  hoverPos: number;
  hoverVel: number;
  hoverDir: number;
  currentSwayDxScreen: number;
  currentSwayDyScreen: number;
};

function isAnimatedPlantItem(item: GardenItem): boolean {
  return !item.decorative && item.kind !== "tablet";
}

function resolveSafeMaxAnisotropy(app: Application): number {
  try {
    if (app.renderer instanceof WebGLRenderer) {
      const ext = app.renderer.context.extensions.anisotropicFiltering;
      const gl = app.renderer.gl;
      if (ext && gl) {
        const hwMax = Number(gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
        if (Number.isFinite(hwMax) && hwMax > 1) {
          return Math.min(MAX_ANISOTROPY_TARGET, Math.floor(hwMax));
        }
      }
    }
  } catch {
    // Ignore anisotropy probing failures on restricted WebGL2 drivers.
  }
  return 1;
}

function buildTextureAssetDescriptor(url: string, maxAnisotropy: number): UnresolvedAsset {
  return {
    alias: url,
    src: url,
    data: {
      autoGenerateMipmaps: true,
      scaleMode: "linear",
      mipmapFilter: "linear",
      ...(maxAnisotropy > 1 ? { maxAnisotropy } : {}),
    },
  };
}

function configureGardenTextureSampling(texture: Texture, maxAnisotropy: number): void {
  const source = texture.source;
  if (!source || source.destroyed) return;
  let styleChanged = false;
  if (!source.autoGenerateMipmaps) {
    source.autoGenerateMipmaps = true;
  }
  if (source.scaleMode !== "linear") {
    source.scaleMode = "linear";
    styleChanged = true;
  }
  if (source.mipmapFilter !== "linear") {
    source.mipmapFilter = "linear";
    styleChanged = true;
  }
  if (maxAnisotropy > 1 && source.maxAnisotropy !== maxAnisotropy) {
    source.maxAnisotropy = maxAnisotropy;
    styleChanged = true;
  }
  if (styleChanged) {
    source.style.update();
  }
}

type SporeSlot = {
  sprite: Sprite;
  active: boolean;
  seq: number;
  state: { p: number };
  tween: gsap.core.Tween | null;
};

type AuraParticleSlot = {
  sprite: Sprite;
  active: boolean;
  ageSec: number;
  lifeSec: number;
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  baseScale: number;
  peakAlpha: number;
};

type ButterflyFlightState = {
  phase: GardenButterflyPhase;
  targetPlantId: string | null;
  landedPlantId: string | null;
  x: number;
  y: number;
  rotation: number;
  rigBaseScale: number;
  wingspanPx: number;
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  p3x: number;
  p3y: number;
  flightElapsedSec: number;
  flightDurationSec: number;
  landElapsedSec: number;
  landDurationSec: number;
  landJitterX: number;
  landJitterY: number;
  swayV: number;
  perchRotation: number;
  wingPhase: number;
  wingFreqHz: number;
  wingLeftScaleX: number;
  wingRightScaleX: number;
  recentVisits: string[];
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeAngleRad(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function evaluateCubicBezierPointAndDerivative(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  u: number,
): { x: number; y: number; dx: number; dy: number } {
  const inv = 1 - u;
  const inv2 = inv * inv;
  const u2 = u * u;
  const x =
    inv2 * inv * p0x + 3 * inv2 * u * p1x + 3 * inv * u2 * p2x + u2 * u * p3x;
  const y =
    inv2 * inv * p0y + 3 * inv2 * u * p1y + 3 * inv * u2 * p2y + u2 * u * p3y;
  const dx = 3 * inv2 * (p1x - p0x) + 6 * inv * u * (p2x - p1x) + 3 * u2 * (p3x - p2x);
  const dy = 3 * inv2 * (p1y - p0y) + 6 * inv * u * (p2y - p1y) + 3 * u2 * (p3y - p2y);
  return { x, y, dx, dy };
}

function computeFlightWingNorm(phase: number): number {
  const harmonic = 0.86 * Math.sin(phase) + 0.14 * Math.sin(phase * 2 - 0.5);
  return clampNumber(0.5 + 0.5 * harmonic, 0, 1);
}

function computeRestingWingScaleX(landElapsedSec: number): number {
  const cycle = landElapsedSec * 1.85;
  const wave = 0.5 + 0.5 * Math.sin(cycle + 0.35 * Math.sin(cycle * 0.5));
  const shaped = wave * wave * (3 - 2 * wave);
  const pauseMod = 0.92 + 0.08 * Math.sin(landElapsedSec * 0.9);
  return clampNumber(
    BUTTERFLY_MIN_REST_WING_SCALE +
      (BUTTERFLY_MAX_REST_WING_SCALE - BUTTERFLY_MIN_REST_WING_SCALE) * shaped * pauseMod,
    BUTTERFLY_MIN_REST_WING_SCALE,
    BUTTERFLY_MAX_REST_WING_SCALE,
  );
}

function spawnAuraParticleInSlot(
  slot: AuraParticleSlot,
  entry: GardenComputedLayout["items"][number],
  palette: readonly [number, number, number],
  scaleFactor: number,
): void {
  const bounds = resolvePlantAuraBounds(entry);
  if (bounds.width <= 4 || bounds.height <= 4) return;

  // Distribute motes across the entire foliage area AND outer leaf/bloom edges (never a circle).
  let normX: number;
  let normY: number;
  if (Math.random() < 0.55) {
    normX = 0.08 + Math.random() * 0.84;
    normY = 0.04 + Math.random() * 0.88;
  } else if (Math.random() < 0.48) {
    // Upper crown & bloom perimeter
    normX = 0.1 + Math.random() * 0.8;
    normY = Math.random() * 0.24;
  } else {
    // Left and right outer leaf silhouettes
    normX = Math.random() < 0.5 ? Math.random() * 0.22 : 0.78 + Math.random() * 0.22;
    normY = 0.12 + Math.random() * 0.74;
  }

  const startX = bounds.left + normX * bounds.width;
  const startY = bounds.top + normY * bounds.height;
  const centerX = bounds.left + bounds.width * 0.5;
  const outwardNormX = (startX - centerX) / Math.max(12, bounds.width * 0.5);
  const scaleClamped = Math.max(0.68, scaleFactor);

  slot.active = true;
  slot.ageSec = 0;
  slot.lifeSec = 1.25 + Math.random() * 0.85;
  slot.startX = startX;
  slot.startY = startY;
  slot.vx = (outwardNormX * (4 + Math.random() * 8) + (Math.random() - 0.5) * 5) * scaleClamped;
  slot.vy = -(10 + Math.random() * 14) * scaleClamped;
  slot.swayAmp = (3 + Math.random() * 5.5) * scaleClamped;
  slot.swayFreq = 1.8 + Math.random() * 1.4;
  slot.swayPhase = Math.random() * Math.PI * 2;

  const moteSizePx = (3.5 + Math.random() * 5.0) * scaleClamped;
  slot.baseScale = moteSizePx / 0.72 / SPORE_TEXTURE_SIZE;
  slot.peakAlpha = 0.42 + Math.random() * 0.36;

  slot.sprite.tint = palette[Math.floor(Math.random() * palette.length)] ?? palette[0];
  slot.sprite.position.set(startX, startY);
  slot.sprite.scale.set(slot.baseScale * 0.55);
  slot.sprite.alpha = 0;
  slot.sprite.visible = true;
}

function advanceAuraParticleSlot(slot: AuraParticleSlot, dtSec: number): void {
  slot.ageSec += dtSec;
  if (slot.ageSec >= slot.lifeSec) {
    slot.active = false;
    slot.sprite.visible = false;
    slot.sprite.alpha = 0;
    return;
  }

  const p = slot.ageSec / slot.lifeSec;
  const alphaEnv =
    p < 0.22
      ? Math.sin((p / 0.22) * Math.PI * 0.5)
      : p < 0.52
        ? 1
        : Math.pow(Math.max(0, 1 - (p - 0.52) / 0.48), 1.45);
  const scaleEnv = 0.55 + 0.5 * Math.sin(p * Math.PI);
  const swayX =
    Math.sin(slot.ageSec * slot.swayFreq + slot.swayPhase) * slot.swayAmp * Math.sin(p * Math.PI);

  slot.sprite.position.set(slot.startX + slot.vx * slot.ageSec + swayX, slot.startY + slot.vy * slot.ageSec);
  slot.sprite.scale.set(slot.baseScale * scaleEnv);
  slot.sprite.alpha = slot.peakAlpha * alphaEnv;
}

function createSporeTexture(): Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = SPORE_TEXTURE_SIZE;
  canvas.height = SPORE_TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const center = SPORE_TEXTURE_SIZE / 2;
  const grad = ctx.createRadialGradient(center, center, 0, center, center, center);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.38, "rgba(255, 255, 255, 0.92)");
  grad.addColorStop(0.68, "rgba(255, 255, 255, 0.38)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SPORE_TEXTURE_SIZE, SPORE_TEXTURE_SIZE);

  return Texture.from(canvas, true);
}

function createCssColorResolver(): (raw: string) => number | null {
  let probeCtx: CanvasRenderingContext2D | null | undefined;
  const cache = new Map<string, number | null>();
  return (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (cache.has(trimmed)) {
      return cache.get(trimmed) ?? null;
    }
    let resolved: number | null = null;
    try {
      resolved = new Color(trimmed).toNumber();
    } catch {
      if (typeof document !== "undefined") {
        if (probeCtx === undefined) {
          const probe = document.createElement("canvas");
          probe.width = 1;
          probe.height = 1;
          probeCtx = probe.getContext("2d", { willReadFrequently: true });
        }
        if (probeCtx) {
          probeCtx.clearRect(0, 0, 1, 1);
          probeCtx.fillStyle = "rgba(0, 0, 0, 0)";
          probeCtx.fillStyle = trimmed;
          probeCtx.fillRect(0, 0, 1, 1);
          const pixel = probeCtx.getImageData(0, 0, 1, 1).data;
          if ((pixel[3] ?? 0) > 0) {
            resolved = ((pixel[0] ?? 0) << 16) | ((pixel[1] ?? 0) << 8) | (pixel[2] ?? 0);
          }
        }
      }
    }
    cache.set(trimmed, resolved);
    return resolved;
  };
}

function mixRgbTint(a: number, b: number, ratioB: number): number {
  const t = Math.max(0, Math.min(1, ratioB));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

function readSporeTints(
  resolveCssColor: (raw: string) => number | null,
): [number, number, number] {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return [FALLBACK_DEEP_TINT, FALLBACK_LEAF_TINT, FALLBACK_ACCENT_TINT];
  }
  const styles = getComputedStyle(document.documentElement);
  const accent = resolveCssColor(styles.getPropertyValue("--accent")) ?? FALLBACK_ACCENT_TINT;
  const deep = resolveCssColor(styles.getPropertyValue("--accent-text")) ?? FALLBACK_DEEP_TINT;
  const leaf = mixRgbTint(deep, accent, 0.42);
  return [deep, leaf, accent];
}

function detachTweenFromContext(gsapCtx: gsap.Context, tween: gsap.core.Tween | null): void {
  if (!tween) return;
  const ctxData = (gsapCtx as { data?: unknown[] }).data;
  if (Array.isArray(ctxData)) {
    const idx = ctxData.indexOf(tween);
    if (idx !== -1) {
      ctxData.splice(idx, 1);
    }
  }
}

function releaseSporeSlot(gsapCtx: gsap.Context, slot: SporeSlot): void {
  const prevTween = slot.tween;
  slot.tween = null;
  slot.active = false;
  slot.sprite.visible = false;
  slot.sprite.alpha = 0;
  if (prevTween) {
    prevTween.kill();
    detachTweenFromContext(gsapCtx, prevTween);
  }
}

function sampleRectPerimeterPoint(
  rect: GardenModalDissolveRect,
  index: number,
  total: number,
): { x: number; y: number } {
  // 25% of spores originate slightly inside the dissolving card edge so the
  // surface itself appears to release pollen as the feathered mask recedes.
  if (index % 4 === 3) {
    const insetX = rect.width * (0.08 + Math.random() * 0.84);
    const insetY = rect.height * (0.08 + Math.random() * 0.84);
    return { x: rect.left + insetX, y: rect.top + insetY };
  }

  const perimeter = 2 * (rect.width + rect.height);
  const t = ((index + 0.15 + Math.random() * 0.7) / total) * perimeter;
  const jitter = () => (Math.random() - 0.5) * 14;

  if (t < rect.width) {
    return { x: rect.left + t, y: rect.top + jitter() };
  }
  if (t < rect.width + rect.height) {
    return { x: rect.left + rect.width + jitter(), y: rect.top + (t - rect.width) };
  }
  if (t < 2 * rect.width + rect.height) {
    return {
      x: rect.left + rect.width - (t - rect.width - rect.height),
      y: rect.top + rect.height + jitter(),
    };
  }
  return {
    x: rect.left + jitter(),
    y: rect.top + rect.height - (t - 2 * rect.width - rect.height),
  };
}

/**
 * Mounts the PixiJS v8 + GSAP stage inside `options.host`, matching `GardenComputedLayout` 1:1.
 * This is the sole module in the codebase permitted to import `pixi.js` and `gsap`.
 */
export async function mountGardenPixiStage(
  options: GardenPixiStageOptions,
): Promise<GardenPixiStageHandle> {
  const { host, isCancelled } = options;
  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  const remainingTimeoutMs = (): number => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return Math.max(1, STAGE_MOUNT_TIMEOUT_MS - (now - startedAt));
  };

  if (isCancelled()) {
    throw createAbortError();
  }

  const overrides = getGardenTestOverrides();
  if (overrides?.forceInitDelayMs && overrides.forceInitDelayMs > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, overrides.forceInitDelayMs));
    if (isCancelled()) {
      throw createAbortError();
    }
  }
  if (overrides?.forceInitError) {
    throw new Error(overrides.forceInitError);
  }

  await pendingAssetsUnload.catch(() => {});
  if (isCancelled()) {
    throw createAbortError();
  }

  const dpr = getEffectiveDpr();
  const app = new Application();
  let appInitialized = false;
  let destroyed = false;
  let paused = false;
  let currentTier: GardenPerfTier = "full";
  let currentLayout = options.layout;
  const claimedUrls = new Set<string>();
  const inFlightUrlLoads = new Map<string, Promise<unknown>>();
  const textures = new Map<string, Texture>();
  const loadingLazyUrls = new Set<string>();
  const animatedPlants: AnimatedPlant[] = [];
  const animatedPlantsById = new Map<string, AnimatedPlant>();
  const gsapCtx = gsap.context(() => {});
  let sporeTexture: Texture | null = null;
  let contextListenersBound = false;

  const destroyAnimatedPlantGeometries = () => {
    for (const plant of animatedPlants) {
      try {
        if (plant.geometry.buffers) {
          plant.geometry.destroy(true);
        }
      } catch {
        // Ignore geometry teardown errors when WebGL context is already lost.
      }
    }
    animatedPlants.length = 0;
    animatedPlantsById.clear();
  };

  const releaseSettledStageUrls = () => {
    const settledUrls: string[] = [];
    for (const url of claimedUrls) {
      if (!inFlightUrlLoads.has(url)) {
        settledUrls.push(url);
      }
    }
    for (const url of settledUrls) {
      claimedUrls.delete(url);
    }
    if (settledUrls.length > 0) {
      queueAssetsUnload(releaseGardenUrls(settledUrls));
    }
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    if (destroyed) return;
    options.onContextLost?.();
  };

  const onContextRestored = () => {
    if (destroyed) return;
    options.onContextRestored?.();
  };

  const cleanupBeforeReady = () => {
    if (destroyed) return;
    destroyed = true;
    gsapCtx.revert();
    if (appInitialized) {
      try {
        if (contextListenersBound) {
          contextListenersBound = false;
          app.canvas.removeEventListener("webglcontextlost", onContextLost);
          app.canvas.removeEventListener("webglcontextrestored", onContextRestored);
        }
        app.stop();
        if (app.canvas.parentElement) {
          app.canvas.remove();
        }
        app.destroy(
          { removeView: true, releaseGlobalResources: true },
          { children: true },
        );
        destroyAnimatedPlantGeometries();
      } catch {
        // Ignore teardown errors on aborted mount.
      }
    }
    if (sporeTexture && !sporeTexture.destroyed) {
      try {
        sporeTexture.destroy(true);
      } catch {
        // Ignore texture teardown errors on aborted mount.
      }
      sporeTexture = null;
    }
    if (typeof window !== "undefined") {
      delete window.__GARDEN_STAGE_RECTS__;
      delete window.__GARDEN_BUTTERFLY_STATE__;
    }
    textures.clear();
    releaseSettledStageUrls();
  };

  try {
    const initPromise = app.init({
      width: Math.max(1, Math.round(currentLayout.sceneSize.width)),
      height: Math.max(1, Math.round(currentLayout.sceneSize.height)),
      backgroundAlpha: 0,
      antialias: true,
      resolution: dpr,
      autoDensity: true,
      roundPixels: false,
      powerPreference: "high-performance",
      preference: ["webgl"],
      autoStart: false,
      eventMode: "none",
      eventFeatures: {
        move: false,
        globalMove: false,
        click: false,
        wheel: false,
      },
    });

    // If mount times out or aborts before init settles, destroy only after init resolves.
    // Omit releaseGlobalResources here because this orphaned instance never rendered and
    // a subsequent stage mount may already own the shared global pools.
    void initPromise
      .then(() => {
        if (destroyed) {
          try {
            app.stop();
            if (app.canvas.parentElement) {
              app.canvas.remove();
            }
            app.destroy({ removeView: true }, { children: true });
          } catch {
            // Ignore late cleanup errors.
          }
        }
      })
      .catch(() => {});

    // Never destroy an Application while `app.init()` is still pending.
    await withTimeout(initPromise, remainingTimeoutMs(), "PixiJS application init timed out");
    appInitialized = true;

    if (isCancelled()) {
      throw createAbortError();
    }

    if (app.renderer.name === "canvas") {
      throw new Error("Unexpected 2D canvas fallback renderer");
    }

    const backend: GardenStageBackend = app.renderer.name === "webgpu" ? "webgpu" : "webgl2";
    const safeMaxAnisotropy = resolveSafeMaxAnisotropy(app);
    app.stage.eventMode = "none";
    app.stage.interactiveChildren = false;

    const visibleUrls: string[] = [GARDEN_SHELF_IMG];
    const seenUrls = new Set<string>(visibleUrls);
    for (const computed of currentLayout.items) {
      if (!seenUrls.has(computed.item.img)) {
        seenUrls.add(computed.item.img);
        visibleUrls.push(computed.item.img);
      }
    }
    for (const butterflyUrl of BUTTERFLY_URLS) {
      if (!seenUrls.has(butterflyUrl)) {
        seenUrls.add(butterflyUrl);
        visibleUrls.push(butterflyUrl);
      }
    }

    // Sliced texture loading (3-4 per frame) to protect INP.
    for (let i = 0; i < visibleUrls.length; i += TEXTURE_BATCH_SIZE) {
      if (isCancelled()) {
        throw createAbortError();
      }
      const batch = visibleUrls.slice(i, i + TEXTURE_BATCH_SIZE);
      const batchDescriptors = batch.map((url) =>
        buildTextureAssetDescriptor(url, safeMaxAnisotropy),
      );
      claimGardenUrls(batch, claimedUrls);
      const batchLoadPromise = Assets.load<Texture>(batchDescriptors);
      for (const url of batch) {
        inFlightUrlLoads.set(url, batchLoadPromise);
      }
      void batchLoadPromise
        .catch(() => {})
        .finally(() => {
          for (const url of batch) {
            if (inFlightUrlLoads.get(url) === batchLoadPromise) {
              inFlightUrlLoads.delete(url);
            }
          }
          if (destroyed) {
            const toRelease = batch.filter((url) => claimedUrls.delete(url));
            if (toRelease.length > 0) {
              queueAssetsUnload(releaseGardenUrls(toRelease));
            }
          }
        });
      const batchResult = await withTimeout(
        batchLoadPromise,
        remainingTimeoutMs(),
        "Garden texture batch load timed out",
      );
      for (const url of batch) {
        if (inFlightUrlLoads.get(url) === batchLoadPromise) {
          inFlightUrlLoads.delete(url);
        }
      }
      if (isCancelled()) {
        throw createAbortError();
      }
      for (const url of batch) {
        const tex = batchResult[url];
        if (!tex) {
          throw new Error(`Missing loaded garden texture: ${url}`);
        }
        configureGardenTextureSampling(tex, safeMaxAnisotropy);
        textures.set(url, tex);
      }
      if (i + TEXTURE_BATCH_SIZE < visibleUrls.length) {
        await nextAnimationFrame(isCancelled);
      }
    }

    const shelfTex = textures.get(GARDEN_SHELF_IMG);
    if (!shelfTex) {
      throw new Error("Missing shelf texture");
    }
    const wingLeftTex = textures.get(BUTTERFLY_WING_LEFT_URL);
    const wingRightTex = textures.get(BUTTERFLY_WING_RIGHT_URL);
    const bodyTex = textures.get(BUTTERFLY_BODY_URL);
    if (!wingLeftTex || !wingRightTex || !bodyTex) {
      throw new Error("Missing butterfly textures");
    }

    const shelvesLayer = new Container();
    shelvesLayer.label = "garden-shelves";
    shelvesLayer.eventMode = "none";
    shelvesLayer.interactiveChildren = false;

    const itemsLayer = new Container();
    itemsLayer.label = "garden-items";
    itemsLayer.eventMode = "none";
    itemsLayer.interactiveChildren = false;

    const shelf1Sprite = new Sprite(shelfTex);
    shelf1Sprite.label = "shelf-top";
    const shelf2Sprite = new Sprite(shelfTex);
    shelf2Sprite.label = "shelf-bottom";
    shelvesLayer.addChild(shelf1Sprite, shelf2Sprite);

    const staticSpritesById = new Map<string, Sprite>();
    const plantIndexById = new Map<string, number>();
    let plantCount = 0;
    for (const item of GARDEN_ITEMS) {
      if (isAnimatedPlantItem(item)) {
        plantIndexById.set(item.id, plantCount);
        plantCount += 1;
      }
    }

    const ensureSceneItemDisplay = (item: GardenItem, tex: Texture): AnimatedPlant | Sprite => {
      if (isAnimatedPlantItem(item)) {
        const existingPlant = animatedPlantsById.get(item.id);
        if (existingPlant) return existingPlant;

        const plantIndex = plantIndexById.get(item.id) ?? animatedPlants.length;
        const plane = new MeshPlane({
          texture: tex,
          verticesX: PLANT_MESH_VERTICES_X,
          verticesY: PLANT_MESH_VERTICES_Y,
        });
        plane.label = item.id;
        plane.autoResize = false;
        plane.visible = false;
        itemsLayer.addChild(plane);

        const posBuffer = plane.geometry.getAttribute("aPosition").buffer;
        const restPositions = new Float32Array(posBuffer.data as Float32Array);
        const potTopV = GARDEN_PLANT_POT_TOP_V[item.id] ?? item.potFrac ?? DEFAULT_PLANT_POT_TOP_V;
        const weights = buildLeafSwayWeights(
          PLANT_MESH_VERTICES_X,
          PLANT_MESH_VERTICES_Y,
          item.ref.ft,
          potTopV,
        );

        const plant: AnimatedPlant = {
          id: item.id,
          plane,
          geometry: plane.geometry,
          posBuffer,
          restPositions,
          weights,
          invScaleX: 1,
          invScaleY: 1,
          ampPx: 2.6,
          ampFactor: 0.017 + (plantIndex % 4) * 0.0022,
          breathAmpPx: 0.38 + (plantIndex % 3) * 0.05,
          freq1: 1.05 + ((plantIndex * 0.37) % 0.65),
          freq2: 2.15 + ((plantIndex * 0.53) % 0.95),
          breathFreq: 0.78 + ((plantIndex * 0.29) % 0.42),
          phase1: plantIndex * 1.61803398875,
          phase2: plantIndex * 2.71828182846 + 0.6,
          hoverPos: 0,
          hoverVel: 0,
          hoverDir: plantIndex % 2 === 0 ? 1 : -1,
          currentSwayDxScreen: 0,
          currentSwayDyScreen: 0,
        };
        animatedPlants.push(plant);
        animatedPlantsById.set(item.id, plant);
        return plant;
      }

      const existingSprite = staticSpritesById.get(item.id);
      if (existingSprite) return existingSprite;

      const sprite = new Sprite(tex);
      sprite.label = item.id;
      sprite.visible = false;
      itemsLayer.addChild(sprite);
      staticSpritesById.set(item.id, sprite);
      return sprite;
    };

    for (const item of GARDEN_ITEMS) {
      const tex = textures.get(item.img);
      if (!tex) continue;
      ensureSceneItemDisplay(item, tex);
    }

    const auraLayer = new Container();
    auraLayer.label = "garden-auras";
    auraLayer.eventMode = "none";
    auraLayer.interactiveChildren = false;

    const butterflyLayer = new Container();
    butterflyLayer.label = "garden-butterfly";
    butterflyLayer.eventMode = "none";
    butterflyLayer.interactiveChildren = false;

    const effectsLayer = new Container();
    effectsLayer.label = "garden-effects";
    effectsLayer.eventMode = "none";
    effectsLayer.interactiveChildren = false;

    sporeTexture = createSporeTexture();
    const resolveCssColor = createCssColorResolver();
    const sporePool: SporeSlot[] = [];
    const auraPool: AuraParticleSlot[] = [];
    const auraAccumulators = new Map<string, number>();
    let sporeSeq = 0;

    const clearActiveSpores = (): void => {
      for (const slot of sporePool) {
        if (slot.active || slot.tween) {
          releaseSporeSlot(gsapCtx, slot);
        }
      }
    };

    const clearActiveAuras = (): void => {
      auraAccumulators.clear();
      for (const slot of auraPool) {
        slot.active = false;
        slot.ageSec = 0;
        slot.sprite.visible = false;
        slot.sprite.alpha = 0;
      }
    };

    if (sporeTexture) {
      for (let i = 0; i < MAX_AURA_PARTICLES_FULL; i += 1) {
        const sprite = new Sprite({
          texture: sporeTexture,
          anchor: 0.5,
          visible: false,
          alpha: 0,
        });
        sprite.label = `plant-aura-${i}`;
        auraLayer.addChild(sprite);
        auraPool.push({
          sprite,
          active: false,
          ageSec: 0,
          lifeSec: 1.5,
          startX: 0,
          startY: 0,
          vx: 0,
          vy: 0,
          swayAmp: 4,
          swayFreq: 2,
          swayPhase: 0,
          baseScale: 0.15,
          peakAlpha: 0.6,
        });
      }

      for (let i = 0; i < MAX_DISSOLVE_PARTICLES_FULL; i += 1) {
        const sprite = new Sprite({
          texture: sporeTexture,
          anchor: 0.5,
          visible: false,
          alpha: 0,
        });
        sprite.label = `dissolve-spore-${i}`;
        effectsLayer.addChild(sprite);
        sporePool.push({
          sprite,
          active: false,
          seq: 0,
          state: { p: 0 },
          tween: null,
        });
      }
    }

    const butterflyRig = new Container();
    butterflyRig.label = "butterfly-rig";
    butterflyRig.eventMode = "none";
    butterflyRig.interactiveChildren = false;

    const wingLeftSprite = new Sprite(wingLeftTex);
    wingLeftSprite.label = "butterfly-wing-left";
    wingLeftSprite.anchor.set(1, 0.5);
    wingLeftSprite.position.set(0, 0);

    const wingRightSprite = new Sprite(wingRightTex);
    wingRightSprite.label = "butterfly-wing-right";
    wingRightSprite.anchor.set(0, 0.5);
    wingRightSprite.position.set(0, 0);

    const bodySprite = new Sprite(bodyTex);
    bodySprite.label = "butterfly-body";
    bodySprite.anchor.set(0.5, 0.5);
    bodySprite.position.set(0, 0);

    butterflyRig.addChild(wingLeftSprite, wingRightSprite, bodySprite);
    butterflyLayer.addChild(butterflyRig);

    const butterflySourceWingspan =
      wingLeftTex.width > 0 && wingRightTex.width > 0
        ? wingLeftTex.width + wingRightTex.width
        : BUTTERFLY_SOURCE_WINGSPAN_PX;

    const emitModalDissolve = (rect: GardenModalDissolveRect): void => {
      if (
        destroyed ||
        paused ||
        currentTier === "static" ||
        !sporeTexture ||
        sporePool.length === 0
      ) {
        return;
      }
      if (
        !Number.isFinite(rect.left) ||
        !Number.isFinite(rect.top) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height) ||
        rect.width <= 0 ||
        rect.height <= 0
      ) {
        return;
      }

      const stageW = app.screen.width;
      const stageH = app.screen.height;
      if (stageW <= 8 || stageH <= 8) return;

      const rRight = rect.left + rect.width;
      const rBottom = rect.top + rect.height;
      if (
        rRight < -SPORE_OVERLAP_MARGIN_PX ||
        rect.left > stageW + SPORE_OVERLAP_MARGIN_PX ||
        rBottom < -SPORE_OVERLAP_MARGIN_PX ||
        rect.top > stageH + SPORE_OVERLAP_MARGIN_PX
      ) {
        return;
      }

      const count =
        currentTier === "reduced" ? MAX_DISSOLVE_PARTICLES_REDUCED : MAX_DISSOLVE_PARTICLES_FULL;
      const [deepTint, leafTint, accentTint] = readSporeTints(resolveCssColor);

      const clampX = (x: number): number => Math.min(stageW - 6, Math.max(6, x));
      const clampY = (y: number): number => Math.min(stageH - 6, Math.max(6, y));

      const halfW = Math.max(1, rect.width / 2);
      const centerX = rect.left + halfW;
      const dirSign = rect.flip ? 1 : -1;

      const chosen: SporeSlot[] = [];
      for (const slot of sporePool) {
        if (!slot.active) {
          chosen.push(slot);
          if (chosen.length >= count) break;
        }
      }
      if (chosen.length < count) {
        const activeSorted = sporePool
          .filter((slot) => slot.active)
          .sort((a, b) => a.seq - b.seq);
        for (const slot of activeSorted) {
          if (chosen.length >= count) break;
          releaseSporeSlot(gsapCtx, slot);
          chosen.push(slot);
        }
      }

      for (let i = 0; i < chosen.length; i += 1) {
        const slot = chosen[i];
        if (!slot) continue;

        const raw = sampleRectPerimeterPoint(rect, i, chosen.length);
        if (
          raw.x < -SPORE_OVERLAP_MARGIN_PX ||
          raw.x > stageW + SPORE_OVERLAP_MARGIN_PX ||
          raw.y < -SPORE_OVERLAP_MARGIN_PX ||
          raw.y > stageH + SPORE_OVERLAP_MARGIN_PX
        ) {
          continue;
        }

        const startX = clampX(raw.x);
        const startY = clampY(raw.y);
        const outwardNormX = (raw.x - centerX) / halfW;
        const driftX =
          outwardNormX * (14 + Math.random() * 24) + dirSign * (6 + Math.random() * 14);
        const driftY = -(26 + Math.random() * 40);

        const moteSizePx = 4.5 + Math.random() * 5.5;
        const baseScale = moteSizePx / 0.72 / SPORE_TEXTURE_SIZE;
        const peakAlpha = 0.78 + Math.random() * 0.2;
        const durationSec = 0.76 + Math.random() * 0.42;
        const delaySec = Math.random() * 0.14;
        const swayAmp = 5 + Math.random() * 7;
        const swayFreq = 0.85 + Math.random() * 0.7;
        const swayPhase = Math.random() * Math.PI * 2;

        const tintPick = i % 5;
        slot.sprite.tint =
          tintPick === 0 || tintPick === 2
            ? deepTint
            : tintPick === 1 || tintPick === 4
              ? leafTint
              : accentTint;

        slot.active = true;
        slot.seq = ++sporeSeq;
        slot.state.p = 0;
        slot.sprite.position.set(startX, startY);
        slot.sprite.scale.set(baseScale * 0.55);
        slot.sprite.alpha = 0;
        slot.sprite.visible = true;

        gsapCtx.add(() => {
          let createdTween: gsap.core.Tween | null = null;
          createdTween = gsap.to(slot.state, {
            p: 1,
            duration: durationSec,
            delay: delaySec,
            ease: "none",
            onUpdate: () => {
              if (destroyed || slot.tween !== createdTween) return;
              const p = slot.state.p;
              const moveEase = 1 - Math.pow(1 - p, 1.9);
              const sway =
                Math.sin(p * Math.PI * 2 * swayFreq + swayPhase) *
                swayAmp *
                Math.sin(p * Math.PI);
              const x = startX + driftX * moveEase + sway;
              const y = startY + driftY * moveEase;

              const alphaFactor =
                p < 0.14
                  ? p / 0.14
                  : p < 0.46
                    ? 1 - ((p - 0.14) / 0.32) * 0.12
                    : 0.88 * Math.pow(1 - (p - 0.46) / 0.54, 1.45);
              const scaleCurve =
                p < 0.25 ? 0.55 + (p / 0.25) * 0.55 : 1.1 - ((p - 0.25) / 0.75) * 0.55;

              slot.sprite.position.set(x, y);
              slot.sprite.scale.set(baseScale * scaleCurve);
              slot.sprite.alpha = peakAlpha * alphaFactor;
            },
            onComplete: () => {
              if (destroyed || slot.tween !== createdTween) return;
              slot.tween = null;
              slot.active = false;
              slot.sprite.visible = false;
              slot.sprite.alpha = 0;
              detachTweenFromContext(gsapCtx, createdTween);
            },
          });
          slot.tween = createdTween;
        });
      }
    };

    app.stage.addChild(shelvesLayer, itemsLayer, auraLayer, butterflyLayer, effectsLayer);

    let elapsedSec = 0;
    let activeHoveredPlantId: string | null = null;
    let butterflyInitialized = false;

    const butterflyState: ButterflyFlightState = {
      phase: "idle",
      targetPlantId: null,
      landedPlantId: null,
      x: -100,
      y: -100,
      rotation: 0,
      rigBaseScale: 0.15,
      wingspanPx: 53,
      p0x: -100,
      p0y: -100,
      p1x: 0,
      p1y: 0,
      p2x: 0,
      p2y: 0,
      p3x: 0,
      p3y: 0,
      flightElapsedSec: 0,
      flightDurationSec: 2,
      landElapsedSec: 0,
      landDurationSec: 4.2,
      landJitterX: 0,
      landJitterY: 0,
      swayV: 0.25,
      perchRotation: -0.18,
      wingPhase: 0,
      wingFreqHz: 7.2,
      wingLeftScaleX: 0.72,
      wingRightScaleX: 0.72,
      recentVisits: [],
    };

    const debugActiveAuraPlants: string[] = [];
    const debugState: GardenButterflyDebugState = {
      active: false,
      phase: "idle",
      targetPlantId: null,
      landedPlantId: null,
      x: 0,
      y: 0,
      activeAuraPlants: [],
    };

    const syncButterflyDebugState = (drawX = butterflyState.x, drawY = butterflyState.y): void => {
      if (destroyed) return;
      const isStatic = currentTier === "static";
      const isLive = !paused && !isStatic && butterflyInitialized;
      debugState.active = isLive;
      debugState.phase = isStatic ? "idle" : butterflyState.phase;
      debugState.targetPlantId = isStatic ? null : butterflyState.targetPlantId;
      debugState.landedPlantId = isStatic ? null : butterflyState.landedPlantId;
      debugState.x = Math.round(drawX * 100) / 100;
      debugState.y = Math.round(drawY * 100) / 100;

      debugActiveAuraPlants.length = 0;
      if (isLive) {
        const landed = butterflyState.landedPlantId;
        if (landed && GARDEN_PLANT_AURA_PALETTES[landed] && currentLayout.itemsById[landed]) {
          debugActiveAuraPlants.push(landed);
        }
        const hovered = activeHoveredPlantId;
        if (
          hovered &&
          hovered !== landed &&
          GARDEN_PLANT_AURA_PALETTES[hovered] &&
          currentLayout.itemsById[hovered]
        ) {
          debugActiveAuraPlants.push(hovered);
        }
      }

      if (
        debugState.activeAuraPlants.length !== debugActiveAuraPlants.length ||
        debugState.activeAuraPlants.some((id, idx) => id !== debugActiveAuraPlants[idx])
      ) {
        debugState.activeAuraPlants = [...debugActiveAuraPlants];
      }

      if (typeof window !== "undefined") {
        window.__GARDEN_BUTTERFLY_STATE__ = debugState;
      }
    };

    const applyButterflyVisuals = (bobY: number, swayDx: number, swayDy: number): void => {
      const drawX = butterflyState.x + swayDx;
      const drawY = butterflyState.y + swayDy;

      butterflyRig.position.set(drawX, drawY + bobY);
      butterflyRig.rotation = butterflyState.rotation;
      butterflyRig.scale.set(butterflyState.rigBaseScale);
      wingLeftSprite.scale.x = butterflyState.wingLeftScaleX;
      wingRightSprite.scale.x = butterflyState.wingRightScaleX;

      const avgOpen = (butterflyState.wingLeftScaleX + butterflyState.wingRightScaleX) * 0.5;
      const iridRatio = clampNumber(
        (avgOpen - BUTTERFLY_MIN_FLIGHT_WING_SCALE) /
          (BUTTERFLY_MAX_FLIGHT_WING_SCALE - BUTTERFLY_MIN_FLIGHT_WING_SCALE),
        0,
        1,
      );
      const wingTint = mixRgbTint(0xdce2ff, 0xffffff, iridRatio);
      wingLeftSprite.tint = wingTint;
      wingRightSprite.tint = wingTint;

      syncButterflyDebugState(drawX, drawY + bobY);
    };

    const findFirstVisiblePlantEntry = (): GardenComputedLayout["items"][number] | null => {
      for (const entry of currentLayout.items) {
        if (!isAnimatedPlantItem(entry.item)) continue;
        const plant = animatedPlantsById.get(entry.item.id);
        if (plant && plant.plane.visible) {
          return entry;
        }
      }
      return null;
    };

    const initButterflyEntrance = (): void => {
      const lavandaEntry = currentLayout.itemsById["lavanda"];
      const lavandaVisible =
        lavandaEntry && animatedPlantsById.get("lavanda")?.plane.visible ? lavandaEntry : null;
      const targetEntry = lavandaVisible ?? findFirstVisiblePlantEntry();

      const wingspanPx = computeButterflyWingspanPx(currentLayout);
      butterflyState.wingspanPx = wingspanPx;
      butterflyState.rigBaseScale = wingspanPx / butterflySourceWingspan;

      if (!targetEntry) {
        butterflyState.phase = "idle";
        butterflyState.targetPlantId = null;
        butterflyState.landedPlantId = null;
        butterflyInitialized = true;
        applyButterflyVisuals(0, 0, 0);
        return;
      }

      const sf = currentLayout.scaleFactor;
      const sceneW = Math.max(1, currentLayout.sceneSize.width);
      const sceneH = Math.max(1, currentLayout.sceneSize.height);
      const perch = resolvePlantLandingPoint(targetEntry, 0, 0);

      const p0x = -wingspanPx * 0.65;
      const p0y = Math.max(6, sceneH * 0.05) - wingspanPx * 0.25;
      const p1x = Math.max(p0x + 48 * sf, perch.x * 0.45);
      const p1y = clampNumber(perch.y + 44 * sf, 14, sceneH - 20);
      const p2x = clampNumber(perch.x + 36 * sf, 16, sceneW - 16);
      const p2y = Math.max(12, perch.y - 48 * sf);

      const initSample = evaluateCubicBezierPointAndDerivative(
        p0x,
        p0y,
        p1x,
        p1y,
        p2x,
        p2y,
        perch.x,
        perch.y,
        0.02,
      );
      const dist = Math.max(32, Math.hypot(perch.x - p0x, perch.y - p0y));

      butterflyState.phase = "entering";
      butterflyState.targetPlantId = targetEntry.item.id;
      butterflyState.landedPlantId = null;
      butterflyState.p0x = p0x;
      butterflyState.p0y = p0y;
      butterflyState.p1x = p1x;
      butterflyState.p1y = p1y;
      butterflyState.p2x = p2x;
      butterflyState.p2y = p2y;
      butterflyState.p3x = perch.x;
      butterflyState.p3y = perch.y;
      butterflyState.x = p0x;
      butterflyState.y = p0y;
      butterflyState.swayV = perch.swayV;
      butterflyState.landJitterX = 0;
      butterflyState.landJitterY = 0;
      butterflyState.rotation = normalizeAngleRad(
        Math.atan2(initSample.dy, initSample.dx) + Math.PI / 2,
      );
      butterflyState.perchRotation = -0.18;
      butterflyState.flightElapsedSec = 0;
      butterflyState.flightDurationSec = clampNumber(dist / (155 * Math.max(0.65, sf)), 1.65, 2.35);
      butterflyState.wingFreqHz = 7.2;
      butterflyState.wingLeftScaleX = 0.74;
      butterflyState.wingRightScaleX = 0.74;
      butterflyState.recentVisits = [targetEntry.item.id];

      butterflyInitialized = true;
      applyButterflyVisuals(0, 0, 0);
    };

    const pickNextPlantId = (excludeId: string | null): string | null => {
      const candidates: string[] = [];
      for (const entry of currentLayout.items) {
        if (!isAnimatedPlantItem(entry.item)) continue;
        if (entry.item.id === excludeId) continue;
        const plant = animatedPlantsById.get(entry.item.id);
        if (plant && plant.plane.visible) {
          candidates.push(entry.item.id);
        }
      }
      if (candidates.length === 0) return null;

      const fresh: string[] = [];
      for (const id of candidates) {
        if (!butterflyState.recentVisits.includes(id)) {
          fresh.push(id);
        }
      }
      const pool = fresh.length > 0 ? fresh : candidates;
      const chosen = pool[Math.floor(Math.random() * pool.length)] ?? pool[0]!;
      butterflyState.recentVisits.push(chosen);
      if (butterflyState.recentVisits.length > 5) {
        butterflyState.recentVisits.shift();
      }
      return chosen;
    };

    const startFlightToPlant = (
      nextId: string,
      startX = butterflyState.x,
      startY = butterflyState.y,
    ): void => {
      const nextEntry = currentLayout.itemsById[nextId];
      if (!nextEntry) return;

      const departedId = butterflyState.landedPlantId;
      if (departedId) {
        const departedPlant = animatedPlantsById.get(departedId);
        if (departedPlant && departedPlant.plane.visible) {
          departedPlant.hoverVel += departedPlant.hoverDir * BUTTERFLY_TAKEOFF_IMPULSE_VEL_PX;
        }
      }

      const jitterX = (Math.random() - 0.5) * 0.08;
      const jitterY = (Math.random() - 0.5) * 0.04;
      const target = resolvePlantLandingPoint(nextEntry, jitterX, jitterY);

      const p0x = startX;
      const p0y = startY;
      const p3x = target.x;
      const p3y = target.y;
      const dx = p3x - p0x;
      const dy = p3y - p0y;
      const dist = Math.max(24, Math.hypot(dx, dy));

      const sf = currentLayout.scaleFactor;
      const sceneW = Math.max(1, currentLayout.sceneSize.width);
      const sceneH = Math.max(1, currentLayout.sceneSize.height);
      const arcLift = clampNumber(dist * 0.26, 36, 112) * sf;
      const nx = -dy / dist;
      const ny = dx / dist;
      const curveSide = Math.random() < 0.5 ? 1 : -1;
      const lateralSweep = clampNumber(dist * 0.14, 14, 48) * sf * curveSide;

      const p1x = clampNumber(p0x + dx * 0.3 + nx * lateralSweep * 0.6, 16, sceneW - 16);
      const p1y = clampNumber(p0y + dy * 0.25 - arcLift + ny * lateralSweep * 0.35, 14, sceneH - 18);
      const p2x = clampNumber(p0x + dx * 0.72 - nx * lateralSweep * 0.45, 16, sceneW - 16);
      const p2y = clampNumber(p0y + dy * 0.72 - arcLift * 0.85 - ny * lateralSweep * 0.25, 14, sceneH - 18);

      const widthScale = Math.max(0.65, Math.sqrt(sceneW / 1104));

      butterflyState.phase = "flying";
      butterflyState.landedPlantId = null;
      butterflyState.targetPlantId = nextId;
      butterflyState.x = p0x;
      butterflyState.y = p0y;
      butterflyState.p0x = p0x;
      butterflyState.p0y = p0y;
      butterflyState.p1x = p1x;
      butterflyState.p1y = p1y;
      butterflyState.p2x = p2x;
      butterflyState.p2y = p2y;
      butterflyState.p3x = p3x;
      butterflyState.p3y = p3y;
      butterflyState.landJitterX = jitterX;
      butterflyState.landJitterY = jitterY;
      butterflyState.swayV = target.swayV;
      butterflyState.flightElapsedSec = 0;
      butterflyState.flightDurationSec = clampNumber(dist / (205 * widthScale), 1.45, 3.1);
      butterflyState.perchRotation = (dx >= 0 ? -1 : 1) * (0.14 + Math.random() * 0.14);
      butterflyState.wingFreqHz = 6.8 + Math.random() * 1.05;

      syncButterflyDebugState();
    };

    const landOnTargetPlant = (): void => {
      const arrivedId = butterflyState.targetPlantId;
      butterflyState.phase = "landed";
      butterflyState.targetPlantId = null;
      butterflyState.landedPlantId = arrivedId;
      butterflyState.landElapsedSec = 0;
      butterflyState.landDurationSec = 3.5 + Math.random() * 2.0;
      butterflyState.x = butterflyState.p3x;
      butterflyState.y = butterflyState.p3y;

      if (arrivedId) {
        const hostPlant = animatedPlantsById.get(arrivedId);
        if (hostPlant && hostPlant.plane.visible) {
          hostPlant.hoverDir = -hostPlant.hoverDir;
          hostPlant.hoverVel += hostPlant.hoverDir * BUTTERFLY_LANDING_IMPULSE_VEL_PX;
        }
        if (activeHoveredPlantId !== arrivedId) {
          auraAccumulators.set(arrivedId, 1.8);
        }
      }

      applyButterflyVisuals(0, 0, 0);
    };

    const realignButterflyOnLayout = (prevSceneW: number, prevSceneH: number): void => {
      if (!butterflyInitialized || (butterflyState.phase === "idle" && currentTier !== "static")) {
        initButterflyEntrance();
        return;
      }

      const wingspanPx = computeButterflyWingspanPx(currentLayout);
      butterflyState.wingspanPx = wingspanPx;
      butterflyState.rigBaseScale = wingspanPx / butterflySourceWingspan;

      if (butterflyState.phase === "landed" && butterflyState.landedPlantId) {
        const entry = currentLayout.itemsById[butterflyState.landedPlantId];
        const plant = animatedPlantsById.get(butterflyState.landedPlantId);
        if (entry && plant && plant.plane.visible) {
          const perch = resolvePlantLandingPoint(
            entry,
            butterflyState.landJitterX,
            butterflyState.landJitterY,
          );
          butterflyState.x = perch.x;
          butterflyState.y = perch.y;
          butterflyState.p3x = perch.x;
          butterflyState.p3y = perch.y;
          butterflyState.swayV = perch.swayV;
          applyButterflyVisuals(0, 0, 0);
          return;
        }
        const fallbackId = pickNextPlantId(null);
        if (fallbackId) {
          startFlightToPlant(fallbackId);
        }
        applyButterflyVisuals(0, 0, 0);
        return;
      }

      if (
        (butterflyState.phase === "entering" || butterflyState.phase === "flying") &&
        butterflyState.targetPlantId
      ) {
        const entry = currentLayout.itemsById[butterflyState.targetPlantId];
        const plant = animatedPlantsById.get(butterflyState.targetPlantId);
        if (entry && plant && plant.plane.visible) {
          const nextSceneW = Math.max(1, currentLayout.sceneSize.width);
          const nextSceneH = Math.max(1, currentLayout.sceneSize.height);
          const ratioX = nextSceneW / Math.max(1, prevSceneW);
          const ratioY = nextSceneH / Math.max(1, prevSceneH);
          const perch = resolvePlantLandingPoint(
            entry,
            butterflyState.landJitterX,
            butterflyState.landJitterY,
          );

          if (butterflyState.phase === "entering") {
            butterflyState.p0x = -wingspanPx * 0.65;
            butterflyState.p0y = Math.max(6, nextSceneH * 0.05) - wingspanPx * 0.25;
          } else {
            butterflyState.p0x *= ratioX;
            butterflyState.p0y *= ratioY;
          }
          butterflyState.x *= ratioX;
          butterflyState.y *= ratioY;
          butterflyState.p1x *= ratioX;
          butterflyState.p1y *= ratioY;
          butterflyState.p2x = butterflyState.p2x * ratioX + (perch.x - butterflyState.p3x * ratioX) * 0.5;
          butterflyState.p2y = butterflyState.p2y * ratioY + (perch.y - butterflyState.p3y * ratioY) * 0.5;
          butterflyState.p3x = perch.x;
          butterflyState.p3y = perch.y;
          butterflyState.swayV = perch.swayV;
        } else {
          const fallbackId = pickNextPlantId(null);
          if (fallbackId) {
            startFlightToPlant(fallbackId);
          }
        }
      }

      applyButterflyVisuals(0, 0, 0);
    };

    const positionAnimatedPlant = (
      plant: AnimatedPlant,
      entry: GardenComputedLayout["items"][number],
    ): GardenStageSpriteRect => {
      const tex = plant.plane.texture;
      const { width, height } = resolveNaturalSpriteSize(
        entry.imgW,
        entry.imgH,
        tex.width,
        tex.height,
      );
      const scaleX = tex.width > 0 ? width / tex.width : 1;
      const scaleY = tex.height > 0 ? height / tex.height : 1;
      plant.plane.position.set(entry.btnLeft, entry.btnTop);
      plant.plane.scale.set(scaleX, scaleY);
      plant.plane.visible = true;
      plant.invScaleX = scaleX > 0 ? 1 / scaleX : 1;
      plant.invScaleY = scaleY > 0 ? 1 / scaleY : 1;
      plant.ampPx = Math.max(1.8, Math.min(4.8, height * plant.ampFactor));
      return {
        x: entry.btnLeft,
        y: entry.btnTop,
        width,
        height,
      };
    };

    const positionStaticSprite = (
      sprite: Sprite,
      entry: GardenComputedLayout["items"][number],
    ): GardenStageSpriteRect => {
      const { width, height } = resolveNaturalSpriteSize(
        entry.imgW,
        entry.imgH,
        sprite.texture.width,
        sprite.texture.height,
      );
      sprite.position.set(entry.btnLeft, entry.btnTop);
      sprite.setSize(width, height);
      sprite.visible = true;
      return {
        x: entry.btnLeft,
        y: entry.btnTop,
        width,
        height,
      };
    };

    const applyLayout = (layout: GardenComputedLayout): void => {
      if (destroyed) return;
      const prevSceneW = currentLayout.sceneSize.width;
      const prevSceneH = currentLayout.sceneSize.height;
      currentLayout = layout;

      const nextDpr = getEffectiveDpr();
      const targetW = Math.max(1, Math.round(layout.sceneSize.width));
      const targetH = Math.max(1, Math.round(layout.sceneSize.height));
      if (
        app.screen.width !== targetW ||
        app.screen.height !== targetH ||
        app.renderer.resolution !== nextDpr
      ) {
        app.renderer.resize(targetW, targetH, nextDpr);
        clearActiveSpores();
      }

      shelf1Sprite.position.set(layout.shelf1.left, layout.shelf1.top);
      shelf1Sprite.setSize(layout.shelf1.width, layout.shelf1.height);

      shelf2Sprite.position.set(layout.shelf2.left, layout.shelf2.top);
      shelf2Sprite.setSize(layout.shelf2.width, layout.shelf2.height);

      for (const sprite of staticSpritesById.values()) {
        sprite.visible = false;
      }
      for (const plant of animatedPlants) {
        plant.plane.visible = false;
      }

      const stageRects: Record<string, GardenStageSpriteRect> = {};

      for (const entry of layout.items) {
        const plant = animatedPlantsById.get(entry.item.id);
        if (plant) {
          stageRects[entry.item.id] = positionAnimatedPlant(plant, entry);
          continue;
        }

        const sprite = staticSpritesById.get(entry.item.id);
        if (sprite) {
          stageRects[entry.item.id] = positionStaticSprite(sprite, entry);
          continue;
        }

        // Lazy-load items hidden on mobile if viewport widens to desktop.
        const url = entry.item.img;
        if (!loadingLazyUrls.has(url)) {
          loadingLazyUrls.add(url);
          claimGardenUrls([url], claimedUrls);
          const lazyPromise = Assets.load<Texture>(
            buildTextureAssetDescriptor(url, safeMaxAnisotropy),
          );
          inFlightUrlLoads.set(url, lazyPromise);
          void lazyPromise
            .then((tex) => {
              loadingLazyUrls.delete(url);
              if (inFlightUrlLoads.get(url) === lazyPromise) {
                inFlightUrlLoads.delete(url);
              }
              if (destroyed || isCancelled() || !tex) {
                if (claimedUrls.delete(url)) {
                  queueAssetsUnload(releaseGardenUrls([url]));
                }
                return;
              }
              configureGardenTextureSampling(tex, safeMaxAnisotropy);
              if (!textures.has(url)) {
                textures.set(url, tex);
              }
              const latestEntry = currentLayout.itemsById[entry.item.id];
              if (!latestEntry) return;

              const display = ensureSceneItemDisplay(latestEntry.item, tex);
              const rect =
                "plane" in display
                  ? positionAnimatedPlant(display, latestEntry)
                  : positionStaticSprite(display, latestEntry);

              if (typeof window !== "undefined") {
                window.__GARDEN_STAGE_RECTS__ = {
                  ...window.__GARDEN_STAGE_RECTS__,
                  [entry.item.id]: rect,
                };
              }
              app.renderer.render(app.stage);
            })
            .catch(() => {
              loadingLazyUrls.delete(url);
              if (inFlightUrlLoads.get(url) === lazyPromise) {
                inFlightUrlLoads.delete(url);
              }
              if (destroyed && claimedUrls.delete(url)) {
                queueAssetsUnload(releaseGardenUrls([url]));
              }
            });
        }
      }

      if (typeof window !== "undefined") {
        window.__GARDEN_STAGE_RECTS__ = stageRects;
      }

      realignButterflyOnLayout(prevSceneW, prevSceneH);
    };

    applyLayout(currentLayout);

    const canvas = app.canvas;
    canvas.style.position = "absolute";
    canvas.style.top = "0";
    canvas.style.left = "0";
    canvas.style.display = "block";
    canvas.style.pointerEvents = "none";
    canvas.setAttribute("aria-hidden", "true");
    canvas.setAttribute("data-garden-canvas", "true");

    host.appendChild(canvas);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    contextListenersBound = true;

    // Explicit first-frame render + 1 rAF paint synchronization before revealing canvas.
    app.renderer.render(app.stage);
    await nextAnimationFrame(isCancelled);

    if (isCancelled()) {
      throw createAbortError();
    }

    const restoreAllPlantsToRest = (): void => {
      for (const plant of animatedPlants) {
        plant.hoverPos = 0;
        plant.hoverVel = 0;
        plant.currentSwayDxScreen = 0;
        plant.currentSwayDyScreen = 0;
        const data = plant.posBuffer.data as Float32Array;
        data.set(plant.restPositions);
        plant.posBuffer.update();
      }
    };

    const updatePlantFoliage = (dtSec: number): void => {
      if (currentTier === "static" || paused) return;
      const tierAmpScale = currentTier === "reduced" ? REDUCED_TIER_SWAY_SCALE : 1;

      for (const plant of animatedPlants) {
        if (!plant.plane.visible) continue;

        if (plant.hoverPos !== 0 || plant.hoverVel !== 0) {
          const accel = -HOVER_SPRING_K * plant.hoverPos - HOVER_SPRING_DAMP * plant.hoverVel;
          plant.hoverVel += accel * dtSec;
          plant.hoverPos += plant.hoverVel * dtSec;
          if (Math.abs(plant.hoverPos) < 0.002 && Math.abs(plant.hoverVel) < 0.01) {
            plant.hoverPos = 0;
            plant.hoverVel = 0;
          }
        }

        const wave =
          0.65 * Math.sin(elapsedSec * plant.freq1 + plant.phase1) +
          0.35 * Math.sin(elapsedSec * plant.freq2 + plant.phase2);
        const dxScreen = wave * plant.ampPx * tierAmpScale + plant.hoverPos * tierAmpScale;
        const dyScreen =
          Math.sin(elapsedSec * plant.breathFreq + plant.phase2) *
            plant.breathAmpPx *
            tierAmpScale -
          Math.abs(plant.hoverPos) * 0.14 * tierAmpScale;

        plant.currentSwayDxScreen = dxScreen;
        plant.currentSwayDyScreen = dyScreen;

        const dxLocal = dxScreen * plant.invScaleX;
        const dyLocal = dyScreen * plant.invScaleY;

        const data = plant.posBuffer.data as Float32Array;
        const rest = plant.restPositions;
        const weights = plant.weights;
        const count = weights.length;

        for (let i = 0; i < count; i += 1) {
          const w = weights[i]!;
          const idx = i * 2;
          if (w === 0) {
            data[idx] = rest[idx]!;
            data[idx + 1] = rest[idx + 1]!;
          } else {
            data[idx] = rest[idx]! + dxLocal * w;
            data[idx + 1] = rest[idx + 1]! + dyLocal * w;
          }
        }
        plant.posBuffer.update();
      }
    };

    const emitForPlantAura = (plantId: string | null, dtSec: number, emitRate: number, maxPool: number): void => {
      if (!plantId) return;
      const palette = GARDEN_PLANT_AURA_PALETTES[plantId];
      const entry = currentLayout.itemsById[plantId];
      const plant = animatedPlantsById.get(plantId);
      if (!palette || !entry || !plant || !plant.plane.visible) return;

      let acc = (auraAccumulators.get(plantId) ?? 0) + dtSec * emitRate;
      while (acc >= 1) {
        acc -= 1;
        let freeSlot: AuraParticleSlot | null = null;
        for (let i = 0; i < maxPool; i += 1) {
          const candidate = auraPool[i];
          if (candidate && !candidate.active) {
            freeSlot = candidate;
            break;
          }
        }
        if (!freeSlot) {
          acc = Math.min(acc, 1);
          break;
        }
        spawnAuraParticleInSlot(freeSlot, entry, palette, currentLayout.scaleFactor);
      }
      auraAccumulators.set(plantId, acc);
    };

    const updateAuras = (dtSec: number): void => {
      if (currentTier === "static" || paused || auraPool.length === 0) return;
      const maxPool =
        currentTier === "reduced"
          ? Math.min(MAX_AURA_PARTICLES_REDUCED, auraPool.length)
          : auraPool.length;
      const emitRate = currentTier === "reduced" ? AURA_EMIT_RATE_REDUCED : AURA_EMIT_RATE_FULL;

      const landedId = butterflyState.landedPlantId;
      const hoveredId =
        activeHoveredPlantId && activeHoveredPlantId !== landedId ? activeHoveredPlantId : null;

      emitForPlantAura(landedId, dtSec, emitRate, maxPool);
      emitForPlantAura(hoveredId, dtSec, emitRate, maxPool);

      for (const slot of auraPool) {
        if (!slot.active) continue;
        advanceAuraParticleSlot(slot, dtSec);
      }
    };

    const updateButterfly = (dtSec: number): void => {
      if (currentTier === "static" || paused) return;

      if (butterflyState.phase === "entering" || butterflyState.phase === "flying") {
        butterflyState.flightElapsedSec += dtSec;
        const rawT = clampNumber(
          butterflyState.flightElapsedSec / Math.max(0.1, butterflyState.flightDurationSec),
          0,
          1,
        );
        const u = 0.5 - 0.5 * Math.cos(Math.PI * rawT);
        const bez = evaluateCubicBezierPointAndDerivative(
          butterflyState.p0x,
          butterflyState.p0y,
          butterflyState.p1x,
          butterflyState.p1y,
          butterflyState.p2x,
          butterflyState.p2y,
          butterflyState.p3x,
          butterflyState.p3y,
          u,
        );

        const undEnv = Math.sin(u * Math.PI);
        const undWave = Math.sin(butterflyState.flightElapsedSec * 4.4);
        const undAmp = 6.5 * currentLayout.scaleFactor * undEnv;

        butterflyState.x = bez.x;
        butterflyState.y = bez.y + undWave * undAmp;

        const dUndDy = Math.cos(butterflyState.flightElapsedSec * 4.4) * undAmp * 0.65;
        const vx = bez.dx;
        const vy = bez.dy + dUndDy;
        if (Math.hypot(vx, vy) > 1e-3) {
          const flightHeading = Math.atan2(vy, vx) + Math.PI / 2;
          const approachBlend = rawT > 0.84 ? (rawT - 0.84) / 0.16 : 0;
          const approachSmooth = approachBlend * approachBlend * (3 - 2 * approachBlend);
          const rotDeltaToPerch = normalizeAngleRad(butterflyState.perchRotation - flightHeading);
          const desiredRot = normalizeAngleRad(flightHeading + rotDeltaToPerch * approachSmooth);
          const turnAlpha = 1 - Math.exp(-9.0 * dtSec);
          butterflyState.rotation = normalizeAngleRad(
            butterflyState.rotation +
              normalizeAngleRad(desiredRot - butterflyState.rotation) * turnAlpha,
          );
        }

        const dynamicFreq = butterflyState.wingFreqHz + 0.38 * Math.sin(elapsedSec * 1.9);
        butterflyState.wingPhase += dtSec * dynamicFreq * Math.PI * 2;
        const normL = computeFlightWingNorm(butterflyState.wingPhase);
        const normR = computeFlightWingNorm(butterflyState.wingPhase - 0.14);
        const wingSpanDelta = BUTTERFLY_MAX_FLIGHT_WING_SCALE - BUTTERFLY_MIN_FLIGHT_WING_SCALE;
        butterflyState.wingLeftScaleX = BUTTERFLY_MIN_FLIGHT_WING_SCALE + wingSpanDelta * normL;
        butterflyState.wingRightScaleX = BUTTERFLY_MIN_FLIGHT_WING_SCALE + wingSpanDelta * normR;

        const bobDecay = rawT > 0.85 ? 1 - (rawT - 0.85) / 0.15 : 1;
        const bobY = (0.5 - normL) * 3.8 * currentLayout.scaleFactor * bobDecay;

        applyButterflyVisuals(bobY, 0, 0);

        if (rawT >= 1) {
          landOnTargetPlant();
        }
        return;
      }

      if (butterflyState.phase === "landed") {
        butterflyState.landElapsedSec += dtSec;

        const rotAlpha = 1 - Math.exp(-7 * dtSec);
        butterflyState.rotation = normalizeAngleRad(
          butterflyState.rotation +
            normalizeAngleRad(butterflyState.perchRotation - butterflyState.rotation) * rotAlpha,
        );

        const targetRest = computeRestingWingScaleX(butterflyState.landElapsedSec);
        const wingBlend = 1 - Math.exp(-8.5 * dtSec);
        butterflyState.wingLeftScaleX += (targetRest - butterflyState.wingLeftScaleX) * wingBlend;
        butterflyState.wingRightScaleX += (targetRest - butterflyState.wingRightScaleX) * wingBlend;

        let swayDx = 0;
        let swayDy = 0;
        const landedId = butterflyState.landedPlantId;
        if (landedId) {
          const hostPlant = animatedPlantsById.get(landedId);
          const entry = currentLayout.itemsById[landedId];
          if (hostPlant && hostPlant.plane.visible && entry) {
            const potTopV =
              GARDEN_PLANT_POT_TOP_V[landedId] ?? entry.item.potFrac ?? DEFAULT_PLANT_POT_TOP_V;
            const weight = computeLeafSwayWeight(butterflyState.swayV, entry.item.ref.ft, potTopV);
            swayDx = hostPlant.currentSwayDxScreen * weight;
            swayDy = hostPlant.currentSwayDyScreen * weight;
          }
        }

        applyButterflyVisuals(0, swayDx, swayDy);

        if (butterflyState.landElapsedSec >= butterflyState.landDurationSec) {
          const nextId = pickNextPlantId(landedId);
          if (nextId) {
            startFlightToPlant(nextId, butterflyState.x + swayDx, butterflyState.y + swayDy);
          }
        }
      }
    };

    const setHoveredPlant = (id: string | null): void => {
      const prevId = activeHoveredPlantId;
      activeHoveredPlantId = id;
      if (destroyed || paused || currentTier === "static") {
        syncButterflyDebugState();
        return;
      }
      if (id && id !== prevId && GARDEN_PLANT_AURA_PALETTES[id] && id !== butterflyState.landedPlantId) {
        auraAccumulators.set(id, Math.max(auraAccumulators.get(id) ?? 0, 1.8));
      }
      syncButterflyDebugState();
      if (!id || id === prevId) return;
      const plant = animatedPlantsById.get(id);
      if (!plant || !plant.plane.visible) return;
      plant.hoverDir = -plant.hoverDir;
      plant.hoverVel += plant.hoverDir * HOVER_KICK_VEL_PX;
    };

    const setTier = (tier: GardenPerfTier): void => {
      if (destroyed || currentTier === tier) return;
      currentTier = tier;
      if (tier === "reduced") {
        app.ticker.maxFPS = 30;
        butterflyLayer.visible = true;
        auraLayer.visible = true;
        if (butterflyState.phase === "idle") {
          initButterflyEntrance();
        }
        syncButterflyDebugState();
      } else if (tier === "full") {
        app.ticker.maxFPS = 0;
        butterflyLayer.visible = true;
        auraLayer.visible = true;
        if (butterflyState.phase === "idle") {
          initButterflyEntrance();
        }
        syncButterflyDebugState();
      } else if (tier === "static") {
        activeHoveredPlantId = null;
        butterflyLayer.visible = false;
        auraLayer.visible = false;
        clearActiveAuras();
        clearActiveSpores();
        restoreAllPlantsToRest();
        syncButterflyDebugState();
        try {
          app.renderer.render(app.stage);
        } catch {
          // Ignore render error if context is already unavailable.
        }
      }
    };

    const watchdog = overrides?.disablePerfWatchdog
      ? null
      : new GardenPerfWatchdog({
          onDowngrade: (event) => {
            if (destroyed) return;
            setTier(event.tier);
            options.onPerfDowngrade?.(event);
          },
        });

    const stopLongTaskObserver = watchdog ? observeLongTasks(watchdog) : () => {};

    const onTick = (ticker: Ticker) => {
      if (destroyed || paused) return;
      watchdog?.recordFrame(ticker.elapsedMS);
      const rawDtSec = Number.isFinite(ticker.deltaMS) ? ticker.deltaMS / 1000 : 0;
      const dtSec = Math.min(0.05, Math.max(0, rawDtSec));
      elapsedSec += dtSec;
      updatePlantFoliage(dtSec);
      updateButterfly(dtSec);
      updateAuras(dtSec);
    };

    app.ticker.add(onTick);
    app.start();
    syncButterflyDebugState();
    options.onFirstFrame?.();

    const pause = (): void => {
      if (destroyed || paused) return;
      paused = true;
      activeHoveredPlantId = null;
      watchdog?.pause();
      clearActiveSpores();
      restoreAllPlantsToRest();
      if (butterflyState.phase === "landed") {
        applyButterflyVisuals(0, 0, 0);
      } else {
        syncButterflyDebugState();
      }
      try {
        app.renderer.render(app.stage);
      } catch {
        // Ignore render error during pause teardown.
      }
      app.stop();
    };

    const resume = (): void => {
      if (destroyed || !paused) return;
      paused = false;
      watchdog?.resume();
      syncButterflyDebugState();
      app.start();
    };

    const destroy = (): void => {
      if (destroyed) return;
      destroyed = true;
      paused = true;

      if (contextListenersBound) {
        contextListenersBound = false;
        canvas.removeEventListener("webglcontextlost", onContextLost);
        canvas.removeEventListener("webglcontextrestored", onContextRestored);
      }
      stopLongTaskObserver();
      watchdog?.pause();
      app.ticker.remove(onTick);
      app.stop();
      gsapCtx.revert();
      clearActiveAuras();
      for (const slot of sporePool) {
        slot.tween = null;
        slot.active = false;
      }

      try {
        if (canvas.parentElement) {
          canvas.remove();
        }
        app.destroy(
          { removeView: true, releaseGlobalResources: true },
          { children: true },
        );
        destroyAnimatedPlantGeometries();
      } catch {
        // Ignore teardown errors if WebGL context already disappeared.
      }

      if (sporeTexture && !sporeTexture.destroyed) {
        try {
          sporeTexture.destroy(true);
        } catch {
          // Ignore texture teardown errors.
        }
        sporeTexture = null;
      }

      if (typeof window !== "undefined") {
        delete window.__GARDEN_STAGE_RECTS__;
        delete window.__GARDEN_BUTTERFLY_STATE__;
      }
      staticSpritesById.clear();
      textures.clear();
      sporePool.length = 0;
      auraPool.length = 0;
      auraAccumulators.clear();
      releaseSettledStageUrls();
    };

    return {
      backend,
      dpr,
      syncLayout: applyLayout,
      pause,
      resume,
      setTier,
      emitModalDissolve,
      setHoveredPlant,
      destroy,
    };
  } catch (error) {
    cleanupBeforeReady();
    throw error;
  }
}
