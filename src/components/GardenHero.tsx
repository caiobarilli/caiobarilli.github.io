"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  GARDEN_BREAKPOINTS,
  GARDEN_ITEMS,
  GARDEN_SHELF_IMG,
  GARDEN_SHELF_LAYOUT,
  type GardenBreakpoint,
} from "@/content/garden";

export type GardenPlantMeta = {
  id: string;
  name: string;
  subtitle: string;
};

type Props = {
  title: string;
  text: string;
  ariaLabel: string;
  plants: Record<string, GardenPlantMeta>;
};

type SceneSize = {
  width: number;
  height: number;
  aspect: number;
};

const FALLBACK_SHELF_ASPECT = 131 / 2200;

function pickBreakpoint(viewportWidth: number): GardenBreakpoint {
  for (const bp of GARDEN_BREAKPOINTS) {
    if (viewportWidth >= bp.min) return bp;
  }
  return { min: 0, aspect: 1.3, scale: 1.16, shelfSpread: 1 };
}

export function GardenHero({ title, text, ariaLabel, plants }: Props) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLImageElement>(null);
  const [sceneSize, setSceneSize] = useState<SceneSize | null>(null);
  const [shelfAspect, setShelfAspect] = useState<number>(FALLBACK_SHELF_ASPECT);

  useEffect(() => {
    const shelfEl = shelfRef.current;
    if (shelfEl?.complete && shelfEl.naturalWidth > 0) {
      setShelfAspect(shelfEl.naturalHeight / shelfEl.naturalWidth);
    }

    const sceneEl = sceneRef.current;
    if (!sceneEl) return;

    const measure = () => {
      const width = sceneEl.clientWidth;
      if (width <= 0) return;
      const bp = pickBreakpoint(window.innerWidth);
      setSceneSize({
        width,
        height: width / bp.aspect,
        aspect: bp.aspect,
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sceneEl);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const shelfWidthPct = `${GARDEN_SHELF_LAYOUT.SHELF_W * 100}%`;
  const shelfLeftPct = `${GARDEN_SHELF_LAYOUT.SHELF_L * 100}%`;
  const shelfPixelHeight = sceneSize
    ? GARDEN_SHELF_LAYOUT.SHELF_W * sceneSize.width * shelfAspect
    : 0;

  const shelfTop1 = sceneSize
    ? GARDEN_SHELF_LAYOUT.SHELF1 * sceneSize.height - 0.556 * shelfPixelHeight
    : 0;
  const shelfTop2 = sceneSize
    ? GARDEN_SHELF_LAYOUT.SHELF2 * sceneSize.height - 0.556 * shelfPixelHeight
    : 0;

  const scaleFactor = sceneSize
    ? Math.min(1, sceneSize.aspect / GARDEN_SHELF_LAYOUT.DESKTOP_ASPECT)
    : 1;

  return (
    <section id="inicio">
      <div className="pt-[clamp(20px,3.4vh,34px)]">
        <h1 className="m-0 max-w-[395px] text-[clamp(27px,3.6vw,42px)] leading-[1.14] font-[650] tracking-[-0.02em] text-ink">
          {title}
        </h1>
        <p className="mt-3 max-w-[610px] text-[14.5px] leading-[1.55] text-muted">
          {text}
        </p>
      </div>

      <div className="pt-[clamp(10px,1.6vh,18px)]">
        <div
          ref={sceneRef}
          role="region"
          aria-label={ariaLabel}
          className="garden-scene scene relative w-full overflow-visible"
          style={sceneSize ? { height: `${sceneSize.height}px` } : undefined}
        >
          <Image
            ref={shelfRef}
            src={GARDEN_SHELF_IMG}
            alt=""
            width={2200}
            height={131}
            priority
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0) {
                setShelfAspect(img.naturalHeight / img.naturalWidth);
              }
            }}
            className={`glass pointer-events-none absolute z-[1] block h-auto select-none ${
              sceneSize ? "opacity-100" : "opacity-0"
            }`}
            style={{
              left: shelfLeftPct,
              width: shelfWidthPct,
              top: `${shelfTop1}px`,
            }}
          />
          <Image
            src={GARDEN_SHELF_IMG}
            alt=""
            width={2200}
            height={131}
            priority
            draggable={false}
            className={`glass pointer-events-none absolute z-[1] block h-auto select-none ${
              sceneSize ? "opacity-100" : "opacity-0"
            }`}
            style={{
              left: shelfLeftPct,
              width: shelfWidthPct,
              top: `${shelfTop2}px`,
            }}
          />

          {GARDEN_ITEMS.map((item) => {
            let itemStyle: React.CSSProperties | undefined;
            let imgWidth: number | undefined;

            if (sceneSize) {
              const line =
                (item.shelf === "top"
                  ? GARDEN_SHELF_LAYOUT.SHELF1
                  : GARDEN_SHELF_LAYOUT.SHELF2) * sceneSize.height;
              const contentH = (item.h / 620) * sceneSize.height * scaleFactor;
              const cAspect =
                item.ar === 1
                  ? (item.ref.fr - item.ref.fl) / (item.ref.fb - item.ref.ft)
                  : ((item.ref.fr - item.ref.fl) * (item.ar >= 1 ? 1 : 1752)) /
                    ((item.ref.fb - item.ref.ft) * (item.ar >= 1 ? 1 : 2336));
              const contentW = contentH * cAspect;
              const imgW = contentW / (item.ref.fr - item.ref.fl);
              const imgH = imgW / item.ar;
              const contentBottom =
                line +
                (item.potFrac ? (item.ref.fb - item.potFrac) * imgH : 0) +
                (item.dy ? item.dy * sceneSize.height : 0);
              const contentLeft = (item.x / 100) * sceneSize.width - contentW / 2;
              const contentTop = contentBottom - contentH;
              const btnLeft = contentLeft - item.ref.fl * imgW;
              const btnTop = contentTop - item.ref.ft * imgH;

              imgWidth = imgW;
              itemStyle = {
                left: `${btnLeft}px`,
                top: `${btnTop}px`,
                width: `${imgW}px`,
                height: `${imgH}px`,
              };
            }

            const imgElement = (
              <Image
                src={item.img}
                alt=""
                width={1000}
                height={Math.round(1000 / item.ar)}
                draggable={false}
                className={
                  item.decorative
                    ? "plant-img pointer-events-none absolute inset-0 block h-auto w-full select-none"
                    : "plant-img pointer-events-none absolute inset-0 block h-auto w-full select-none transition-transform duration-150 ease-out group-hover:-translate-y-0.5 group-focus-visible:-translate-y-0.5"
                }
                style={imgWidth ? { width: `${imgWidth}px`, height: "auto" } : undefined}
              />
            );

            if (item.decorative) {
              return (
                <div
                  key={item.id}
                  aria-hidden="true"
                  data-plant={item.id}
                  className={`plant decorative pointer-events-none absolute z-[2] block ${
                    sceneSize ? "opacity-100" : "opacity-0"
                  }`}
                  style={itemStyle}
                >
                  {imgElement}
                </div>
              );
            }

            const meta = plants[item.id];
            const label = meta ? `${meta.name} — ${meta.subtitle}` : item.id;

            return (
              <button
                key={item.id}
                type="button"
                data-plant={item.id}
                aria-label={label}
                className={`plant group absolute z-[2] m-0 block cursor-pointer border-0 bg-transparent p-0 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
                  sceneSize ? "opacity-100" : "opacity-0"
                }`}
                style={itemStyle}
              >
                {imgElement}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
