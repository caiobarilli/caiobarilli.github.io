"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_GARDEN_VOLUME,
  GardenAudioEngine,
  type AudioStatus,
} from "./engine";

export const AUDIO_VOLUME_KEY = "cb-garden-volume";

let sharedEngine: GardenAudioEngine | null = null;
let lifecycleBound = false;
let volumeHydrated = false;

function readStoredVolume(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUDIO_VOLUME_KEY);
    if (raw === null) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return null;
    return Math.max(0, Math.min(100, Math.round(parsed)));
  } catch {
    return null;
  }
}

function writeStoredVolume(volume: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUDIO_VOLUME_KEY, String(volume));
  } catch {
    // Storage may be blocked in private browsing; volume still applies in memory.
  }
}

function getEngine(): GardenAudioEngine {
  if (!sharedEngine) {
    sharedEngine = new GardenAudioEngine();
  }
  if (!lifecycleBound && typeof window !== "undefined" && typeof document !== "undefined") {
    lifecycleBound = true;
    document.addEventListener("visibilitychange", () => {
      sharedEngine?.handleVisibilityChange(document.hidden);
    });
    window.addEventListener("pagehide", () => {
      sharedEngine?.dispose();
    });
  }
  return sharedEngine;
}

const subscribe = (listener: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  return getEngine().subscribe(listener);
};

const getStatusSnapshot = (): AudioStatus => {
  if (typeof window === "undefined") return "off";
  return getEngine().getStatus();
};

const getStatusServerSnapshot = (): AudioStatus => "off";

const getVolumeSnapshot = (): number => {
  if (typeof window === "undefined") return DEFAULT_GARDEN_VOLUME;
  return getEngine().getVolume();
};

const getVolumeServerSnapshot = (): number => DEFAULT_GARDEN_VOLUME;

export function toggleGardenAudio(): void {
  if (typeof window === "undefined") return;
  getEngine().toggle();
}

export function disableGardenAudio(): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.disable();
}

export function setGardenVolume(volume: number): void {
  if (typeof window === "undefined") return;
  const engine = getEngine();
  engine.setVolume(volume);
  writeStoredVolume(engine.getVolume());
}

export function playGardenPlantHover(): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.playHover();
}

export function playGardenPlantOpen(): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.playOpen();
}

export function playGardenPlantClose(): void {
  if (typeof window === "undefined" || !sharedEngine) return;
  sharedEngine.playClose();
}

export function useGardenAudio() {
  const status = useSyncExternalStore(subscribe, getStatusSnapshot, getStatusServerSnapshot);
  const volume = useSyncExternalStore(subscribe, getVolumeSnapshot, getVolumeServerSnapshot);

  useEffect(() => {
    if (volumeHydrated) return;
    volumeHydrated = true;
    const stored = readStoredVolume();
    if (stored !== null) {
      getEngine().setVolume(stored);
    }
  }, []);

  return {
    status,
    enabled: status === "on",
    initializing: status === "initializing",
    volume,
    toggle: toggleGardenAudio,
    disable: disableGardenAudio,
    setVolume: setGardenVolume,
  };
}
