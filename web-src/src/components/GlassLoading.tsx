import { useId } from "react";

export interface GlassLoadingProps {
  label: string;
  variant?: "inline" | "cards";
  cardCount?: number;
  className?: string;
}

/**
 * Ultra-minimal Liquid Glass loading indicator:
 * a weightless frosted hairline ring with a single luminous sweeping arc + calm caption.
 */
export function GlassLoading({
  label,
  variant = "inline",
  className = "",
}: GlassLoadingProps) {
  const gradId = useId();
  const isInline = variant === "inline";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-2.5 ${
        isInline ? "py-8" : "py-14"
      } text-center ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-white/75 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_1px_4px_rgba(15,23,42,0.08)] backdrop-blur-sm dark:bg-white/[0.06] dark:shadow-[inset_0_0.5px_1px_rgba(255,255,255,0.2),0_1px_6px_rgba(0,0,0,0.3)]"
      >
        <svg viewBox="0 0 24 24" className="size-4 overflow-visible">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#007AFF" stopOpacity="1" />
              <stop offset="65%" stopColor="#38BDF8" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle
            cx="12"
            cy="12"
            r="8.5"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.12"
            strokeWidth="2"
          />
          <circle
            cx="12"
            cy="12"
            r="8.5"
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeDasharray="22 36"
            className="lg-loader-arc origin-center"
          />
        </svg>
      </span>
      <span className="text-[12.5px] font-medium tracking-[-0.01em] text-[var(--lg-muted-fg)]">
        {label}
      </span>
    </div>
  );
}
