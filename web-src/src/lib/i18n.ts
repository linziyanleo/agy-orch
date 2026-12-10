import type { UiLang } from "@/types";

const LANG_STORAGE_KEY = "agy-orch.ui-lang.v1";

interface GlobalI18nApi {
  normalizeLang: (raw: unknown) => UiLang | null;
  detectInitialLang: (hint?: unknown) => UiLang;
  t: (lang: string, key: string, vars?: Record<string, unknown>) => string;
  formatRelTime: (lang: string, iso?: string | null) => string;
}

function getGlobalI18n(): GlobalI18nApi {
  const g = (globalThis as { agyOrchI18n?: GlobalI18nApi }).agyOrchI18n;
  if (g) return g;
  return {
    normalizeLang: (v) =>
      typeof v === "string" && v.trim().toLowerCase().startsWith("zh") ? "zh-CN" : typeof v === "string" && v.trim() ? "en" : null,
    detectInitialLang: () => "en",
    t: (_lang, key) => key,
    formatRelTime: () => "",
  };
}

export function normalizeLang(raw: unknown): UiLang | null {
  return getGlobalI18n().normalizeLang(raw);
}

/**
 * Resolve initial UI language independently of host theme / theme-patch settings.
 * Priority: explicit user preference in localStorage -> browser/OS navigator.language -> "en".
 */
export function resolveIndependentInitialLang(): UiLang {
  try {
    const stored = normalizeLang(localStorage.getItem(LANG_STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // Embedded hosts may disable storage; fall back to navigator locale.
  }
  try {
    const navLang = normalizeLang(navigator.language || navigator.languages?.[0]);
    if (navLang) return navLang;
  } catch {
    // ignore
  }
  return "en";
}

export function persistLang(lang: UiLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // In-memory fallback only.
  }
}

export function translate(lang: UiLang, key: string, vars?: Record<string, unknown>): string {
  return getGlobalI18n().t(lang, key, vars);
}

export function formatRelativeTime(lang: UiLang, iso?: string | null): string {
  return getGlobalI18n().formatRelTime(lang, iso);
}
