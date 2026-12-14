"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "@/content/types";
import { DARK_MODE_ENABLED, THEME_KEY } from "./ThemeScript";

/** Temporarily hidden in the header while preserving implementations for future reactivation. */
const SHOW_THEME_TOGGLE = DARK_MODE_ENABLED;
const SHOW_AUDIO_TOGGLE = false;

export type NavItem = { key: string; label: string; href: string };

type Props = {
  locale: Locale;
  nav: NavItem[];
  labels: { theme: string; menu: string; lang: string; audioEnable: string; audioDisable: string };
};

type AudioRig = {
  ctx: AudioContext;
  master: GainNode;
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

function AudioButton({
  audioOn,
  label,
  onToggle,
  className = "",
}: {
  audioOn: boolean;
  label: string;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={audioOn}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={`size-11 items-center justify-center rounded-full border border-line-strong text-muted transition-colors hover:text-ink ${
        audioOn ? "text-ink" : ""
      } ${className}`}
    >
      {audioOn ? (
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
  );
}

export function Header({ locale, nav, labels }: Props) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [menuOpen, setMenuOpen] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const audioRef = useRef<AudioRig | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const targetRef = useRef<HTMLAnchorElement | null>(null);
  const hasMountedRef = useRef(false);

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
    return () => {
      const rig = audioRef.current;
      audioRef.current = null;
      if (rig) {
        rig.ctx.close().catch(() => {});
      }
    };
  }, []);

  const toggleAudio = useCallback(() => {
    setAudioOn((prev) => {
      const next = !prev;
      let rig = audioRef.current;
      if (!rig) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return next;
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        [110, 164.81].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.value = freq;
          const gain = ctx.createGain();
          gain.gain.value = i === 0 ? 0.6 : 0.35;
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 0.07 + i * 0.05;
          const lfoGain = ctx.createGain();
          lfoGain.gain.value = 0.25;
          lfo.connect(lfoGain);
          lfoGain.connect(gain.gain);
          osc.connect(gain);
          gain.connect(master);
          osc.start();
          lfo.start();
        });
        rig = { ctx, master };
        audioRef.current = rig;
      }
      if (rig.ctx.state === "suspended") {
        rig.ctx.resume().catch(() => {});
      }
      const now = rig.ctx.currentTime;
      rig.master.gain.cancelScheduledValues(now);
      rig.master.gain.linearRampToValueAtTime(next ? 0.02 : 0, now + (next ? 1.2 : 0.5));
      return next;
    });
  }, []);

  const audioLabel = audioOn ? labels.audioDisable : labels.audioEnable;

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
          <span className="text-accent-text">~/</span>caio.barilli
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
            className="nav-indicator pointer-events-none absolute bottom-0.5 left-0 h-0.5 w-0 bg-accent-text"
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
          {SHOW_AUDIO_TOGGLE && (
            <AudioButton
              audioOn={audioOn}
              label={audioLabel}
              onToggle={toggleAudio}
              className="max-[419px]:hidden min-[420px]:flex"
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
          {(SHOW_THEME_TOGGLE || SHOW_AUDIO_TOGGLE) && (
            <div className="flex items-center gap-3 pt-4 min-[420px]:hidden">
              {SHOW_THEME_TOGGLE && <ThemeButton label={labels.theme} className="min-[375px]:hidden" />}
              {SHOW_AUDIO_TOGGLE && <AudioButton audioOn={audioOn} label={audioLabel} onToggle={toggleAudio} className="flex" />}
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
