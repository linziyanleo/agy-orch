import { HugeiconsIcon } from "@hugeicons/react";
import {
  Archive02Icon,
  ArrowLeft01Icon,
  RotateClockwiseIcon,
} from "@hugeicons/core-free-icons";
import { type PointerEvent, type ReactNode, useRef, useState } from "react";
import { useGlassFocusElevation } from "@/components/liquid-glass";

export interface SwipeArchiveCardProps {
  /** Action label shown before threshold (`归档` / `Archive`, or `恢复` / `Restore`) */
  actionLabel: string;
  /** Action label shown once dragged past threshold (`松开归档` / `Release to archive`) */
  releaseLabel: string;
  /** Tooltip hint on the right-side swipe handle (`按住向左滑动归档`) */
  handleHint: string;
  /** Whether this card is currently archived (switches tray color/icon to restore) */
  archived?: boolean;
  /** Visual selection state */
  selected?: boolean;
  /** Amber tint for Needs-Attention blocking cards */
  tone?: "default" | "amber";
  /** Card density preset */
  variant?: "default" | "compact";
  /** Fires immediately once the user slides left past threshold and releases */
  onSwipeAction: () => void | Promise<void>;
  /** Fires on ordinary tap/click on the card */
  onClick: () => void;
  title?: string;
  ariaCurrent?: "true" | undefined;
  children: ReactNode;
}

const SWIPE_THRESHOLD_PX = 76;

/**
 * Gmail / iOS-style Liquid Glass list card with direct right-to-left swipe-to-archive.
 * - Hovering reveals a frosted liquid-glass drag handle on the right edge.
 * - Pressing the handle (or swiping left across the card) slides the frosted foreground card left,
 *   revealing the luminous archive/restore tray underneath; releasing past threshold triggers
 *   the action immediately with a fluid dismiss glide (no confirmation modal required).
 */
export function SwipeArchiveCard({
  actionLabel,
  releaseLabel,
  handleHint,
  archived = false,
  selected = false,
  tone = "default",
  variant = "default",
  onSwipeAction,
  onClick,
  title,
  ariaCurrent,
  children,
}: SwipeArchiveCardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  useGlassFocusElevation(containerRef, { active: selected });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    fromHandle: boolean;
    active: boolean;
    moved: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const nudgeTimerRef = useRef<number | null>(null);

  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [committing, setCommitting] = useState(false);

  const getThreshold = () => {
    const w = containerRef.current?.offsetWidth || 280;
    return Math.min(SWIPE_THRESHOLD_PX, Math.max(56, Math.round(w * 0.28)));
  };

  const threshold = getThreshold();
  const armed = offsetX >= threshold;
  const progress = Math.min(1, offsetX / Math.max(1, threshold));

  const startDrag = (e: PointerEvent<HTMLElement>, fromHandle: boolean) => {
    if (committing) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (nudgeTimerRef.current !== null) {
      window.clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      fromHandle,
      active: fromHandle,
      moved: false,
    };
    if (fromHandle) {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
    }
  };

  const moveDrag = (e: PointerEvent<HTMLElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId || committing) return;
    const rawDx = st.startX - e.clientX;
    const rawDy = Math.abs(e.clientY - st.startY);

    if (!st.active) {
      // Allow horizontal leftward swipe starting anywhere on the card without hijacking vertical scroll
      if (rawDy > 10 && rawDy > Math.abs(rawDx)) {
        dragRef.current = null;
        return;
      }
      if (rawDx > 10 && rawDx > rawDy * 1.2) {
        st.active = true;
        st.moved = true;
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }

    if (Math.abs(rawDx) > 4) st.moved = true;
    const clamped = Math.max(0, rawDx);
    const maxPull = (containerRef.current?.offsetWidth || 280) * 0.62;
    const eased =
      clamped <= threshold + 28
        ? clamped
        : threshold + 28 + (clamped - (threshold + 28)) * 0.38;
    setOffsetX(Math.min(maxPull, eased));
  };

  const endDrag = (e: PointerEvent<HTMLElement>, cancelled = false) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (st.active || st.moved) {
      suppressClickUntilRef.current = Date.now() + 260;
    }
    setDragging(false);

    if (cancelled) {
      setOffsetX(0);
      return;
    }

    if (offsetX >= threshold) {
      setCommitting(true);
      const fullW = (containerRef.current?.offsetWidth || 300) + 24;
      setOffsetX(fullW);
      window.setTimeout(() => {
        void Promise.resolve(onSwipeAction()).catch(() => {
          setCommitting(false);
          setOffsetX(0);
        });
      }, 210);
      return;
    }

    // If user simply clicked the right swipe handle without dragging, play a gentle leftward swipe hint
    if (st.fromHandle && !st.moved) {
      setOffsetX(34);
      nudgeTimerRef.current = window.setTimeout(() => {
        setOffsetX(0);
        nudgeTimerRef.current = null;
      }, 280);
      return;
    }

    setOffsetX(0);
  };

  const cardSurface =
    tone === "amber"
      ? selected
        ? "border-amber-500/55 bg-amber-500/16 [--swipe-sh:245_158_11] [--swipe-rest:0.03] [--swipe-delta:0.12] [--swipe-rim:0.38]"
        : "border-amber-500/35 bg-amber-500/[0.09] hover:border-amber-500/50 hover:bg-amber-500/[0.13] [--swipe-sh:245_158_11] [--swipe-rest:0.03] [--swipe-delta:0.12] [--swipe-rim:0.38]"
      : selected
        ? "border-[var(--lg-primary)]/48 bg-[var(--lg-selection)] [--swipe-sh:0_122_255] [--swipe-rest:0.02] [--swipe-delta:0.12] [--swipe-rim:0.55] dark:[--swipe-sh:10_132_255] dark:[--swipe-rest:0.05] dark:[--swipe-delta:0.18] dark:[--swipe-rim:0.2]"
        : "border-black/[0.07] bg-white/75 hover:border-black/[0.12] hover:bg-white/90 [--swipe-sh:15_23_42] [--swipe-rest:0.02] [--swipe-delta:0.08] [--swipe-rim:0.85] dark:border-white/[0.09] dark:bg-white/[0.045] dark:hover:border-white/[0.16] dark:hover:bg-white/[0.075] dark:[--swipe-sh:0_0_0] dark:[--swipe-rest:0.06] dark:[--swipe-delta:0.18] dark:[--swipe-rim:0.14]";

  const trayBg = archived
    ? armed
      ? "bg-emerald-500 text-white dark:bg-emerald-500"
      : "bg-emerald-500/82 text-white dark:bg-emerald-500/78"
    : armed
      ? "bg-amber-500 text-white dark:bg-amber-500"
      : "bg-amber-500/82 text-white dark:bg-amber-500/78";

  const compact = variant === "compact";
  const radiusOuter = compact ? "rounded-xl" : "rounded-2xl";
  const radiusTray = compact ? "rounded-r-xl pr-3" : "rounded-r-2xl pr-4";

  return (
    <div
      ref={containerRef}
      data-swipe-card=""
      data-swipe-selected={selected ? "true" : undefined}
      data-swipe-tone={tone}
      data-swipe-armed={armed ? "true" : undefined}
      className={`group/swipe relative overflow-hidden ${radiusOuter} transition-[opacity,max-height,margin] duration-200 ${
        committing ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {/* Revealed Liquid Glass Archive / Restore Action Tray (anchored to the right 2/3 so it never peeks left) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 right-0 left-1/3 flex items-center justify-end ${radiusTray} transition-colors duration-150 ${trayBg}`}
        style={{
          opacity: offsetX > 2 ? Math.min(1, 0.25 + progress * 0.75) : 0,
        }}
      >
        <div
          className="inline-flex items-center gap-1.5 font-medium text-[12px] whitespace-nowrap transition-transform duration-150"
          style={{
            transform: `scale(${armed ? 1.06 : 0.88 + progress * 0.12})`,
          }}
        >
          <span className={`grid ${compact ? "size-6" : "size-7"} place-items-center rounded-full bg-white/22 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)] backdrop-blur-sm`}>
            <HugeiconsIcon
              icon={archived ? RotateClockwiseIcon : Archive02Icon}
              className="size-3.5"
            />
          </span>
          <span>{armed ? releaseLabel : actionLabel}</span>
        </div>
      </div>

      {/* Sliding Liquid Glass Foreground Card */}
      <div
        onPointerDown={(e) => startDrag(e, false)}
        onPointerMove={moveDrag}
        onPointerUp={(e) => endDrag(e, false)}
        onPointerCancel={(e) => endDrag(e, true)}
        style={{
          transform: `translate3d(${-offsetX}px, 0, 0)`,
          transition: dragging
            ? "none"
            : committing
              ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)"
              : "transform 320ms cubic-bezier(0.22, 1, 0.36, 1)",
          touchAction: "pan-y",
          boxShadow:
            "0 calc(1px + 2px * var(--glass-elev, 0)) calc(2px + 10px * var(--glass-elev, 0)) rgb(var(--swipe-sh, 15 23 42) / calc(var(--swipe-rest, 0.02) + var(--swipe-delta, 0.1) * var(--glass-elev, 0))), inset 0 1px 0 rgb(255 255 255 / var(--swipe-rim, 0.5))",
        }}
        className={`relative z-10 ${radiusOuter} border backdrop-blur-md select-none transition-[border-color,background-color] ${cardSurface} ${
          offsetX > 0 ? "!bg-white dark:!bg-[#14171d]" : ""
        }`}
      >
        <button
          type="button"
          aria-current={ariaCurrent}
          title={title}
          onClick={() => {
            if (Date.now() < suppressClickUntilRef.current) return;
            onClick();
          }}
          className="block w-full cursor-pointer text-left"
        >
          {children}
        </button>

        {/* Right-edge Gmail-style Liquid Glass Swipe Handle (appears on hover) */}
        <div
          role="slider"
          tabIndex={0}
          aria-label={handleHint}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          title={handleHint}
          data-swipe-handle=""
          onPointerDown={(e) => startDrag(e, true)}
          onPointerMove={moveDrag}
          onPointerUp={(e) => endDrag(e, false)}
          onPointerCancel={(e) => endDrag(e, true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              setCommitting(true);
              const fullW = (containerRef.current?.offsetWidth || 300) + 24;
              setOffsetX(fullW);
              window.setTimeout(() => void onSwipeAction(), 210);
            }
          }}
          className={`absolute top-1/2 ${compact ? "right-1.5 h-6 px-1.5" : "right-2 h-7 px-2"} z-20 inline-flex -translate-y-1/2 cursor-grab items-center gap-0.5 rounded-full border border-black/[0.08] bg-white/90 text-[var(--lg-muted-fg)] shadow-[0_2px_8px_rgba(15,23,42,0.10),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-md transition-[opacity,transform,color,border-color,background-color] duration-200 active:cursor-grabbing dark:border-white/[0.16] dark:bg-[#1e222a]/92 dark:text-neutral-300 dark:shadow-[0_2px_10px_rgba(0,0,0,0.4),inset_0_0.5px_0_rgba(255,255,255,0.25)] ${
            archived
              ? "hover:border-emerald-500/60 hover:bg-emerald-500 hover:text-white dark:hover:border-emerald-400/70 dark:hover:bg-emerald-500 dark:hover:text-white"
              : "hover:border-amber-500 hover:bg-amber-500 hover:text-white dark:hover:border-amber-400 dark:hover:bg-amber-400 dark:hover:text-neutral-950"
          } ${
            dragging
              ? archived
                ? "translate-x-0 scale-95 !border-emerald-500 !bg-emerald-500 !text-white opacity-95"
                : "translate-x-0 scale-95 !border-amber-500 !bg-amber-500 !text-white opacity-95 dark:!border-amber-400 dark:!bg-amber-400 dark:!text-neutral-950"
              : offsetX > 0
                ? "opacity-0"
                : "translate-x-1 opacity-0 group-hover/swipe:translate-x-0 group-hover/swipe:opacity-100 focus-visible:translate-x-0 focus-visible:opacity-100"
          }`}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3 opacity-65" />
          <HugeiconsIcon
            icon={archived ? RotateClockwiseIcon : Archive02Icon}
            className="size-3.5"
          />
        </div>
      </div>
    </div>
  );
}
