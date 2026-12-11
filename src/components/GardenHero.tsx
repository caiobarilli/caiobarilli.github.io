"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  GARDEN_BREAKPOINTS,
  GARDEN_ITEMS,
  GARDEN_MARKER_IMG,
  GARDEN_SHELF_IMG,
  GARDEN_SHELF_LAYOUT,
  type GardenBreakpoint,
} from "@/content/garden";

export type GardenPlantMeta = {
  id: string;
  name: string;
  subtitle: string;
  paragraphs: string[];
};

type Props = {
  title: string;
  text: string;
  ariaLabel: string;
  closeBalloonLabel: string;
  plants: Record<string, GardenPlantMeta>;
};

type SceneSize = {
  width: number;
  height: number;
  aspect: number;
};

type BalloonPos = {
  left: number;
  top: number;
  flip: boolean;
};

type ConnectorGeom = {
  left: number;
  top: number;
  width: number;
  height: number;
  pathData: string;
  dotX: number;
  dotY: number;
};

const FALLBACK_SHELF_ASPECT = 131 / 2200;

function pickBreakpoint(viewportWidth: number): GardenBreakpoint {
  for (const bp of GARDEN_BREAKPOINTS) {
    if (viewportWidth >= bp.min) return bp;
  }
  return { min: 0, aspect: 1.3, scale: 1.16, shelfSpread: 1 };
}

function renderFormattedText(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <strong key={match.index} className="font-[650] text-ink">
        {match[1]}
      </strong>,
    );
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function GardenHero({ title, text, ariaLabel, closeBalloonLabel, plants }: Props) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLImageElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);
  const balloonBodyRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const hoverableRef = useRef<boolean>(false);
  const openIdRef = useRef<string | null>(null);
  const pinnedIdRef = useRef<string | null>(null);
  const flipRef = useRef<boolean>(false);

  const [sceneSize, setSceneSize] = useState<SceneSize | null>(null);
  const [shelfAspect, setShelfAspect] = useState<number>(FALLBACK_SHELF_ASPECT);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [isMobileLayout, setIsMobileLayout] = useState<boolean>(false);
  const [balloonPos, setBalloonPos] = useState<BalloonPos | null>(null);
  const [connectorGeom, setConnectorGeom] = useState<ConnectorGeom | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeBalloon = useCallback(() => {
    clearCloseTimer();
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    flipRef.current = false;
    openIdRef.current = null;
    pinnedIdRef.current = null;
    setOpenId(null);
    setPinnedId(null);
    setBalloonPos(null);
    setConnectorGeom(null);
  }, [clearCloseTimer]);

  const scheduleHoverClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      if (!pinnedIdRef.current) {
        closeBalloon();
      }
    }, 140);
  }, [clearCloseTimer, closeBalloon]);

  const openBalloon = useCallback(
    (id: string, pin: boolean) => {
      clearCloseTimer();
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      if (openIdRef.current !== id) {
        flipRef.current = false;
      }
      openIdRef.current = id;
      setOpenId(id);
      if (pin) {
        pinnedIdRef.current = id;
        setPinnedId(id);
      }
    },
    [clearCloseTimer],
  );

  const computeConnector = useCallback((id: string) => {
    const sceneEl = sceneRef.current;
    const balloonEl = balloonRef.current;
    const mkEl = sceneEl?.querySelector<HTMLElement>(`[data-plant="${id}"] .marker`);
    if (!sceneEl || !balloonEl || !mkEl || window.innerWidth <= 720) {
      setConnectorGeom(null);
      return;
    }

    const sc = sceneEl.getBoundingClientRect();
    const mkr = mkEl.getBoundingClientRect();
    const br = balloonEl.getBoundingClientRect();
    const d = parseFloat(mkEl.dataset.circle ?? "22") || 22;
    const r = d / 2;

    const cx = mkr.left + mkr.width / 2 - sc.left;
    const cy = mkr.top + mkr.height / 2 - sc.top;
    const bLeft = br.left - sc.left;
    const bRight = br.right - sc.left;
    const bTop = br.top - sc.top;
    const bBottom = br.bottom - sc.top;

    let x1: number;
    let x2: number;
    if (bLeft >= cx + r + 4) {
      x1 = cx + r + 2;
      x2 = bLeft;
    } else if (bRight <= cx - r - 4) {
      x1 = cx - r - 2;
      x2 = bRight;
    } else {
      setConnectorGeom(null);
      return;
    }

    const y1 = cy;
    const y2 = Math.max(bTop + 26, Math.min(bBottom - 26, cy));

    const pad = 6;
    const minX = Math.min(x1, x2) - pad;
    const minY = Math.min(y1, y2) - pad;
    const width = Math.abs(x2 - x1) + pad * 2;
    const height = Math.abs(y2 - y1) + pad * 2;

    const lx1 = x1 - minX;
    const ly1 = y1 - minY;
    const lx2 = x2 - minX;
    const ly2 = y2 - minY;

    let pathData: string;
    if (Math.abs(ly2 - ly1) < 2) {
      pathData = `M ${lx1} ${ly1} L ${lx2} ${ly2}`;
    } else {
      const midX = (lx1 + lx2) / 2;
      pathData = `M ${lx1} ${ly1} L ${midX} ${ly1} L ${midX} ${ly2} L ${lx2} ${ly2}`;
    }

    setConnectorGeom({
      left: minX,
      top: minY,
      width,
      height,
      pathData,
      dotX: lx2,
      dotY: ly2,
    });
  }, []);

  const positionBalloon = useCallback((id: string, keepSide: boolean) => {
    if (window.innerWidth <= 720) {
      setIsMobileLayout(true);
      setBalloonPos(null);
      setConnectorGeom(null);
      return;
    }

    setIsMobileLayout(false);
    const sceneEl = sceneRef.current;
    const balloonEl = balloonRef.current;
    const mkEl = sceneEl?.querySelector<HTMLElement>(`[data-plant="${id}"] .marker`);
    if (!sceneEl || !balloonEl || !mkEl) return;

    const d = parseFloat(mkEl.dataset.circle ?? "22") || 22;
    const sceneRect = sceneEl.getBoundingClientRect();
    const mkRect = mkEl.getBoundingClientRect();
    const cx = mkRect.left + mkRect.width / 2 - sceneRect.left;
    const cy = mkRect.top + mkRect.height / 2 - sceneRect.top;
    const bw = balloonEl.offsetWidth;
    const bh = balloonEl.offsetHeight;
    const gap = Math.max(26, d / 2 + 18);

    const rightSpace = sceneEl.clientWidth - (cx + gap);
    const leftSpace = cx - gap;
    const flip = keepSide ? flipRef.current : rightSpace < bw + 8 && leftSpace >= rightSpace;
    flipRef.current = flip;

    let left: number;
    if (flip) {
      left = cx - gap - bw;
      if (left < 8) left = 8;
    } else {
      left = cx + gap;
      if (left + bw > sceneEl.clientWidth - 8) left = sceneEl.clientWidth - 8 - bw;
      if (left < 8) left = 8;
    }

    const headerEl = document.querySelector("header");
    const headerH = headerEl ? headerEl.getBoundingClientRect().height : 56;
    const minTop = headerH + 14 - sceneRect.top;
    const maxTop = window.innerHeight - 18 - bh - sceneRect.top;
    let top = cy - 48;
    if (maxTop < minTop) {
      top = minTop;
    } else {
      if (top < minTop) top = minTop;
      if (top > maxTop) top = maxTop;
    }

    setBalloonPos({ left, top, flip });
  }, []);

  useEffect(() => {
    hoverableRef.current = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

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
      setIsMobileLayout(window.innerWidth <= 720);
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
      clearCloseTimer();
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
      }
    };
  }, [clearCloseTimer]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openIdRef.current) {
        closeBalloon();
      }
    };
    const onDocClick = (e: MouseEvent) => {
      if (!pinnedIdRef.current || !openIdRef.current) return;
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest(".balloon") || target.closest(".plant:not(.decorative)")) return;
      closeBalloon();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onDocClick);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onDocClick);
    };
  }, [closeBalloon]);

  useLayoutEffect(() => {
    if (!openId) return;
    if (balloonBodyRef.current) {
      balloonBodyRef.current.scrollTop = 0;
    }
    const raf1 = requestAnimationFrame(() => {
      positionBalloon(openId, false);
    });
    return () => cancelAnimationFrame(raf1);
  }, [openId, positionBalloon]);

  useLayoutEffect(() => {
    if (!openId || !sceneSize) return;
    const raf = requestAnimationFrame(() => {
      positionBalloon(openId, true);
    });
    return () => cancelAnimationFrame(raf);
  }, [openId, sceneSize, positionBalloon]);

  useLayoutEffect(() => {
    if (!openId || isMobileLayout || !balloonPos) {
      return;
    }
    const raf = requestAnimationFrame(() => {
      computeConnector(openId);
    });
    return () => cancelAnimationFrame(raf);
  }, [openId, isMobileLayout, balloonPos, computeConnector]);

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

  const activeMeta = openId ? plants[openId] : undefined;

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
            loading="eager"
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
            loading="eager"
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
            if (isMobileLayout && item.hideOnMobile) return null;
            let itemStyle: React.CSSProperties | undefined;
            let imgWidth: number | undefined;
            let markerData:
              | {
                  d: number;
                  mkW: number;
                  mkH: number;
                  left: number;
                  top: number;
                  imgLeft: number;
                  imgTop: number;
                }
              | undefined;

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
              const itemX = isMobileLayout && item.mobileX !== undefined ? item.mobileX : item.x;
              const contentLeft = (itemX / 100) * sceneSize.width - contentW / 2;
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
            }

            const isActive = openId === item.id;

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
                    : `plant-img pointer-events-none absolute inset-0 block h-auto w-full select-none transition-transform duration-150 ease-out group-hover:-translate-y-0.5 group-focus-visible:-translate-y-0.5 ${
                        isActive ? "-translate-y-0.5" : ""
                      }`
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
                aria-expanded={isActive}
                onClick={() => {
                  if (pinnedId === item.id) {
                    closeBalloon();
                  } else {
                    openBalloon(item.id, true);
                  }
                }}
                onMouseEnter={() => {
                  if (!hoverableRef.current || pinnedIdRef.current) return;
                  openBalloon(item.id, false);
                }}
                onMouseLeave={() => {
                  if (!hoverableRef.current || pinnedIdRef.current) return;
                  scheduleHoverClose();
                }}
                onFocus={() => {
                  if (pinnedIdRef.current) return;
                  openBalloon(item.id, false);
                }}
                onBlur={() => {
                  if (pinnedIdRef.current) return;
                  if (blurTimerRef.current !== null) {
                    window.clearTimeout(blurTimerRef.current);
                  }
                  blurTimerRef.current = window.setTimeout(() => {
                    const activeEl = document.activeElement;
                    if (
                      activeEl &&
                      (activeEl.closest(".balloon") || activeEl.closest(".plant"))
                    ) {
                      return;
                    }
                    if (pinnedIdRef.current) return;
                    closeBalloon();
                  }, 10);
                }}
                className={`plant group absolute z-[2] m-0 block cursor-pointer border-0 bg-transparent p-0 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
                  isActive ? "active" : ""
                } ${sceneSize ? "opacity-100" : "opacity-0"}`}
                style={itemStyle}
              >
                {imgElement}
                {markerData && (
                  <span
                    aria-hidden="true"
                    data-circle={markerData.d}
                    className={`garden-marker marker pointer-events-none absolute z-[3] overflow-hidden transition-opacity duration-150 ease-out ${
                      isActive
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                    }`}
                    style={{
                      width: `${markerData.d}px`,
                      height: `${markerData.d}px`,
                      left: `${markerData.left}px`,
                      top: `${markerData.top}px`,
                    }}
                  >
                    <Image
                      src={GARDEN_MARKER_IMG}
                      alt=""
                      width={340}
                      height={220}
                      draggable={false}
                      className="pointer-events-none absolute max-w-none select-none"
                      style={{
                        width: `${markerData.mkW}px`,
                        height: `${markerData.mkH}px`,
                        left: `${markerData.imgLeft}px`,
                        top: `${markerData.imgTop}px`,
                      }}
                    />
                  </span>
                )}
              </button>
            );
          })}

          {openId && isMobileLayout && (
            <div
              className="balloon-backdrop fixed inset-0 z-[48] bg-scrim backdrop-blur-[2px]"
              onClick={closeBalloon}
            />
          )}

          {openId && activeMeta && (
            <div
              ref={balloonRef}
              role="dialog"
              aria-modal="false"
              aria-label={`${activeMeta.name} — ${activeMeta.subtitle}`}
              onMouseEnter={() => {
                if (hoverableRef.current) clearCloseTimer();
              }}
              onMouseLeave={() => {
                if (hoverableRef.current && !pinnedIdRef.current) scheduleHoverClose();
              }}
              className={
                isMobileLayout
                  ? "balloon is-mobile fixed inset-x-3.5 bottom-3.5 top-auto z-50 flex max-h-[calc(100dvh-84px)] w-auto max-w-none cursor-default flex-col overflow-hidden rounded-[14px] border border-line-strong bg-bg text-ink shadow-xl"
                  : "balloon absolute z-[25] flex max-h-[min(520px,calc(100vh-96px))] w-[min(460px,calc(100vw-48px))] cursor-default flex-col overflow-hidden rounded-xl border border-line-strong bg-bg text-ink shadow-xl"
              }
              style={
                !isMobileLayout && balloonPos
                  ? { left: `${balloonPos.left}px`, top: `${balloonPos.top}px` }
                  : undefined
              }
            >
              <div
                ref={balloonBodyRef}
                className="garden-balloon-body balloon-body min-h-0 flex-1 overflow-y-auto overscroll-contain"
              >
                <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-bg-blur px-[18px] pt-4 pb-[13px] backdrop-blur-md">
                  <div className="min-w-0">
                    <h2 className="m-0 text-[18px] leading-[1.2] font-[650] tracking-[-0.015em] text-ink">
                      {activeMeta.name}
                    </h2>
                    <div className="mt-1 text-[12.5px] leading-[1.35] font-medium text-accent-text">
                      {activeMeta.subtitle}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={closeBalloonLabel}
                    onClick={closeBalloon}
                    className="-mt-1 -mr-1.5 flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-xl leading-none text-muted transition-colors hover:bg-ink/5 hover:text-ink"
                  >
                    ×
                  </button>
                </div>
                <div className="space-y-[11px] px-[18px] pt-[15px] pb-[18px] text-[13.75px] leading-[1.66] text-ink-2">
                  {activeMeta.paragraphs.map((para, idx) => (
                    <p key={idx} className="m-0">
                      {renderFormattedText(para)}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          )}

          {openId && !isMobileLayout && balloonPos && connectorGeom && (
            <svg
              className="connector pointer-events-none absolute z-[24] overflow-visible"
              aria-hidden="true"
              width={connectorGeom.width}
              height={connectorGeom.height}
              viewBox={`0 0 ${connectorGeom.width} ${connectorGeom.height}`}
              style={{ left: `${connectorGeom.left}px`, top: `${connectorGeom.top}px` }}
            >
              <path
                className="connector-path fill-none stroke-ink/30"
                strokeWidth={1.25}
                strokeLinecap="round"
                strokeLinejoin="round"
                d={connectorGeom.pathData}
              />
              <circle
                className="connector-dot fill-ink/45"
                r={2.5}
                cx={connectorGeom.dotX}
                cy={connectorGeom.dotY}
              />
            </svg>
          )}
        </div>
      </div>
    </section>
  );
}
