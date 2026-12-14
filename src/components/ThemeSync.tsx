"use client";

import { useLayoutEffect } from "react";
import { DARK_MODE_ENABLED, THEME_KEY } from "./ThemeScript";

/**
 * The <html> element lives in the per-locale layout, so switching language replaces it
 * and the inline ThemeScript (which only runs on a full page load) does not run again.
 * Enforces light mode while DARK_MODE_ENABLED is false; otherwise restores saved choice.
 */
export function ThemeSync() {
  useLayoutEffect(() => {
    let theme: string | null = "light";
    if (DARK_MODE_ENABLED) {
      try {
        theme = localStorage.getItem(THEME_KEY);
      } catch {
        // Storage can be blocked; fall back to light.
      }
      if (theme !== "light" && theme !== "dark") {
        theme = "light";
      }
    }
    const root = document.documentElement;
    if (root.dataset.theme !== theme) root.dataset.theme = theme;
  });
  return null;
}
