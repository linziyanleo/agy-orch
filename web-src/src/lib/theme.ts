import { useCallback, useEffect, useRef, useState } from "react";
import type { ThemeMode } from "@/types";

const THEME_STORAGE_KEY = "agy-orch.theme-mode.v1";

function parseColorRgb(str: string): [number, number, number] | null {
  const s = String(str || "").trim();
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  return null;
}

function clearHostInlinePaint() {
  const root = document.documentElement;
  if (root) {
    root.style.removeProperty("background");
    root.style.removeProperty("background-color");
    root.style.removeProperty("color");
  }
  if (document.body) {
    document.body.style.removeProperty("background");
    document.body.style.removeProperty("background-color");
    document.body.style.removeProperty("color");
    document.body.style.removeProperty("font-family");
  }
}

function readStoredTheme(): ThemeMode | null {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // ignore
  }
  return null;
}

function detectInitialTheme(): ThemeMode {
  const stored = readStoredTheme();
  if (stored) return stored;
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") return attr;
  try {
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
  } catch {
    // ignore
  }
  return "light";
}

function applyThemeAttr(mode: ThemeMode) {
  clearHostInlinePaint();
  document.documentElement.setAttribute("data-theme", mode);
  document.documentElement.style.colorScheme = mode;
}

/**
 * Manages Liquid Glass light/dark theme polarity.
 * - Uses private `--lg-*` CSS variables so Antigravity preload inline `--background` / `--foreground`
 *   styles on `<html>` can never override Dark Mode backgrounds or surfaces.
 * - Allows explicit manual light/dark toggling in the header; when the user has not explicitly
 *   pinned a theme in localStorage, follows host `theme-change` / `ag-sidecar-theme` polarity
 *   (while ALWAYS ignoring `uiLang` / `lang` / `locale`).
 */
export function useLiquidTheme() {
  const userPinnedRef = useRef<boolean>(readStoredTheme() !== null);

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const initial = detectInitialTheme();
    applyThemeAttr(initial);
    return initial;
  });

  const setTheme = useCallback((next: ThemeMode, persist = true) => {
    applyThemeAttr(next);
    setThemeState(next);
    if (persist) {
      userPinnedRef.current = true;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark", true);
  }, [theme, setTheme]);

  useEffect(() => {
    applyThemeAttr(theme);
  }, [theme]);

  // Guard against host preload scripts re-applying inline html/body background/color asynchronously
  useEffect(() => {
    const mo = new MutationObserver(() => {
      const root = document.documentElement;
      const body = document.body;
      const dirty =
        Boolean(root?.style.background || root?.style.backgroundColor || root?.style.color) ||
        Boolean(body?.style.background || body?.style.backgroundColor || body?.style.color);
      if (dirty) {
        clearHostInlinePaint();
      }
    });
    if (document.documentElement) {
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    }
    if (document.body) {
      mo.observe(document.body, { attributes: true, attributeFilter: ["style"] });
    }
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const msg = ev?.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type !== "theme-change" && msg.type !== "ag-sidecar-theme") return;

      // Always strip host inline background/color regardless of whether polarity updates
      queueMicrotask(clearHostInlinePaint);

      // If user explicitly toggled theme in header, don't let stale host theme replies override it
      if (userPinnedRef.current && msg.type === "ag-sidecar-theme") return;

      const body = msg.payload && typeof msg.payload === "object" ? msg.payload : msg;
      const rawPol = String(body.themeType || body.theme || msg.themeType || "").toLowerCase();
      if (rawPol.includes("dark")) {
        setTheme("dark", false);
        return;
      }
      if (rawPol.includes("light")) {
        setTheme("light", false);
        return;
      }
      const vars = body.cssVariables && typeof body.cssVariables === "object" ? body.cssVariables : null;
      if (vars && typeof vars["--background"] === "string") {
        const rgb = parseColorRgb(vars["--background"]);
        if (rgb) {
          const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
          setTheme(lum < 0.5 ? "dark" : "light", false);
        }
      }
      // Intentionally IGNORE body.uiLang / body.lang / body.locale.
    };

    window.addEventListener("message", onMessage);
    try {
      if (window.parent && window.parent !== window && typeof window.parent.postMessage === "function") {
        window.parent.postMessage({ type: "ag-sidecar-theme-request" }, "*");
      }
    } catch {
      // ignore
    }
    return () => window.removeEventListener("message", onMessage);
  }, [setTheme]);

  return { theme, setTheme, toggleTheme };
}
