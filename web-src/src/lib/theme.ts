import { useCallback, useEffect, useState } from "react";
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

function clearPreloadInlineBody() {
  if (!document.body) return;
  document.body.style.removeProperty("background");
  document.body.style.removeProperty("color");
  document.body.style.removeProperty("font-family");
}

function detectInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // ignore
  }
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
  clearPreloadInlineBody();
  document.documentElement.setAttribute("data-theme", mode);
}

/**
 * Manages Liquid Glass light/dark theme polarity.
 * - Syncs dark/light polarity from Antigravity host theme messages (WITHOUT ever modifying UI language).
 * - Preserves authentic Liquid Glass UI CSS tokens rather than letting host theme patches overwrite palette variables.
 * - Also allows explicit user toggling between light and dark directly in the header.
 */
export function useLiquidTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const initial = detectInitialTheme();
    applyThemeAttr(initial);
    return initial;
  });

  const setTheme = useCallback((next: ThemeMode, persist = true) => {
    applyThemeAttr(next);
    setThemeState(next);
    if (persist) {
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

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const msg = ev?.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type !== "theme-change" && msg.type !== "ag-sidecar-theme") return;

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
      // Intentionally IGNORE body.uiLang / body.lang / body.locale:
      // UI language is controlled directly by the header 中/En switch and never follows theme settings.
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
