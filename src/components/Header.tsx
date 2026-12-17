"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { Locale } from "@/content/types";
import { disableGardenAudio, useGardenAudio } from "@/lib/audio/controller";
import {
  leaveGardenHome,
  useGardenAnimations,
  type AnimationStatus,
} from "@/lib/garden/animation-controller";
import { DARK_MODE_ENABLED, THEME_KEY } from "./ThemeScript";

/** Theme toggle stays hidden; procedural garden audio and adaptive animations are enabled on the Home page. */
const SHOW_THEME_TOGGLE = DARK_MODE_ENABLED;
const SHOW_AUDIO_TOGGLE = true;
const SHOW_ANIMATIONS_TOGGLE = true;

export type NavItem = { key: string; label: string; href: string };

export type HeaderLabels = {
  theme: string;
  menu: string;
  lang: string;
  audioEnable: string;
  audioDisable: string;
  animationsEnable: string;
  animationsDisable: string;
  animationsLoading: string;
  animationsFailed: string;
};

type Props = {
  locale: Locale;
  nav: NavItem[];
  labels: HeaderLabels;
};

const otherLocale = (locale: Locale): Locale => (locale === "en" ? "pt-br" : "en");

function toggleTheme() {
  const root = document.documentElement;
  const next = root.dataset.theme === "light" ? "dark" : "light";
  root.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage can be blocked; the theme still applies for this page view.
  }
}

/** The one theme control. Rendered twice (header, and inside the mobile menu under 375px); CSS shows one. */
function ThemeButton({ label, className = "" }: { label: string; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={toggleTheme}
      className={`flex size-11 items-center justify-center rounded-full border border-line-strong ${className}`}
    >
      <span className="size-3.5 rounded-full border-[1.5px] border-ink bg-[linear-gradient(90deg,var(--ink)_50%,transparent_50%)]" />
    </button>
  );
}

function AnimationsControl({
  status,
  labels,
  onToggle,
  className = "",
}: {
  status: AnimationStatus;
  labels: {
    enable: string;
    disable: string;
    loading: string;
    failed: string;
  };
  onToggle: () => void;
  className?: string;
}) {
  const isLoading = status === "loading";
  const isOn = status === "on";
  const isFailed = status === "failed";

  const label = isLoading
    ? labels.loading
    : isOn
      ? labels.disable
      : isFailed
        ? labels.failed
        : labels.enable;

  const toneClass = isOn
    ? "border-accent-text bg-accent/35 text-ink hover:bg-accent/50"
    : isLoading
      ? "border-accent-text/60 bg-accent/15 text-accent-text"
      : isFailed
        ? "border-error/60 bg-error/10 text-error"
        : "border-line-strong bg-transparent text-muted hover:border-ink/40 hover:text-ink";

  return (
    <button
      type="button"
      data-testid="animations-toggle"
      data-animation-state={status}
      aria-pressed={isOn}
      aria-busy={isLoading || undefined}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={`relative size-11 min-h-11 cursor-pointer items-center justify-center rounded-full border transition-colors ${toneClass} ${className}`}
    >
      {isLoading ? (
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinecap="round"
          aria-hidden="true"
          className="animate-spin text-accent-text"
        >
          <circle cx="12" cy="12" r="9" className="opacity-25" />
          <path d="M21 12a9 9 0 0 0-9-9" />
        </svg>
      ) : isOn ? (
        <>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path
              d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"
              fill="currentColor"
              fillOpacity="0.22"
            />
            <path
              d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"
              className="text-accent-text"
              fill="currentColor"
            />
          </svg>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent-text"
          />
        </>
      ) : (
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" className="opacity-70" />
          <line x1="4" y1="20" x2="20" y2="4" />
        </svg>
      )}
    </button>
  );
}

function AudioControl({
  audioOn,
  loading,
  volume,
  label,
  onToggle,
  onVolumeChange,
  placement = "popover",
  className = "",
}: {
  audioOn: boolean;
  loading: boolean;
  volume: number;
  label: string;
  onToggle: () => void;
  onVolumeChange: (next: number) => void;
  placement?: "popover" | "inline";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const lastPointerTypeRef = useRef<string>("mouse");
  const suppressFocusOpenRef = useRef(false);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, 220);
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!open) return;
    const onDocPointerDown = (e: PointerEvent) => {
      const wrap = wrapRef.current;
      if (wrap && e.target instanceof Node && !wrap.contains(e.target)) {
        clearCloseTimer();
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearCloseTimer();
        setOpen(false);
        suppressFocusOpenRef.current = true;
        btnRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, clearCloseTimer]);

  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  const sliderStyle = { "--vol": `${volume}%` } as CSSProperties;

  const sliderPill = (
    <div
      data-testid="audio-volume-popover"
      className={
        placement === "popover"
          ? "animate-menu-in absolute top-[calc(100%+8px)] right-0 z-30 flex h-11 items-center gap-2.5 rounded-full border border-line-strong bg-bg-blur px-3.5 shadow-lg backdrop-blur-md"
          : "animate-menu-in flex h-11 items-center gap-2.5 rounded-full border border-line-strong bg-surface px-3.5"
      }
    >
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={volume}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={volume}
        aria-valuetext={`${volume}%`}
        onChange={(e) => onVolumeChange(Number(e.currentTarget.value))}
        style={sliderStyle}
        className="audio-slider w-[92px]"
      />
      <span
        data-testid="audio-volume-value"
        className="w-[3.4ch] select-none text-right font-mono text-xs tabular-nums text-muted"
      >
        {volume}%
      </span>
    </div>
  );

  return (
    <div
      ref={wrapRef}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        clearCloseTimer();
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        scheduleClose();
      }}
      onFocus={() => {
        if (suppressFocusOpenRef.current) {
          suppressFocusOpenRef.current = false;
          return;
        }
        clearCloseTimer();
        setOpen(true);
      }}
      onBlur={(e) => {
        const wrap = wrapRef.current;
        if (wrap && e.relatedTarget instanceof Node && wrap.contains(e.relatedTarget)) {
          return;
        }
        clearCloseTimer();
        setOpen(false);
      }}
      className={`relative items-center gap-2 ${className}`}
    >
      <button
        ref={btnRef}
        type="button"
        aria-pressed={audioOn}
        aria-busy={loading || undefined}
        aria-label={label}
        title={label}
        onPointerDown={(e) => {
          lastPointerTypeRef.current = e.pointerType;
        }}
        onClick={() => {
          const willEnable = !audioOn && !loading;
          onToggle();
          if (lastPointerTypeRef.current !== "mouse") {
            setOpen(willEnable);
          }
        }}
        className={`flex size-11 cursor-pointer items-center justify-center rounded-full border transition-colors hover:text-ink ${
          audioOn ? "border-accent-line text-ink" : "border-line-strong text-muted"
        }`}
      >
        {loading ? (
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
            className="animate-spin text-accent-text"
          >
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
        ) : audioOn ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        )}
      </button>
      {open && sliderPill}
    </div>
  );
}

export function Header({ locale, nav, labels }: Props) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [menuOpen, setMenuOpen] = useState(false);
  const {
    enabled: audioOn,
    initializing: audioLoading,
    volume: audioVolume,
    toggle: toggleAudio,
    setVolume: setAudioVolume,
  } = useGardenAudio();
  const {
    status: animationsStatus,
    liveAnnouncement: animationsAnnouncement,
    toggle: toggleAnimations,
  } = useGardenAnimations();
  const navRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const targetRef = useRef<HTMLAnchorElement | null>(null);
  const hasMountedRef = useRef(false);

  const isHome = pathname === `/${locale}/` || pathname === `/${locale}`;
  const showAnimationsToggle = SHOW_ANIMATIONS_TOGGLE && isHome;
  const showAudioToggle = SHOW_AUDIO_TOGGLE && isHome;

  const isActive = (href: string) =>
    href === `/${locale}/` ? pathname === href : pathname.startsWith(href);

  const moveIndicator = useCallback((item: HTMLElement | null, animate: boolean) => {
    const navEl = navRef.current;
    const indicator = indicatorRef.current;
    if (!navEl || !indicator || !item) return;

    const cs = getComputedStyle(item);
    const pl = parseFloat(cs.paddingLeft) || 0;
    const pr = parseFloat(cs.paddingRight) || 0;
    const navRect = navEl.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const w = Math.max(0, itemRect.width - pl - pr);
    if (w <= 0) return;
    const x = itemRect.left - navRect.left + navEl.scrollLeft + pl;

    if (!animate) {
      indicator.classList.remove("is-animated");
      indicator.style.width = `${w}px`;
      indicator.style.transform = `translateX(${x}px)`;
      indicator.classList.add("is-ready");
      requestAnimationFrame(() => {
        indicatorRef.current?.classList.add("is-animated");
      });
      return;
    }

    indicator.classList.add("is-ready", "is-animated");
    indicator.style.width = `${w}px`;
    indicator.style.transform = `translateX(${x}px)`;
  }, []);

  const syncIndicator = useCallback(
    (animate: boolean) => {
      const navEl = navRef.current;
      if (!navEl) return;
      const target =
        targetRef.current ??
        navEl.querySelector<HTMLAnchorElement>('a[aria-current="page"]') ??
        navEl.querySelector<HTMLAnchorElement>("a");
      moveIndicator(target, animate);
    },
    [moveIndicator],
  );

  useEffect(() => {
    targetRef.current = null;
    syncIndicator(hasMountedRef.current);
    hasMountedRef.current = true;
  }, [pathname, locale, syncIndicator]);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;

    let rafId: number | null = null;
    const scheduleSync = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncIndicator(false);
      });
    };

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleSync) : null;
    observer?.observe(navEl);

    let active = true;
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) syncIndicator(false);
      });
    }

    return () => {
      active = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [syncIndicator]);

  useEffect(() => {
    if (!isHome) {
      disableGardenAudio();
      leaveGardenHome();
    }
  }, [isHome]);

  const audioLabel = audioOn ? labels.audioDisable : labels.audioEnable;
  const animationsLabels = {
    enable: labels.animationsEnable,
    disable: labels.animationsDisable,
    loading: labels.animationsLoading,
    failed: labels.animationsFailed,
  };

  // Same page in the other language. Outside a locale (the static 404 before hydration), the other language's home.
  const switchHref = (target: Locale) =>
    pathname.startsWith(`/${locale}/`) ? pathname.replace(`/${locale}/`, `/${target}/`) : `/${target}/`;
  const langs: { code: Locale; label: string; htmlLang: string }[] = [
    { code: "en", label: "EN", htmlLang: "en" },
    { code: "pt-br", label: "PT", htmlLang: "pt-BR" },
  ];

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg-blur backdrop-blur-md">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 max-[376px]:gap-3 min-[860px]:grid min-[860px]:grid-cols-[1fr_auto_1fr] px-[clamp(20px,4vw,48px)] py-2.5">
        <Link href={`/${locale}/`} className="flex min-h-11 items-center font-mono text-[15px] font-medium min-[860px]:justify-self-start">
          <span className="text-accent">~/</span>caio.barilli
        </Link>

        <nav
          ref={navRef}
          aria-label="Main"
          onMouseLeave={() => {
            const navEl = navRef.current;
            const focused = document.activeElement;
            if (navEl && focused instanceof HTMLAnchorElement && navEl.contains(focused)) {
              targetRef.current = focused;
              moveIndicator(focused, true);
            } else {
              targetRef.current = null;
              syncIndicator(true);
            }
          }}
          onBlur={(e) => {
            const navEl = navRef.current;
            if (navEl && e.relatedTarget instanceof Node && navEl.contains(e.relatedTarget)) {
              return;
            }
            targetRef.current = null;
            syncIndicator(true);
          }}
          className="relative hidden items-center gap-1.5 min-[860px]:flex min-[860px]:justify-self-center"
        >
          {nav.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onMouseEnter={(e) => {
                  targetRef.current = e.currentTarget;
                  moveIndicator(e.currentTarget, true);
                }}
                onFocus={(e) => {
                  targetRef.current = e.currentTarget;
                  moveIndicator(e.currentTarget, true);
                }}
                className={
                  active
                    ? "relative inline-flex items-center px-3.5 py-2 text-sm font-medium leading-[1.2] text-ink transition-colors"
                    : "relative inline-flex items-center px-3.5 py-2 text-sm font-medium leading-[1.2] text-muted transition-colors hover:text-ink"
                }
              >
                {item.label}
              </Link>
            );
          })}
          <span
            ref={indicatorRef}
            aria-hidden="true"
            data-testid="nav-indicator"
            className="nav-indicator pointer-events-none absolute bottom-0.5 left-0 h-0.5 w-0 bg-accent"
          />
        </nav>

        <div className="flex items-center gap-2 min-[860px]:justify-self-end">
          <div role="group" aria-label={labels.lang} className="flex rounded-full border border-line-strong font-mono text-xs font-medium">
            {langs.map((l) =>
              l.code === locale ? (
                <span key={l.code} lang={l.htmlLang} aria-current="true" className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-ink px-3 text-bg">
                  {l.label}
                </span>
              ) : (
                <Link key={l.code} lang={l.htmlLang} hrefLang={l.htmlLang} href={switchHref(otherLocale(locale))} className="flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-muted hover:text-ink">
                  {l.label}
                </Link>
              ),
            )}
          </div>

          {/* Under 360px there is no room for it here: it moves into the mobile menu. */}
          {SHOW_THEME_TOGGLE && <ThemeButton label={labels.theme} className="max-[374px]:hidden" />}
          {showAnimationsToggle && (
            <AnimationsControl
              status={animationsStatus}
              labels={animationsLabels}
              onToggle={toggleAnimations}
              className="max-[479px]:hidden min-[480px]:flex"
            />
          )}
          {showAudioToggle && (
            <AudioControl
              audioOn={audioOn}
              loading={audioLoading}
              volume={audioVolume}
              label={audioLabel}
              onToggle={toggleAudio}
              onVolumeChange={setAudioVolume}
              placement="popover"
              className="max-[479px]:hidden min-[480px]:flex"
            />
          )}

          <button
            type="button"
            aria-label={labels.menu}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((open) => !open)}
            className="flex size-11 flex-col items-center justify-center gap-[5px] rounded-full bg-ink min-[860px]:hidden"
          >
            <span className="h-[1.5px] w-4 bg-bg" />
            <span className="h-[1.5px] w-4 bg-bg" />
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav id="mobile-nav" aria-label="Main" className="flex flex-col border-t border-line px-[clamp(20px,4vw,48px)] pt-2 pb-5 min-[860px]:hidden">
          {nav.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
                className="flex min-h-13 items-center justify-between border-b border-line text-xl font-semibold tracking-tight"
              >
                {item.label}
                <span className="font-mono text-[13px] font-medium text-accent-text">{active ? "●" : ""}</span>
              </Link>
            );
          })}
          {(SHOW_THEME_TOGGLE || showAnimationsToggle || showAudioToggle) && (
            <div className="flex flex-wrap items-center gap-3 pt-4 min-[480px]:hidden">
              {SHOW_THEME_TOGGLE && <ThemeButton label={labels.theme} className="min-[375px]:hidden" />}
              {showAnimationsToggle && (
                <AnimationsControl
                  status={animationsStatus}
                  labels={animationsLabels}
                  onToggle={toggleAnimations}
                  className="flex"
                />
              )}
              {showAudioToggle && (
                <AudioControl
                  audioOn={audioOn}
                  loading={audioLoading}
                  volume={audioVolume}
                  label={audioLabel}
                  onToggle={toggleAudio}
                  onVolumeChange={setAudioVolume}
                  placement="inline"
                  className="flex"
                />
              )}
            </div>
          )}
        </nav>
      )}
      {showAnimationsToggle && (
        <span aria-live="polite" className="sr-only">
          {animationsAnnouncement}
        </span>
      )}
    </header>
  );
}
