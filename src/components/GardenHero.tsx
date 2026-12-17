"use client";

import Image from "next/image";
import {
  Component,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  GARDEN_ITEMS,
  GARDEN_MARKER_IMG,
  GARDEN_SHELF_IMG,
  GARDEN_SHELF_LAYOUT,
} from "@/content/garden";
import { GARDEN_PLANT_HITBOXES } from "@/content/garden-hitboxes";
import {
  disableGardenAudio,
  playGardenPlantClose,
  playGardenPlantHover,
  playGardenPlantOpen,
} from "@/lib/audio/controller";
import { useGardenAnimations } from "@/lib/garden/animation-controller";
import {
  computeGardenLayout,
  FALLBACK_SHELF_ASPECT,
  GARDEN_MOBILE_BREAKPOINT_PX,
  pickGardenBreakpoint,
  type GardenComputedLayout,
  type SceneSize,
} from "@/lib/garden/layout";
import {
  ResumeTabletDialog,
  type ResumeTabletData,
  type ResumeTabletLabels,
} from "@/components/ResumeTabletDialog";

export type GardenPlantMeta = {
  id: string;
  name: string;
  subtitle: string;
  paragraphs: string[];
};

export type GardenTabletLabels = ResumeTabletLabels & {
  triggerLabel: string;
  mobileCta: string;
};

type Props = {
  title: string;
  text: string;
  ariaLabel: string;
  closeBalloonLabel: string;
  plants: Record<string, GardenPlantMeta>;
  resume: ResumeTabletData;
  tabletLabels: GardenTabletLabels;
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

type BalloonPhase = "idle" | "measuring" | "open" | "exiting";

const HOVER_CLOSE_DELAY_MS = 240;
const EXIT_DESKTOP_MS = 340;
const EXIT_MOBILE_MS = 290;

class GardenCanvasErrorBoundary extends Component<
  { resetKey: number; onError: (error: Error) => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    this.props.onError(error);
  }

  componentDidUpdate(prevProps: { resetKey: number }): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

function GardenPixiLayer({
  layout,
  canvasReady,
  registerHost,
  unregisterHost,
  syncLayout,
}: {
  layout: GardenComputedLayout;
  canvasReady: boolean;
  registerHost: (host: HTMLElement, layout: GardenComputedLayout) => void;
  unregisterHost: (host?: HTMLElement) => void;
  syncLayout: (layout: GardenComputedLayout) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const latestLayoutRef = useRef(layout);
  const registeredRef = useRef(false);

  useEffect(() => {
    latestLayoutRef.current = layout;
    if (registeredRef.current) {
      syncLayout(layout);
    }
  }, [layout, syncLayout]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    registerHost(host, latestLayoutRef.current);
    registeredRef.current = true;
    return () => {
      registeredRef.current = false;
      unregisterHost(host);
    };
  }, [registerHost, unregisterHost]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-garden-pixi-layer="true"
      className={`pointer-events-none absolute inset-0 z-[2] transition-opacity duration-200 ${
        canvasReady ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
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

function buildConnectorGeom(
  cx: number,
  cy: number,
  r: number,
  bLeft: number,
  bRight: number,
  bTop: number,
  bBottom: number,
): ConnectorGeom | null {
  let x1: number;
  let x2: number;
  if (bLeft >= cx + r + 4) {
    x1 = cx + r + 2;
    x2 = bLeft;
  } else if (bRight <= cx - r - 4) {
    x1 = cx - r - 2;
    x2 = bRight;
  } else {
    return null;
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

  return {
    left: minX,
    top: minY,
    width,
    height,
    pathData,
    dotX: lx2,
    dotY: ly2,
  };
}

export function GardenHero({
  title,
  text,
  ariaLabel,
  closeBalloonLabel,
  plants,
  resume,
  tabletLabels,
}: Props) {
  const uid = useId().replace(/:/g, "");
  const balloonId = `${uid}-balloon`;
  const balloonTitleId = `${uid}-balloon-title`;

  const sectionRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLImageElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);
  const balloonBodyRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const tabletTriggerRef = useRef<HTMLButtonElement | null>(null);

  const closeTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const enterRafRef = useRef<number | null>(null);

  const openIdRef = useRef<string | null>(null);
  const pinnedIdRef = useRef<string | null>(null);
  const triggerIdRef = useRef<string | null>(null);
  const flipRef = useRef<boolean>(false);
  const isMobileRef = useRef<boolean>(false);
  const suppressAutoHoverRef = useRef<boolean>(false);
  const suppressFocusOpenRef = useRef<boolean>(false);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  const [sceneSize, setSceneSize] = useState<SceneSize | null>(null);
  const [shelfAspect, setShelfAspect] = useState<number>(FALLBACK_SHELF_ASPECT);
  const [openId, setOpenId] = useState<string | null>(null);
  const [renderedId, setRenderedId] = useState<string | null>(null);
  const [phase, setPhase] = useState<BalloonPhase>("idle");
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [tabletSession, setTabletSession] = useState<{ open: boolean; seq: number }>({
    open: false,
    seq: 0,
  });
  const tabletNextSeqRef = useRef<number>(0);
  const tabletActiveSeqRef = useRef<number>(0);
  const tabletOpen = tabletSession.open;
  const [isMobileLayout, setIsMobileLayout] = useState<boolean>(false);
  const [balloonPos, setBalloonPos] = useState<BalloonPos | null>(null);
  const [connectorGeom, setConnectorGeom] = useState<ConnectorGeom | null>(null);

  const {
    status: animationsStatus,
    canvasReady,
    registerHost,
    unregisterHost,
    syncLayout,
    setViewportVisible,
    emitModalDissolve,
    setHoveredPlant,
    notifyCanvasError,
  } = useGardenAnimations();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearBlurTimer = useCallback(() => {
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const clearEnterRaf = useCallback(() => {
    if (enterRafRef.current !== null) {
      cancelAnimationFrame(enterRafRef.current);
      enterRafRef.current = null;
    }
  }, []);

  const restoreFocusToTrigger = useCallback(() => {
    const id = triggerIdRef.current;
    if (!id) return;
    const btn = sceneRef.current?.querySelector<HTMLButtonElement>(`button[data-plant="${id}"]`);
    if (!btn) return;
    suppressFocusOpenRef.current = true;
    try {
      btn.focus({ preventScroll: true });
    } finally {
      suppressFocusOpenRef.current = false;
    }
  }, []);

  const closeBalloon = useCallback(
    (options?: { restoreFocus?: boolean }) => {
      clearCloseTimer();
      clearBlurTimer();
      clearEnterRaf();
      clearExitTimer();

      const shouldRestoreFocus = options?.restoreFocus ?? false;
      const hadOpen = openIdRef.current !== null;
      const wasPinned = pinnedIdRef.current !== null;

      openIdRef.current = null;
      pinnedIdRef.current = null;
      setOpenId(null);
      setPinnedId(null);

      if (hadOpen && (wasPinned || shouldRestoreFocus)) {
        playGardenPlantClose();
      }

      if (shouldRestoreFocus) {
        restoreFocusToTrigger();
      }

      if (!hadOpen) {
        flipRef.current = false;
        setRenderedId(null);
        setPhase("idle");
        setBalloonPos(null);
        setConnectorGeom(null);
        return;
      }

      const isVisiblyOpen = balloonRef.current?.dataset.state === "open";
      if (prefersReducedMotion() || !isVisiblyOpen) {
        flipRef.current = false;
        setRenderedId(null);
        setPhase("idle");
        setBalloonPos(null);
        setConnectorGeom(null);
        return;
      }

      if (balloonRef.current && sceneRef.current) {
        const bRect = balloonRef.current.getBoundingClientRect();
        const sRect = sceneRef.current.getBoundingClientRect();
        if (bRect.width > 0 && bRect.height > 0 && sRect.width > 0 && sRect.height > 0) {
          emitModalDissolve({
            left: bRect.left - sRect.left,
            top: bRect.top - sRect.top,
            width: bRect.width,
            height: bRect.height,
            flip: flipRef.current,
          });
        }
      }

      setPhase("exiting");
      const duration = isMobileRef.current ? EXIT_MOBILE_MS : EXIT_DESKTOP_MS;
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        flipRef.current = false;
        setRenderedId(null);
        setPhase("idle");
        setBalloonPos(null);
        setConnectorGeom(null);
      }, duration);
    },
    [
      clearBlurTimer,
      clearCloseTimer,
      clearEnterRaf,
      clearExitTimer,
      emitModalDissolve,
      restoreFocusToTrigger,
    ],
  );

  const scheduleHoverClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (!pinnedIdRef.current) {
        closeBalloon();
      }
    }, HOVER_CLOSE_DELAY_MS);
  }, [clearCloseTimer, closeBalloon]);

  const openBalloon = useCallback(
    (id: string, pin: boolean) => {
      clearCloseTimer();
      clearBlurTimer();
      clearExitTimer();
      clearEnterRaf();

      const wasOpen = openIdRef.current !== null;
      const isSwitching = openIdRef.current !== id;
      if (isSwitching) {
        flipRef.current = false;
      }

      openIdRef.current = id;
      triggerIdRef.current = id;
      setOpenId(id);
      setRenderedId(id);

      if (pin) {
        pinnedIdRef.current = id;
        setPinnedId(id);
        playGardenPlantOpen();
      }

      if (!wasOpen) {
        setPhase("measuring");
      } else {
        setPhase("open");
      }
    },
    [clearBlurTimer, clearCloseTimer, clearEnterRaf, clearExitTimer],
  );

  const layoutDesktopBalloon = useCallback((id: string, keepSide: boolean): boolean => {
    if (window.innerWidth <= GARDEN_MOBILE_BREAKPOINT_PX) {
      isMobileRef.current = true;
      setIsMobileLayout(true);
      setBalloonPos(null);
      setConnectorGeom(null);
      return false;
    }

    isMobileRef.current = false;
    setIsMobileLayout(false);

    const sceneEl = sceneRef.current;
    const balloonEl = balloonRef.current;
    const mkEl = sceneEl?.querySelector<HTMLElement>(`[data-plant-visual="${id}"] .marker`);
    if (!sceneEl || !balloonEl || !mkEl) return false;

    const d = parseFloat(mkEl.dataset.circle ?? "22") || 22;
    const r = d / 2;
    const sceneRect = sceneEl.getBoundingClientRect();
    const mkRect = mkEl.getBoundingClientRect();
    const cx = mkRect.left + mkRect.width / 2 - sceneRect.left;
    const cy = mkRect.top + mkRect.height / 2 - sceneRect.top;
    const bw = balloonEl.offsetWidth;
    const bh = balloonEl.offsetHeight;
    if (bw <= 0 || bh <= 0) return false;

    const gap = Math.max(26, r + 18);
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
    setConnectorGeom(buildConnectorGeom(cx, cy, r, left, left + bw, top, top + bh));
    return true;
  }, []);

  // Notify the PixiJS stage when the pointer hovers an interactive plant so foliage reacts organically.
  useEffect(() => {
    const nextPlantId = hoveredId && hoveredId !== "tablet" ? hoveredId : null;
    setHoveredPlant(nextPlantId);
  }, [hoveredId, setHoveredPlant]);

  useEffect(() => {
    return () => {
      setHoveredPlant(null);
    };
  }, [setHoveredPlant]);

  // Measure scene dimensions & responsive breakpoint.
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
      const bp = pickGardenBreakpoint(window.innerWidth);
      const mobile = window.innerWidth <= GARDEN_MOBILE_BREAKPOINT_PX;
      isMobileRef.current = mobile;
      setIsMobileLayout(mobile);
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
      clearBlurTimer();
      clearExitTimer();
      clearEnterRaf();
      disableGardenAudio();
    };
  }, [clearBlurTimer, clearCloseTimer, clearEnterRaf, clearExitTimer]);

  const openTablet = useCallback(
    (triggerEl: HTMLButtonElement | null) => {
      if (openIdRef.current) {
        closeBalloon({ restoreFocus: false });
      }
      tabletTriggerRef.current = triggerEl;
      const nextSeq = tabletNextSeqRef.current + 1;
      tabletNextSeqRef.current = nextSeq;
      tabletActiveSeqRef.current = nextSeq;
      playGardenPlantOpen();
      setTabletSession({ open: true, seq: nextSeq });
    },
    [closeBalloon],
  );

  const handleTabletClose = useCallback((closedSeq: number) => {
    // Ignore stale async `close` events from already-closed or superseded open sessions.
    if (closedSeq === 0 || tabletActiveSeqRef.current !== closedSeq) return;
    tabletActiveSeqRef.current = 0;
    playGardenPlantClose();
    setTabletSession((prev) => (prev.open && prev.seq === closedSeq ? { open: false, seq: prev.seq } : prev));
    const triggerEl = tabletTriggerRef.current;
    if (triggerEl && triggerEl.isConnected) {
      triggerEl.focus({ preventScroll: true });
    }
  }, []);

  // Auto-close any open plant modal (including click-pinned) when the garden section leaves the viewport,
  // and suppress synthetic scroll-induced pointerenter reopening until the user actually moves the pointer or clicks.
  useEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl || typeof IntersectionObserver === "undefined") return;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const prev = lastPointerPosRef.current;
      lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
      if (!suppressAutoHoverRef.current) return;
      if (prev && (Math.abs(e.clientX - prev.x) > 1 || Math.abs(e.clientY - prev.y) > 1)) {
        suppressAutoHoverRef.current = false;
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setViewportVisible(entry.isIntersecting);
        if (!entry.isIntersecting && openIdRef.current !== null) {
          suppressAutoHoverRef.current = true;
          setHoveredId(null);
          setFocusedId(null);
          const activeEl = document.activeElement;
          if (activeEl instanceof HTMLElement && sceneRef.current?.contains(activeEl)) {
            activeEl.blur();
          }
          closeBalloon({ restoreFocus: false });
        }
      },
      { threshold: 0 },
    );

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    observer.observe(sectionEl);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      observer.disconnect();
    };
  }, [closeBalloon, setViewportVisible]);

  // Global keyboard (Escape + mobile focus trap) and outside click handlers.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!openIdRef.current) return;

      if (e.key === "Escape") {
        e.preventDefault();
        closeBalloon({ restoreFocus: true });
        return;
      }

      if (e.key === "Tab" && isMobileRef.current && balloonRef.current) {
        const focusables = balloonRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (e.shiftKey) {
          if (document.activeElement === first || !balloonRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !balloonRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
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

  // Single synchronous layout pass for positioning + connector (eliminates (0,0) flash & double rAF).
  useLayoutEffect(() => {
    if (!openId) return;

    if (balloonBodyRef.current) {
      balloonBodyRef.current.scrollTop = 0;
    }

    if (!isMobileRef.current) {
      layoutDesktopBalloon(openId, false);
    } else {
      setBalloonPos(null);
      setConnectorGeom(null);
    }

    if (phase === "measuring") {
      clearEnterRaf();
      enterRafRef.current = requestAnimationFrame(() => {
        enterRafRef.current = null;
        setPhase("open");
      });
    }
  }, [openId, phase, layoutDesktopBalloon, clearEnterRaf]);

  // Reposition desktop balloon on scene resize, vertical viewport resize, and scroll.
  useEffect(() => {
    if (!openId || isMobileLayout) return;

    let rafId: number | null = null;
    const scheduleReposition = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (openIdRef.current && !isMobileRef.current) {
          layoutDesktopBalloon(openIdRef.current, true);
        }
      });
    };

    scheduleReposition();
    window.addEventListener("scroll", scheduleReposition, { passive: true });
    window.addEventListener("resize", scheduleReposition, { passive: true });
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleReposition);
      window.removeEventListener("resize", scheduleReposition);
    };
  }, [openId, isMobileLayout, sceneSize, layoutDesktopBalloon]);

  // Lock body scroll and move initial focus into dialog on mobile.
  useEffect(() => {
    if (!openId || !isMobileLayout) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [openId, isMobileLayout]);

  const computedLayout = useMemo(
    () => (sceneSize ? computeGardenLayout(sceneSize, shelfAspect, isMobileLayout) : null),
    [sceneSize, shelfAspect, isMobileLayout],
  );
  const shelfWidthPct = `${GARDEN_SHELF_LAYOUT.SHELF_W * 100}%`;
  const shelfLeftPct = `${GARDEN_SHELF_LAYOUT.SHELF_L * 100}%`;
  const shelfTop1 = computedLayout ? computedLayout.shelf1.top : 0;
  const shelfTop2 = computedLayout ? computedLayout.shelf2.top : 0;

  const activeMeta = renderedId ? plants[renderedId] : undefined;
  const balloonDesktopShift = balloonPos?.flip ? "6px" : "-6px";
  const balloonDesktopOriginX = balloonPos?.flip ? "100%" : "0%";
  const balloonDesktopExitX = balloonPos?.flip ? "8px" : "-8px";

  return (
    <section id="inicio" ref={sectionRef}>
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
          {/* Precomputed alpha-channel SVG clipPath definitions for exact plant hitboxes */}
          <svg
            aria-hidden="true"
            width={0}
            height={0}
            className="pointer-events-none absolute h-0 w-0 overflow-hidden"
          >
            <defs>
              {GARDEN_ITEMS.map((item) => {
                if (item.decorative) return null;
                const hitbox = GARDEN_PLANT_HITBOXES[item.id];
                if (!hitbox) return null;
                return (
                  <clipPath
                    key={item.id}
                    id={`${uid}-hit-${item.id}`}
                    clipPathUnits="objectBoundingBox"
                  >
                    <path d={hitbox.path} clipRule="evenodd" />
                  </clipPath>
                );
              })}
            </defs>
          </svg>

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
            className={`glass pointer-events-none absolute z-[1] block h-auto select-none transition-opacity duration-200 ${
              sceneSize && !canvasReady ? "opacity-100" : "opacity-0"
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
            className={`glass pointer-events-none absolute z-[1] block h-auto select-none transition-opacity duration-200 ${
              sceneSize && !canvasReady ? "opacity-100" : "opacity-0"
            }`}
            style={{
              left: shelfLeftPct,
              width: shelfWidthPct,
              top: `${shelfTop2}px`,
            }}
          />

          {computedLayout && (
            <GardenCanvasErrorBoundary
              resetKey={animationsStatus === "failed" ? 1 : 0}
              onError={(error) => notifyCanvasError(error.message)}
            >
              <GardenPixiLayer
                layout={computedLayout}
                canvasReady={canvasReady}
                registerHost={registerHost}
                unregisterHost={unregisterHost}
                syncLayout={syncLayout}
              />
            </GardenCanvasErrorBoundary>
          )}

          {GARDEN_ITEMS.map((item) => {
            if (isMobileLayout && item.hideOnMobile) return null;
            const computed = computedLayout?.itemsById[item.id];
            const imgWidth = computed?.imgW;
            const itemStyle: CSSProperties | undefined = computed
              ? {
                  left: `${computed.btnLeft}px`,
                  top: `${computed.btnTop}px`,
                  width: `${computed.imgW}px`,
                  height: `${computed.imgH}px`,
                }
              : undefined;
            const markerData = computed?.markerData;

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
                  <Image
                    src={item.img}
                    alt=""
                    width={1000}
                    height={Math.round(1000 / item.ar)}
                    draggable={false}
                    className={`plant-img pointer-events-none absolute inset-0 block h-auto w-full select-none transition-opacity duration-200 ${
                      canvasReady ? "opacity-0" : "opacity-100"
                    }`}
                    style={imgWidth ? { width: `${imgWidth}px`, height: "auto" } : undefined}
                  />
                </div>
              );
            }

            if (item.kind === "tablet") {
              const isTabletHovered = hoveredId === item.id;
              const isTabletFocused = focusedId === item.id;
              const isTabletElevated = tabletOpen || isTabletHovered || isTabletFocused;
              const hitbox = GARDEN_PLANT_HITBOXES[item.id];
              const tabletButtonStyle: CSSProperties | undefined = itemStyle
                ? {
                    ...itemStyle,
                    clipPath: hitbox ? `url(#${uid}-hit-${item.id})` : undefined,
                  }
                : undefined;

              return (
                <div key={item.id} className="contents">
                  <div
                    aria-hidden="true"
                    data-tablet-visual="true"
                    className={`tablet-visual pointer-events-none absolute block ${
                      tabletOpen
                        ? "is-active z-[4]"
                        : isTabletHovered || isTabletFocused
                          ? "is-hovered z-[3]"
                          : "z-[2]"
                    } ${sceneSize ? "opacity-100" : "opacity-0"} ${
                      isTabletFocused ? "rounded-md outline-2 outline-offset-4 outline-focus" : ""
                    }`}
                    style={itemStyle}
                  >
                    <div
                      className={`pointer-events-none relative h-full w-full transition-transform duration-150 ease-out ${
                        isTabletElevated ? "-translate-y-0.5" : ""
                      }`}
                    >
                      <Image
                        src={item.img}
                        alt=""
                        width={1024}
                        height={683}
                        draggable={false}
                        className={`plant-img pointer-events-none absolute inset-0 block h-auto w-full select-none transition-opacity duration-200 ${
                          canvasReady ? "opacity-0" : "opacity-100"
                        }`}
                        style={imgWidth ? { width: `${imgWidth}px`, height: "auto" } : undefined}
                      />
                      <span
                        data-testid="tablet-screen-glow"
                        className="tablet-screen-glow pointer-events-none absolute rounded-[2px]"
                        style={{
                          left: "20.8%",
                          top: "13.6%",
                          width: "58.2%",
                          height: "53%",
                        }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    data-garden-tablet="true"
                    aria-label={tabletLabels.triggerLabel}
                    aria-haspopup="dialog"
                    aria-expanded={tabletOpen}
                    onClick={(e) => openTablet(e.currentTarget)}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== "mouse") return;
                      setHoveredId(item.id);
                      if (!isMobileRef.current) {
                        playGardenPlantHover();
                      }
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== "mouse") return;
                      setHoveredId((prev) => (prev === item.id ? null : prev));
                    }}
                    onFocus={(e) => {
                      if (e.currentTarget.matches(":focus-visible")) {
                        setFocusedId(item.id);
                      }
                    }}
                    onBlur={() => {
                      setFocusedId((prev) => (prev === item.id ? null : prev));
                    }}
                    className={`garden-tablet absolute m-0 block cursor-pointer border-0 bg-transparent p-0 outline-none ${
                      tabletOpen ? "z-[6]" : isTabletHovered ? "z-[5]" : "z-[4]"
                    } ${sceneSize ? "opacity-100" : "opacity-0"}`}
                    style={tabletButtonStyle}
                  />
                </div>
              );
            }

            const isActive = openId === item.id;
            const isHovered = hoveredId === item.id;
            const isFocused = focusedId === item.id;
            const isElevated = isActive || isHovered || isFocused;
            const hitbox = GARDEN_PLANT_HITBOXES[item.id];
            const meta = plants[item.id];
            const label = meta ? `${meta.name} — ${meta.subtitle}` : item.id;

            const buttonStyle: CSSProperties | undefined = itemStyle
              ? {
                  ...itemStyle,
                  clipPath: hitbox ? `url(#${uid}-hit-${item.id})` : undefined,
                }
              : undefined;

            return (
              <div key={item.id} className="contents">
                {/* Visual layer: never clipped by the hitbox mask; marker moves together with the plant */}
                <div
                  aria-hidden="true"
                  data-plant-visual={item.id}
                  className={`plant-visual pointer-events-none absolute block ${
                    isActive ? "is-active z-[4]" : isHovered || isFocused ? "is-hovered z-[3]" : "z-[2]"
                  } ${sceneSize ? "opacity-100" : "opacity-0"} ${
                    isFocused ? "rounded-md outline-2 outline-offset-4 outline-focus" : ""
                  }`}
                  style={itemStyle}
                >
                  <div
                    className={`pointer-events-none relative h-full w-full transition-transform duration-150 ease-out ${
                      isElevated ? "-translate-y-0.5" : ""
                    }`}
                  >
                    <Image
                      src={item.img}
                      alt=""
                      width={1000}
                      height={Math.round(1000 / item.ar)}
                      draggable={false}
                      className={`plant-img pointer-events-none absolute inset-0 block h-auto w-full select-none transition-opacity duration-200 ${
                        canvasReady ? "opacity-0" : "opacity-100"
                      }`}
                      style={imgWidth ? { width: `${imgWidth}px`, height: "auto" } : undefined}
                    />
                    {markerData && (
                      <span
                        data-circle={markerData.d}
                        className={`garden-marker marker pointer-events-none absolute z-[3] overflow-visible transition-opacity duration-150 ease-out ${
                          isElevated ? "opacity-100" : "opacity-0"
                        }`}
                        style={{
                          width: `${markerData.d}px`,
                          height: `${markerData.d}px`,
                          left: `${markerData.left}px`,
                          top: `${markerData.top}px`,
                        }}
                      >
                        <span className="pointer-events-none absolute inset-0 overflow-hidden">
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
                      </span>
                    )}
                  </div>
                </div>

                {/* Interactive alpha-masked hitbox button: stays geometrically stable during animations */}
                <button
                  type="button"
                  data-plant={item.id}
                  aria-label={label}
                  aria-expanded={isActive}
                  aria-controls={isActive ? balloonId : undefined}
                  onClick={() => {
                    suppressAutoHoverRef.current = false;
                    if (pinnedIdRef.current === item.id) {
                      closeBalloon();
                    } else {
                      openBalloon(item.id, true);
                    }
                  }}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== "mouse") return;
                    if (suppressAutoHoverRef.current) return;
                    setHoveredId(item.id);
                    if (isMobileRef.current) return;
                    playGardenPlantHover();
                    if (pinnedIdRef.current) return;
                    openBalloon(item.id, false);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType !== "mouse") return;
                    setHoveredId((prev) => (prev === item.id ? null : prev));
                    if (isMobileRef.current || pinnedIdRef.current) return;
                    scheduleHoverClose();
                  }}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) {
                      setFocusedId(item.id);
                    }
                    if (
                      suppressFocusOpenRef.current ||
                      isMobileRef.current ||
                      pinnedIdRef.current
                    ) {
                      return;
                    }
                    openBalloon(item.id, false);
                  }}
                  onBlur={() => {
                    setFocusedId((prev) => (prev === item.id ? null : prev));
                    if (pinnedIdRef.current) return;
                    clearBlurTimer();
                    blurTimerRef.current = window.setTimeout(() => {
                      blurTimerRef.current = null;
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
                  className={`plant absolute m-0 block cursor-pointer border-0 bg-transparent p-0 outline-none ${
                    isActive ? "active z-[6]" : isHovered ? "z-[5]" : "z-[4]"
                  } ${sceneSize ? "opacity-100" : "opacity-0"}`}
                  style={buttonStyle}
                />
              </div>
            );
          })}

          {renderedId && isMobileLayout && (
            <div
              data-state={phase}
              className="balloon-backdrop fixed inset-0 z-[48] bg-scrim backdrop-blur-[2px]"
              onClick={() => closeBalloon({ restoreFocus: true })}
            />
          )}

          {renderedId && activeMeta && (
            <div
              ref={balloonRef}
              id={balloonId}
              role="dialog"
              aria-modal={isMobileLayout ? "true" : "false"}
              aria-label={`${activeMeta.name} — ${activeMeta.subtitle}`}
              data-state={phase}
              data-pinned={pinnedId === renderedId ? "true" : "false"}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse" && !isMobileRef.current) {
                  clearCloseTimer();
                }
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse" && !isMobileRef.current && !pinnedIdRef.current) {
                  scheduleHoverClose();
                }
              }}
              className={
                isMobileLayout
                  ? "balloon balloon-mobile is-mobile fixed inset-x-3.5 bottom-[max(0.875rem,env(safe-area-inset-bottom))] top-auto z-50 flex max-h-[calc(100dvh-84px)] w-auto max-w-none cursor-default flex-col overflow-hidden rounded-[14px] border border-line-strong bg-bg text-ink shadow-xl"
                  : "balloon balloon-desktop absolute z-[19] flex max-h-[min(520px,calc(100vh-96px))] w-[min(460px,calc(100vw-48px))] cursor-default flex-col overflow-hidden rounded-xl border border-line-strong bg-bg text-ink shadow-xl"
              }
              style={
                !isMobileLayout && balloonPos
                  ? ({
                      left: `${balloonPos.left}px`,
                      top: `${balloonPos.top}px`,
                      "--balloon-shift-x": balloonDesktopShift,
                      "--balloon-origin-x": balloonDesktopOriginX,
                      "--balloon-exit-x": balloonDesktopExitX,
                    } as CSSProperties)
                  : undefined
              }
            >
              <div
                ref={balloonBodyRef}
                className="garden-balloon-body balloon-body min-h-0 flex-1 overflow-y-auto overscroll-contain"
              >
                <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-bg-blur px-[18px] pt-4 pb-[13px] backdrop-blur-md">
                  <div className="min-w-0">
                    <h2
                      id={balloonTitleId}
                      className="m-0 text-[18px] leading-[1.2] font-[650] tracking-[-0.015em] text-ink"
                    >
                      {activeMeta.name}
                    </h2>
                    <div className="mt-1 text-[12.5px] leading-[1.35] font-medium text-accent-text">
                      {activeMeta.subtitle}
                    </div>
                  </div>
                  <button
                    ref={closeBtnRef}
                    type="button"
                    aria-label={closeBalloonLabel}
                    onClick={() => closeBalloon({ restoreFocus: true })}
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

          {renderedId && !isMobileLayout && balloonPos && connectorGeom && (
            <svg
              data-state={phase}
              className="connector garden-connector pointer-events-none absolute z-[18] overflow-visible"
              aria-hidden="true"
              width={connectorGeom.width}
              height={connectorGeom.height}
              viewBox={`0 0 ${connectorGeom.width} ${connectorGeom.height}`}
              style={{ left: `${connectorGeom.left}px`, top: `${connectorGeom.top}px` }}
            >
              <path
                className="connector-path fill-none stroke-surface"
                strokeWidth={1}
                strokeLinecap="round"
                strokeLinejoin="round"
                d={connectorGeom.pathData}
              />
              <circle
                className="connector-dot fill-surface"
                r={2}
                cx={connectorGeom.dotX}
                cy={connectorGeom.dotY}
              />
            </svg>
          )}
        </div>

        {/* Discreet mobile trigger below the garden (<= 720px) */}
        <div className="mt-4 flex justify-center min-[721px]:hidden">
          <button
            type="button"
            data-testid="garden-tablet-mobile-cta"
            aria-haspopup="dialog"
            aria-expanded={tabletOpen}
            onClick={(e) => openTablet(e.currentTarget)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-line-strong bg-surface px-4 font-mono text-[13px] font-medium text-ink transition-colors hover:border-accent-line hover:text-accent-text"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-none text-accent-text"
            >
              <rect x="4" y="2.5" width="16" height="19" rx="2.5" />
              <line x1="10" y1="18" x2="14" y2="18" />
            </svg>
            <span>{tabletLabels.mobileCta}</span>
          </button>
        </div>
      </div>

      <ResumeTabletDialog
        open={tabletSession.open}
        openSeq={tabletSession.seq}
        onClose={handleTabletClose}
        data={resume}
        labels={tabletLabels}
      />
    </section>
  );
}
