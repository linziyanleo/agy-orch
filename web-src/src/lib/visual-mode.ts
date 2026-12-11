import { useSyncExternalStore } from "react";

export const LIQUID_GLASS_STORAGE_KEY = "agy-orch.liquid-glass.v1";

export type LiquidGlassSetting = "on" | "off";

type Listener = () => void;

const listeners = new Set<Listener>();
let currentEnabled: boolean | null = null;
let storageListenerBound = false;

function readStoredLiquidGlass(): boolean {
  try {
    if (typeof localStorage !== "undefined" && typeof localStorage.getItem === "function") {
      const stored = localStorage.getItem(LIQUID_GLASS_STORAGE_KEY);
      if (stored === "off") return false;
      if (stored === "on") return true;
    }
  } catch {
    // ignore storage errors in restricted environments
  }

  try {
    if (typeof document !== "undefined" && document.documentElement) {
      const attr = document.documentElement.getAttribute("data-liquid-glass");
      if (attr === "off") return false;
      if (attr === "on") return true;
    }
  } catch {
    // ignore DOM errors
  }

  return true;
}

function writeStoredLiquidGlass(enabled: boolean): void {
  try {
    if (typeof localStorage !== "undefined" && typeof localStorage.setItem === "function") {
      localStorage.setItem(LIQUID_GLASS_STORAGE_KEY, enabled ? "on" : "off");
    }
  } catch {
    // ignore storage errors
  }
}

export function applyLiquidGlassAttr(enabled: boolean): void {
  try {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-liquid-glass", enabled ? "on" : "off");
    }
  } catch {
    // ignore DOM errors
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // keep notifying remaining subscribers
    }
  }
}

function ensureStorageListener(): void {
  if (storageListenerBound) return;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  storageListenerBound = true;
  window.addEventListener("storage", (ev: StorageEvent) => {
    if (ev.key !== LIQUID_GLASS_STORAGE_KEY) return;
    syncLiquidGlassFromStorage();
  });
}

/**
 * Returns whether Liquid Glass rendering is currently enabled.
 * Defaults to `true` ("on") and synchronizes `<html data-liquid-glass>` on initial read.
 */
export function getLiquidGlassEnabled(): boolean {
  if (currentEnabled === null) {
    currentEnabled = readStoredLiquidGlass();
    applyLiquidGlassAttr(currentEnabled);
    ensureStorageListener();
  }
  return currentEnabled;
}

/**
 * Re-reads the persisted preference from `localStorage` / `<html data-liquid-glass>`,
 * updates the DOM attribute, and notifies subscribers if the effective state changed.
 */
export function syncLiquidGlassFromStorage(): boolean {
  const prev = currentEnabled;
  const next = readStoredLiquidGlass();
  currentEnabled = next;
  applyLiquidGlassAttr(next);
  ensureStorageListener();
  if (prev !== null && prev !== next) {
    notifyListeners();
  }
  return next;
}

/**
 * Toggles Liquid Glass rendering with 0ms hot-swap, persisting to `localStorage`
 * and syncing `<html data-liquid-glass="on" | "off">`.
 */
export function setLiquidGlassEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  const prev = getLiquidGlassEnabled();
  currentEnabled = next;
  writeStoredLiquidGlass(next);
  applyLiquidGlassAttr(next);
  if (prev !== next) {
    notifyListeners();
  }
}

/**
 * Subscribes to Liquid Glass state changes. Returns an unsubscribe callback.
 */
export function subscribeLiquidGlass(cb: Listener): () => void {
  ensureStorageListener();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * React hook backed by `useSyncExternalStore` for instant, tear-free Liquid Glass toggling.
 */
export function useLiquidGlass(): boolean {
  return useSyncExternalStore(subscribeLiquidGlass, getLiquidGlassEnabled, () => true);
}
