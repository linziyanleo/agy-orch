import { useId } from "react";

export interface OrchLogoProps {
  /** `md` = 36px (wide header), `sm` = 30px (narrow AUX_PANE header) */
  size?: "sm" | "md";
  className?: string;
}

/**
 * Project glass-orb logo (`/logo.png`) wrapped in a 3D-tilted Liquid Glass orbital hover stage.
 * Hovering the parent `.orch-brand-trigger` awakens:
 *   1. Rotating optical caustic halo (cyan / sapphire / amber refraction)
 *   2. Split back & front liquid-glass elliptical orbit rings matching the logo's -16deg ring plane
 *   3. Two 3D-occluded liquid-glass droplet beads (amber-gold & crystal-cyan) orbiting around the sphere
 *   4. Subtle buoyant micro-tilt + sweeping specular glass glint over the orb
 */
export function OrchLogo({ size = "md", className = "" }: OrchLogoProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradBack = `orch-orb-b-${uid}`;
  const gradFront = `orch-orb-f-${uid}`;
  const gradSpec = `orch-orb-s-${uid}`;

  return (
    <span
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
