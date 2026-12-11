import { useId } from "react";
import { useLiquidGlass } from "./visual-mode.ts";

export type MonoBrandKey = "codex" | "agy" | "claude" | "qoder" | "opencode" | "pi" | "default";

const SVG_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">';

/**
 * Transparent-cutout monochrome line SVGs (Lucide-compatible 24x24, 1.85px stroke)
 * used as alpha masks via CSS `mask-image` + `background-color: currentColor` when
 * Liquid Glass is turned off.
 */
export const MONO_BRAND_SVGS: Record<MonoBrandKey, string> = {
  codex:
    `${SVG_OPEN}` +
    '<path stroke-width="1.7" d="M9.064 3.344a4.578 4.578 0 0 1 2.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 0 0 .043 0 4.55 4.55 0 0 1 3.046.275l.047.022.116.057a4.581 4.581 0 0 1 2.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 0 1-.134 1.223.123.123 0 0 0 .03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 0 1-2.201 1.388.123.123 0 0 0-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 0 0-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 0 1-1.945-.466 4.544 4.544 0 0 1-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 0 1-.37-.961 4.582 4.582 0 0 1-.014-2.298.124.124 0 0 0 .006-.056.085.085 0 0 0-.027-.048 4.467 4.467 0 0 1-1.034-1.651 3.896 3.896 0 0 1-.251-1.192 5.189 5.189 0 0 1 .141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 0 0 .065-.066 4.51 4.51 0 0 1 .829-1.615 4.535 4.535 0 0 1 1.837-1.388Z"/>' +
    '<path d="m8.2 9.4 2.2 2.6-2.2 2.6"/><path d="M12.5 14.6h3.3"/></svg>',
  agy:
    `${SVG_OPEN}` +
    '<path d="M3.5 20.2C7.4 15.8 7.8 3.5 12 3.5s4.6 12.3 8.5 16.7c-3.7-2.8-4.5-7.4-8.5-7.4s-4.8 4.6-8.5 7.4Z"/></svg>',
  claude:
    `${SVG_OPEN}` +
    '<path d="M4.5 6h15v8.5h-15Z"/><path d="M2.2 10.2h2.3M19.5 10.2h2.3M7.2 14.5v3.8M10.4 14.5v3.8M13.6 14.5v3.8M16.8 14.5v3.8M8.5 9.4v1.7M15.5 9.4v1.7"/></svg>',
  qoder:
    `${SVG_OPEN}` +
    '<path d="M11.5 4.2a7.3 7.3 0 1 0 4.8 12.8l2.7 2.2V11.5a7.3 7.3 0 0 0-7.5-7.3Z"/><circle cx="11.5" cy="11.5" r="3.1"/></svg>',
  opencode:
    `${SVG_OPEN}` +
    '<rect x="4" y="4" width="16" height="16" rx="3.2"/><rect x="9.25" y="9.25" width="5.5" height="5.5" rx="0.8"/></svg>',
  pi:
    `${SVG_OPEN}` +
    '<path d="M3.5 3.5h12V12h-4.5v8.5h-7.5V3.5Z"/><path d="M15.5 12h5v8.5h-5V12Z"/></svg>',
  default:
    `${SVG_OPEN}` +
    '<path d="m5 7 5 5-5 5"/><path d="M12 17h7"/></svg>',
};

function encodeSvgMaskUrl(svg: string): string {
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

export const MONO_BRAND_MASK_URIS: Record<MonoBrandKey, string> = {
  codex: encodeSvgMaskUrl(MONO_BRAND_SVGS.codex),
  agy: encodeSvgMaskUrl(MONO_BRAND_SVGS.agy),
  claude: encodeSvgMaskUrl(MONO_BRAND_SVGS.claude),
  qoder: encodeSvgMaskUrl(MONO_BRAND_SVGS.qoder),
  opencode: encodeSvgMaskUrl(MONO_BRAND_SVGS.opencode),
  pi: encodeSvgMaskUrl(MONO_BRAND_SVGS.pi),
  default: encodeSvgMaskUrl(MONO_BRAND_SVGS.default),
};

export function resolveMonoBrandKey(backend: string): MonoBrandKey {
  const norm = String(backend || "").toLowerCase();
  if (norm === "codex" || norm.startsWith("codex-") || norm.startsWith("codex_")) return "codex";
  if (norm === "agy" || norm.startsWith("agy-") || norm.startsWith("agy_")) return "agy";
  if (norm === "claude-code" || norm === "claude" || norm.startsWith("claude-") || norm.startsWith("claude_")) return "claude";
  if (norm === "qodercli" || norm === "qoder") return "qoder";
  if (norm === "opencode" || norm.startsWith("opencode-") || norm.startsWith("opencode_")) return "opencode";
  if (norm === "pi" || norm.startsWith("pi-")) return "pi";
  return "default";
}

export function getMonoBrandMaskUri(backend: string): string {
  return MONO_BRAND_MASK_URIS[resolveMonoBrandKey(backend)];
}

/*
 * Embedded backend brand icons from LobeHub Icons (MIT License, @lobehub/icons-static-svg).
 * Kept local so offline Antigravity sidecar webviews render crisp brand marks with zero network fetches.
 * When Liquid Glass is turned off, all brand icons switch to alpha-masked monochrome line icons
 * tinted with `background-color: currentColor` via CSS `mask-image` / `-webkit-mask-image`.
 */
export function BackendLogo({ backend, className = "size-4 shrink-0" }: { backend: string; className?: string }) {
  const liquidGlass = useLiquidGlass();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const brandKey = resolveMonoBrandKey(backend);

  if (!liquidGlass) {
    const maskUri = MONO_BRAND_MASK_URIS[brandKey];
    return (
      <span
        aria-hidden="true"
        data-brand-mono={brandKey}
        className={`mono-mask-icon ${className}`}
        style={{
          WebkitMaskImage: maskUri,
          maskImage: maskUri,
        }}
      />
    );
  }

  if (brandKey === "codex") {
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M19.503 0H4.496A4.496 4.496 0 000 4.496v15.007A4.496 4.496 0 004.496 24h15.007A4.496 4.496 0 0024 19.503V4.496A4.496 4.496 0 0019.503 0z"
          fill="#fff"
        />
        <path
          d="M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z"
          fill={`url(#codex-g-${uid})`}
        />
        <defs>
          <linearGradient gradientUnits="userSpaceOnUse" id={`codex-g-${uid}`} x1="12" x2="12" y1="3" y2="21">
            <stop stopColor="#B1A7FF" />
            <stop offset=".5" stopColor="#7A9DFF" />
            <stop offset="1" stopColor="#3941FF" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (brandKey === "agy") {
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient id={`agy-g-${uid}`} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FBBC04" />
            <stop offset="35%" stopColor="#FC413D" />
            <stop offset="68%" stopColor="#3186FF" />
            <stop offset="100%" stopColor="#00B95C" />
          </linearGradient>
        </defs>
        <path
          d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"
          fill={`url(#agy-g-${uid})`}
        />
      </svg>
    );
  }

  if (brandKey === "claude") {
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <path
          clipRule="evenodd"
          d="M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z"
          fill="#D97757"
          fillRule="evenodd"
        />
      </svg>
    );
  }

  if (brandKey === "qoder") {
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="6" fill="#2ADB5C" fillOpacity="0.16" />
        <path
          d="M12 5a7 7 0 1 0 4.6 12.25l2.15 1.45A1.2 1.2 0 0 0 20.6 17.7V12A7 7 0 0 0 12 5Zm0 3.2a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6Z"
          fill="#2ADB5C"
        />
      </svg>
    );
  }

  if (brandKey === "opencode") {
    return (
      <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5.5" fill="currentColor" fillOpacity="0.12" />
        <path
          d="M7 7h10v10H7V7zm3 3v4h4v-4h-4z"
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
        />
      </svg>
    );
  }

  if (brandKey === "pi") {
    return (
      <svg className={className} fill="currentColor" fillRule="evenodd" viewBox="0 0 24 24" aria-hidden="true">
        <path clipRule="evenodd" d="M1 1h16.5v11H12v5.5H6.5V23H1V1zm5.5 5.5V12H12V6.5H6.5z" />
        <path d="M17.5 12H23v11h-5.5V12z" />
      </svg>
    );
  }

  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6l4 4-4 4m6 1h6" />
    </svg>
  );
}
