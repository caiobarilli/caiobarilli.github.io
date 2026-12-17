import {
  GARDEN_BREAKPOINTS,
  GARDEN_ITEMS,
  GARDEN_SHELF_LAYOUT,
  type GardenBreakpoint,
  type GardenItem,
} from "@/content/garden";

export type SceneSize = {
  width: number;
  height: number;
  aspect: number;
};

export type GardenMarkerData = {
  d: number;
  mkW: number;
  mkH: number;
  left: number;
  top: number;
  imgLeft: number;
  imgTop: number;
};

export type GardenShelfRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type GardenModalDissolveRect = {
  left: number;
  top: number;
  width: number;
  height: number;
  flip?: boolean;
};

export type GardenComputedItem = {
  item: GardenItem;
  btnLeft: number;
  btnTop: number;
  imgW: number;
  imgH: number;
  contentLeft: number;
  contentTop: number;
  contentW: number;
  contentH: number;
  markerData?: GardenMarkerData;
};

export type GardenComputedLayout = {
  sceneSize: SceneSize;
  shelfAspect: number;
  isMobileLayout: boolean;
  scaleFactor: number;
  shelf1: GardenShelfRect;
  shelf2: GardenShelfRect;
  items: GardenComputedItem[];
  itemsById: Record<string, GardenComputedItem>;
};

export const FALLBACK_SHELF_ASPECT = 131 / 2200;
export const GARDEN_MOBILE_BREAKPOINT_PX = 720;
export const DEFAULT_PLANT_POT_TOP_V = 0.6;

/**
 * Calibrated vertical UV coordinate (`v` in `[0, 1]`) where each interactive plant's pot rim
 * begins in its source artwork. Vertices at or below `potTopV` (`v >= potTopV`) remain strictly
 * immobile while foliage above gently sways.
 */
export const GARDEN_PLANT_POT_TOP_V: Readonly<Record<string, number>> = {
  lavanda: 0.59,
  girassol: 0.63,
  rosa: 0.63,
  orquidea: 0.67,
  tomate: 0.625,
  coleus: 0.63,
  bromelia: 0.635,
  morango: 0.55,
  bordo: 0.59,
  monstera: 0.63,
  oregano: 0.54,
  salvia: 0.585,
  espada: 0.63,
  jiboia: 0.32,
};

/**
 * Three-tone botanical aura palettes (`0xRRGGBB`) calibrated per interactive plant.
 */
export const GARDEN_PLANT_AURA_PALETTES: Readonly<Record<string, readonly [number, number, number]>> =
  {
    lavanda: [0x6a4c9c, 0x8e6fd0, 0xb79ced],
    girassol: [0xc97b06, 0xe8ad0e, 0xf7d23b],
    rosa: [0xc73e68, 0xe56a88, 0xf29ca8],
    orquidea: [0xb23882, 0xd463a8, 0xdeb0d8],
    tomate: [0xcf3218, 0xe85a38, 0x5c8c38],
    coleus: [0x2442b8, 0x5345c4, 0x9b46c4],
    bromelia: [0xe33a12, 0xf56e18, 0xf4b626],
    morango: [0xd42c38, 0xed7c92, 0x5f993c],
    bordo: [0x6b1028, 0x991d42, 0xc74066],
    monstera: [0x236e3a, 0x459444, 0x86c449],
    oregano: [0x466b28, 0x6c8f3d, 0x94ad5a],
    salvia: [0x4c785c, 0x6f9b7e, 0x96bfa3],
    espada: [0x1d592c, 0x468542, 0xc7cf3c],
    jiboia: [0x367a26, 0x61a634, 0xa8db4f],
  };

export type GardenPlantLandingAnchor = {
  /** Normalized horizontal coordinate in `[0, 1]` inside the plant's visible bounding box. */
  mx: number;
  /** Normalized vertical offset in `[0, 1]` below the top of the plant's visible bounding box. */
  my: number;
};

/**
 * Natural upper-foliage and bloom perch coordinates inside each plant's content box.
 */
export const GARDEN_PLANT_LANDING_ANCHORS: Readonly<Record<string, GardenPlantLandingAnchor>> = {
  lavanda: { mx: 0.51, my: 0.25 },
  girassol: { mx: 0.5, my: 0.2 },
  rosa: { mx: 0.5, my: 0.27 },
  orquidea: { mx: 0.58, my: 0.22 },
  tomate: { mx: 0.52, my: 0.26 },
  coleus: { mx: 0.51, my: 0.24 },
  bromelia: { mx: 0.5, my: 0.24 },
  morango: { mx: 0.56, my: 0.26 },
  bordo: { mx: 0.52, my: 0.24 },
  monstera: { mx: 0.54, my: 0.24 },
  oregano: { mx: 0.5, my: 0.23 },
  salvia: { mx: 0.52, my: 0.24 },
  espada: { mx: 0.52, my: 0.24 },
  jiboia: { mx: 0.5, my: 0.18 },
};

const DESKTOP_REFERENCE_WIDTH_PX = 1104;
const DESKTOP_BUTTERFLY_WINGSPAN_PX = 53;
const MIN_BUTTERFLY_WINGSPAN_PX = 22;
const MAX_BUTTERFLY_WINGSPAN_PX = 58;

/**
 * Computes a proportional butterfly wingspan in CSS pixels from scene width and layout scale.
 * Yields ~48–58px on desktop and scales proportionally down on tablets and mobile.
 */
export function computeButterflyWingspanPx(layout: Pick<GardenComputedLayout, "sceneSize" | "scaleFactor">): number {
  const widthFactor = Math.min(
    1.06,
    Math.max(0.65, Math.pow(Math.max(1, layout.sceneSize.width) / DESKTOP_REFERENCE_WIDTH_PX, 0.45)),
  );
  const raw = DESKTOP_BUTTERFLY_WINGSPAN_PX * layout.scaleFactor * widthFactor;
  return Math.max(MIN_BUTTERFLY_WINGSPAN_PX, Math.min(MAX_BUTTERFLY_WINGSPAN_PX, raw));
}

/**
 * Resolves the butterfly landing coordinate in scene space for a computed plant entry.
 */
export function resolvePlantLandingPoint(
  entry: GardenComputedItem,
  jitterXNorm = 0,
  jitterYNorm = 0,
): { x: number; y: number; swayV: number } {
  const anchor = GARDEN_PLANT_LANDING_ANCHORS[entry.item.id] ?? { mx: 0.5, my: 0.25 };
  const mx = Math.max(0.18, Math.min(0.82, anchor.mx + jitterXNorm));
  const my = Math.max(0.1, Math.min(0.45, anchor.my + jitterYNorm));
  const x = entry.contentLeft + mx * entry.contentW;
  const y = entry.contentTop + my * entry.contentH;
  const swayV = entry.item.ref.ft + my * (entry.item.ref.fb - entry.item.ref.ft);
  return { x, y, swayV };
}

/**
 * Computes the organic foliage envelope (`left`, `top`, `width`, `height`) used to spawn ambient
 * plant aura motes across the crown, sides, and foliage silhouette rather than in a ring.
 */
export function resolvePlantAuraBounds(entry: GardenComputedItem): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const padX = entry.contentW * 0.1;
  const padTop = entry.contentH * 0.06;
  const bottomFrac = entry.item.id === "jiboia" || entry.item.id === "morango" ? 0.94 : 0.84;
  return {
    left: entry.contentLeft - padX,
    top: entry.contentTop - padTop,
    width: entry.contentW + padX * 2,
    height: entry.contentH * bottomFrac + padTop,
  };
}

/**
 * Computes a smoothstep foliage sway weight in `[0, 1]` for normalized vertical coordinate `v`.
 * Strictly returns `0` for `v >= potTopV` so pots never move.
 */
export function computeLeafSwayWeight(v: number, topV: number, potTopV: number): number {
  if (v >= potTopV) return 0;
  if (v <= topV) return 1;
  const span = Math.max(0.05, potTopV - topV);
  const t = Math.max(0, Math.min(1, (potTopV - v) / span));
  return t * t * (3 - 2 * t);
}

/**
 * Precomputes per-vertex foliage weights for a `MeshPlane` grid (`verticesX` × `verticesY`).
 */
export function buildLeafSwayWeights(
  verticesX: number,
  verticesY: number,
  topV: number,
  potTopV: number,
): Float32Array {
  const total = verticesX * verticesY;
  const weights = new Float32Array(total);
  const maxRow = Math.max(1, verticesY - 1);
  for (let i = 0; i < total; i += 1) {
    const iy = Math.floor(i / verticesX);
    const v = iy / maxRow;
    weights[i] = computeLeafSwayWeight(v, topV, potTopV);
  }
  return weights;
}

/**
 * Mirrors DOM `width: imgW; height: auto` sizing so PixiJS sprites match the rendered
 * `<Image>` height even when a texture's intrinsic aspect ratio differs from `item.ar`
 * (e.g. `bromelia` / `plant-16.webp` is 683x1024 while `item.ar` is 0.75).
 */
export function resolveNaturalSpriteSize(
  imgW: number,
  fallbackH: number,
  textureWidth: number,
  textureHeight: number,
): { width: number; height: number } {
  if (
    Number.isFinite(textureWidth) &&
    Number.isFinite(textureHeight) &&
    textureWidth > 0 &&
    textureHeight > 0
  ) {
    return { width: imgW, height: imgW * (textureHeight / textureWidth) };
  }
  return { width: imgW, height: fallbackH };
}

const DEFAULT_BREAKPOINT: GardenBreakpoint = {
  min: 0,
  aspect: 1.3,
  scale: 1.16,
  shelfSpread: 1,
};

/**
 * Picks the responsive garden breakpoint matching `GardenHero.tsx`.
 */
export function pickGardenBreakpoint(viewportWidth: number): GardenBreakpoint {
  for (const bp of GARDEN_BREAKPOINTS) {
    if (viewportWidth >= bp.min) return bp;
  }
  return DEFAULT_BREAKPOINT;
}

/**
 * Computes exact pixel-aligned shelf and item rectangles shared between DOM and PixiJS.
 */
export function computeGardenLayout(
  sceneSize: SceneSize,
  shelfAspect: number = FALLBACK_SHELF_ASPECT,
  isMobileLayout: boolean = false,
): GardenComputedLayout {
  const safeShelfAspect =
    Number.isFinite(shelfAspect) && shelfAspect > 0 ? shelfAspect : FALLBACK_SHELF_ASPECT;

  const shelfLeft = GARDEN_SHELF_LAYOUT.SHELF_L * sceneSize.width;
  const shelfWidth = GARDEN_SHELF_LAYOUT.SHELF_W * sceneSize.width;
  const shelfPixelHeight = shelfWidth * safeShelfAspect;

  const shelfTop1 = GARDEN_SHELF_LAYOUT.SHELF1 * sceneSize.height - 0.556 * shelfPixelHeight;
  const shelfTop2 = GARDEN_SHELF_LAYOUT.SHELF2 * sceneSize.height - 0.556 * shelfPixelHeight;

  const scaleFactor = Math.min(1, sceneSize.aspect / GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT);

  const items: GardenComputedItem[] = [];
  const itemsById: Record<string, GardenComputedItem> = {};

  for (const item of GARDEN_ITEMS) {
    if (isMobileLayout && item.hideOnMobile) continue;

    const line =
      (item.shelf === "top" ? GARDEN_SHELF_LAYOUT.SHELF1 : GARDEN_SHELF_LAYOUT.SHELF2) *
      sceneSize.height;
    const contentH = (item.h / 620) * sceneSize.height * scaleFactor;
    const cAspect = ((item.ref.fr - item.ref.fl) * item.ar) / (item.ref.fb - item.ref.ft);
    const contentW = contentH * cAspect;
    const imgW = contentW / (item.ref.fr - item.ref.fl);
    const imgH = imgW / item.ar;
    const contentBottom =
      line +
      (item.potFrac ? (item.ref.fb - item.potFrac) * imgH : 0) +
      (item.dy ? item.dy * sceneSize.height : 0);
    const itemX = isMobileLayout && item.mobileX !== undefined ? item.mobileX : item.x;
    const contentLeft = (itemX / 100) * sceneSize.width - contentW / 2;
    const contentTop = contentBottom - contentH;
    const btnLeft = contentLeft - item.ref.fl * imgW;
    const btnTop = contentTop - item.ref.ft * imgH;

    let markerData: GardenMarkerData | undefined;
    if (!item.decorative && item.marker) {
      const W = sceneSize.width;
      const d =
        W < 700
          ? Math.max(18, Math.min(24, W * 0.03))
          : Math.max(16, Math.min(26, W * 0.0175));
      const mkH = d * (78 / 46);
      const mkW = mkH * (340 / 220);
      const cx = contentLeft + item.marker.mx * contentW;
      const cy = contentTop + item.marker.my * contentH;
      markerData = {
        d,
        mkW,
        mkH,
        left: cx - btnLeft - d / 2,
        top: cy - btnTop - d / 2,
        imgLeft: d / 2 - 0.27 * mkW,
        imgTop: d / 2 - 0.378 * mkH,
      };
    }

    const computed: GardenComputedItem = {
      item,
      btnLeft,
      btnTop,
      imgW,
      imgH,
      contentLeft,
      contentTop,
      contentW,
      contentH,
      ...(markerData ? { markerData } : {}),
    };

    items.push(computed);
    itemsById[item.id] = computed;
  }

  return {
    sceneSize,
    shelfAspect: safeShelfAspect,
    isMobileLayout,
    scaleFactor,
    shelf1: {
      left: shelfLeft,
      top: shelfTop1,
      width: shelfWidth,
      height: shelfPixelHeight,
    },
    shelf2: {
      left: shelfLeft,
      top: shelfTop2,
      width: shelfWidth,
      height: shelfPixelHeight,
    },
    items,
    itemsById,
  };
}
