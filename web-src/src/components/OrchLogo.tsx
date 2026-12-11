import { useId } from "react";
import { useLiquidGlass } from "@/lib/visual-mode";

export interface OrchLogoProps {
  /** `md` = 36px/44px (wide header), `sm` = 24px/36px (narrow AUX_PANE header) */
  size?: "sm" | "md";
  className?: string;
}

/**
 * Project logo:
 * - Liquid Glass ON: glass-orb logo (`/logo.png`) wrapped in a 3D-tilted Liquid Glass orbital hover stage.
 * - Liquid Glass OFF (flat monochrome): inline monochrome line-art SVG matching `assets/logo-mono.svg`
 *   1:1 via `currentColor` (zero network/CORS dependency in sandboxed `plugin://` / `SafeContentFrame`
 *   webviews) with a color-preserving orbital hover animation aligned with the Liquid Glass version.
 */
export function OrchLogo({ size = "md", className = "" }: OrchLogoProps) {
  const liquidGlass = useLiquidGlass();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradBack = `orch-orb-b-${uid}`;
  const gradFront = `orch-orb-f-${uid}`;
  const gradSpec = `orch-orb-s-${uid}`;

  if (!liquidGlass) {
    return (
      <span
        data-orch-logo-mode="mono"
        className={`orch-logo-stage orch-logo-mono ${size === "sm" ? "orch-logo-sm" : "orch-logo-md"} ${className}`}
        aria-hidden="true"
      >
        <svg
          className="orch-logo-mono-svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {/* Core sphere arcs + terminal prompt (buoyancy float on hover, matching glass mode) */}
          <g className="orch-logo-mono-core">
            <path d="M4.52 13.35A7.6 7.6 0 0 1 19.15 9.43" />
            <path d="M17.16 17.58A7.6 7.6 0 0 1 9.3 19.11" />
            <path d="m8.9 8.5 2.3 1.7-2.3 1.7" />
            <path d="M12.8 11.9h2.3" />
          </g>
          {/* Tilted -16deg orbital ring */}
          <path className="orch-logo-mono-ring" d="M18.23 7.12A10.5 4.15 -16 1 1 4.13 11.17" />
          {/* Orbital satellite node: rests at (17.75, 14.16), orbits along the -16deg ring on hover */}
          <g transform="translate(17.75 14.16)">
            <circle
              className="orch-logo-mono-dot"
              cx="0"
              cy="0"
              r="1.75"
              fill="currentColor"
              stroke="none"
            />
          </g>
        </svg>
      </span>
    );
  }

  return (
    <span
      data-orch-logo-mode="glass"
      className={`orch-logo-stage ${size === "sm" ? "orch-logo-sm" : "orch-logo-md"} ${className}`}
      aria-hidden="true"
    >
      {/* Layer 0: Optical caustic glass aura behind the sphere */}
      <span className="orch-orbit-aura" />

      {/* Layer 1: Back half of the tilted -16deg liquid-glass orbital track (behind the sphere) */}
      <svg
        className="orch-orbit-svg orch-orbit-back"
        viewBox="0 0 64 64"
        fill="none"
      >
        <defs>
          <linearGradient id={gradBack} x1="6" y1="32" x2="58" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#E0F2FE" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.65" />
          </linearGradient>
        </defs>
        <g transform="rotate(-16 32 32)">
          <path
            d="M 6 32 A 26 10.92 0 0 1 58 32"
            stroke={`url(#${gradBack})`}
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.62"
          />
          <path
            className="orch-orbit-sheen"
            d="M 6 32 A 26 10.92 0 0 1 58 32"
            stroke="#FFFFFF"
            strokeWidth="0.95"
            strokeLinecap="round"
            strokeDasharray="16 54"
            opacity="0.72"
          />
        </g>
      </svg>

      {/* Layer 2: Project glass logo image + liquid buoyancy & diagonal specular sheen */}
      <span className="orch-logo-core">
        <img
          src="/logo.png"
          alt=""
          draggable={false}
          decoding="async"
          className="orch-logo-img"
        />
        <span className="orch-logo-glint" />
      </span>

      {/* Layer 3: Front half of the tilted -16deg liquid-glass orbital track (in front of the sphere) */}
      <svg
        className="orch-orbit-svg orch-orbit-front"
        viewBox="0 0 64 64"
        fill="none"
      >
        <defs>
          <linearGradient id={gradFront} x1="6" y1="32" x2="58" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.92" />
            <stop offset="44%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="76%" stopColor="#FBBF24" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#F97316" stopOpacity="0.9" />
          </linearGradient>
          <linearGradient id={gradSpec} x1="10" y1="32" x2="54" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.2" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#FEF3C7" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        <g transform="rotate(-16 32 32)">
          {/* Soft chromatic glass refraction halo */}
          <path
            d="M 58 32 A 26 10.92 0 0 1 6 32"
            stroke={`url(#${gradFront})`}
            strokeWidth="3.4"
            strokeLinecap="round"
            opacity="0.22"
          />
          {/* Main refractive glass arc */}
          <path
            d="M 58 32 A 26 10.92 0 0 1 6 32"
            stroke={`url(#${gradFront})`}
            strokeWidth="1.55"
            strokeLinecap="round"
          />
          {/* Traveling specular caustic gleam */}
          <path
            className="orch-orbit-sheen orch-orbit-sheen-front"
            d="M 58 32 A 26 10.92 0 0 1 6 32"
            stroke={`url(#${gradSpec})`}
            strokeWidth="1"
            strokeLinecap="round"
            strokeDasharray="18 52"
          />
        </g>
      </svg>

      {/* Layer 4: True 3D-occluded liquid-glass droplets (siblings of core so z-index interleaves!) */}
      <span className="orch-orbit-bead orch-orbit-bead-amber" />
      <span className="orch-orbit-bead orch-orbit-bead-cyan" />
    </span>
  );
}
