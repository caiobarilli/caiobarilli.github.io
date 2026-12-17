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
