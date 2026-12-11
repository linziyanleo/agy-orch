import { useId } from "react";

/*
 * Embedded backend brand icons from LobeHub Icons (MIT License, @lobehub/icons-static-svg).
 * Kept local so offline Antigravity sidecar webviews render crisp brand marks with zero network fetches.
 */
export function BackendLogo({ backend, className = "size-4 shrink-0" }: { backend: string; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  const norm = String(backend || "").toLowerCase();

  if (norm === "codex" || norm.startsWith("codex-") || norm.startsWith("codex_")) {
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

  if (norm === "agy" || norm.startsWith("agy-") || norm.startsWith("agy_")) {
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

  if (norm === "claude-code" || norm === "claude" || norm.startsWith("claude-") || norm.startsWith("claude_")) {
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

  if (norm === "qodercli" || norm === "qoder") {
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

  if (norm === "opencode" || norm.startsWith("opencode-") || norm.startsWith("opencode_")) {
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

  if (norm === "pi" || norm.startsWith("pi-")) {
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
