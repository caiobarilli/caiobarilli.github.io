import gsap from "gsap";
import {
  Application,
  Assets,
  Cache,
  Container,
  Sprite,
  type Texture,
  type Ticker,
} from "pixi.js";
import { GARDEN_ITEMS, GARDEN_SHELF_IMG } from "@/content/garden";
import {
  resolveNaturalSpriteSize,
  type GardenComputedLayout,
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
  destroy: () => void;
};

const TEXTURE_BATCH_SIZE = 4;
const STAGE_MOUNT_TIMEOUT_MS = 8000;

export type GardenStageSpriteRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

declare global {
  interface Window {
    __GARDEN_STAGE_RECTS__?: Record<string, GardenStageSpriteRect>;
  }
}

let pendingAssetsUnload: Promise<void> = Promise.resolve();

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
  const cachedUrls = urls.filter((url) => Cache.has(url));
  if (cachedUrls.length === 0) return;

  pendingAssetsUnload = pendingAssetsUnload
    .catch(() => {})
    .then(async () => {
      try {
        await Assets.unload(cachedUrls);
      } catch {
        // Ignore cache unload errors during teardown.
      }
    });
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
  const loadedUrls = new Set<string>();
  const textures = new Map<string, Texture>();
  const loadingLazyUrls = new Set<string>();
  const gsapCtx = gsap.context(() => {});
  let contextListenersBound = false;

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
      } catch {
        // Ignore teardown errors on aborted mount.
      }
    }
    queueAssetsUnload(Array.from(loadedUrls));
  };

  try {
    const initPromise = app.init({
      width: Math.max(1, Math.round(currentLayout.sceneSize.width)),
      height: Math.max(1, Math.round(currentLayout.sceneSize.height)),
      backgroundAlpha: 0,
      antialias: false,
      resolution: dpr,
      autoDensity: true,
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

    // Sliced texture loading (3-4 per frame) to protect INP.
    for (let i = 0; i < visibleUrls.length; i += TEXTURE_BATCH_SIZE) {
      if (isCancelled()) {
        throw createAbortError();
      }
      const batch = visibleUrls.slice(i, i + TEXTURE_BATCH_SIZE);
      const batchResult = await withTimeout(
        Assets.load<Texture>(batch),
        remainingTimeoutMs(),
        "Garden texture batch load timed out",
      );
      for (const url of batch) {
        if (batchResult[url]) {
          loadedUrls.add(url);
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
        textures.set(url, tex);
        loadedUrls.add(url);
      }
      if (i + TEXTURE_BATCH_SIZE < visibleUrls.length) {
        await nextAnimationFrame(isCancelled);
      }
    }

    const shelfTex = textures.get(GARDEN_SHELF_IMG);
    if (!shelfTex) {
      throw new Error("Missing shelf texture");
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

    const itemSprites = new Map<string, Sprite>();
    for (const item of GARDEN_ITEMS) {
      const tex = textures.get(item.img);
      if (!tex) continue;
      const sprite = new Sprite(tex);
      sprite.label = item.id;
      sprite.visible = false;
      itemsLayer.addChild(sprite);
      itemSprites.set(item.id, sprite);
    }

    app.stage.addChild(shelvesLayer, itemsLayer);

    const applyLayout = (layout: GardenComputedLayout): void => {
      if (destroyed) return;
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
      }

      shelf1Sprite.position.set(layout.shelf1.left, layout.shelf1.top);
      shelf1Sprite.setSize(layout.shelf1.width, layout.shelf1.height);

      shelf2Sprite.position.set(layout.shelf2.left, layout.shelf2.top);
      shelf2Sprite.setSize(layout.shelf2.width, layout.shelf2.height);

      for (const sprite of itemSprites.values()) {
        sprite.visible = false;
      }

      const stageRects: Record<string, GardenStageSpriteRect> = {};

      for (const entry of layout.items) {
        const sprite = itemSprites.get(entry.item.id);
        if (sprite) {
          const { width, height } = resolveNaturalSpriteSize(
            entry.imgW,
            entry.imgH,
            sprite.texture.width,
            sprite.texture.height,
          );
          sprite.position.set(entry.btnLeft, entry.btnTop);
          sprite.setSize(width, height);
          sprite.visible = true;
          stageRects[entry.item.id] = {
            x: entry.btnLeft,
            y: entry.btnTop,
            width,
            height,
          };
          continue;
        }

        // Lazy-load items hidden on mobile if viewport widens to desktop.
        const url = entry.item.img;
        if (!loadingLazyUrls.has(url)) {
          loadingLazyUrls.add(url);
          void Assets.load<Texture>(url)
            .then((tex) => {
              loadingLazyUrls.delete(url);
              if (destroyed || isCancelled() || !tex) return;
              if (!textures.has(url)) {
                textures.set(url, tex);
                loadedUrls.add(url);
              }
              const latestEntry = currentLayout.itemsById[entry.item.id];
              if (!latestEntry) return;
              let lazySprite = itemSprites.get(entry.item.id);
              if (!lazySprite) {
                lazySprite = new Sprite(tex);
                lazySprite.label = entry.item.id;
                itemsLayer.addChild(lazySprite);
                itemSprites.set(entry.item.id, lazySprite);
              }
              const { width, height } = resolveNaturalSpriteSize(
                latestEntry.imgW,
                latestEntry.imgH,
                tex.width,
                tex.height,
              );
              lazySprite.position.set(latestEntry.btnLeft, latestEntry.btnTop);
              lazySprite.setSize(width, height);
              lazySprite.visible = true;
              if (typeof window !== "undefined") {
                window.__GARDEN_STAGE_RECTS__ = {
                  ...window.__GARDEN_STAGE_RECTS__,
                  [entry.item.id]: {
                    x: latestEntry.btnLeft,
                    y: latestEntry.btnTop,
                    width,
                    height,
                  },
                };
              }
              app.renderer.render(app.stage);
            })
            .catch(() => {
              loadingLazyUrls.delete(url);
            });
        }
      }

      if (typeof window !== "undefined") {
        window.__GARDEN_STAGE_RECTS__ = stageRects;
      }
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

    const setTier = (tier: GardenPerfTier): void => {
      if (destroyed || currentTier === tier) return;
      currentTier = tier;
      if (tier === "reduced") {
        app.ticker.maxFPS = 30;
      } else if (tier === "full") {
        app.ticker.maxFPS = 0;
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
    };

    app.ticker.add(onTick);
    app.start();
    options.onFirstFrame?.();

    const pause = (): void => {
      if (destroyed || paused) return;
      paused = true;
      watchdog?.pause();
      app.stop();
    };

    const resume = (): void => {
      if (destroyed || !paused) return;
      paused = false;
      watchdog?.resume();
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

      try {
        if (canvas.parentElement) {
          canvas.remove();
        }
        app.destroy(
          { removeView: true, releaseGlobalResources: true },
          { children: true },
        );
      } catch {
        // Ignore teardown errors if WebGL context already disappeared.
      }

      if (typeof window !== "undefined") {
        delete window.__GARDEN_STAGE_RECTS__;
      }
      queueAssetsUnload(Array.from(loadedUrls));
    };

    return {
      backend,
      dpr,
      syncLayout: applyLayout,
      pause,
      resume,
      setTier,
      destroy,
    };
  } catch (error) {
    cleanupBeforeReady();
    throw error;
  }
}
