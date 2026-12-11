import { HugeiconsIcon } from "@hugeicons/react";
import { ChevronDownIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass";
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuTrigger,
} from "@/components/liquid-glass/glass-dropdown-menu";

export interface FilterDropdownOption {
  value: string;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

export interface GlassFilterDropdownProps {
  value: string;
  onValueChange: (next: string) => void;
  options: FilterDropdownOption[];
  triggerIcon?: ReactNode;
  triggerLabel: ReactNode;
  ariaLabel: string;
  align?: "start" | "center" | "end";
  material?: "tinted" | "clear";
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Liquid Glass dropdown selector built on `GlassDropdownMenu` (`opening: 'stretch'`).
 * Unlike `GlassMenu` (`opening: 'grow'`, which morphs the trigger away into the menu),
 * `GlassDropdownMenu` keeps the trigger pill visibly anchored in place while the glass list
 * stretches cleanly out beneath it.
 */
export function GlassFilterDropdown({
  value,
  onValueChange,
  options,
  triggerIcon,
  triggerLabel,
  ariaLabel,
  align = "start",
  material = "tinted",
  fullWidth = false,
  disabled = false,
  className = "",
}: GlassFilterDropdownProps) {
  const groupCls =
    material === "tinted"
      ? `bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100 ${fullWidth ? "w-full [&>button]:w-full" : ""}`
      : `h-8 !p-px ${fullWidth ? "w-full [&>button]:w-full" : ""}`;

  return (
    <GlassDropdownMenu tempo="quick">
      <GlassButtonGroup
        size="sm"
        material={material}
        disabled={disabled}
        className={`${groupCls} ${className}`}
      >
        <GlassDropdownMenuTrigger asChild>
          <GlassButtonGroupItem
            aria-label={ariaLabel}
            disabled={disabled}
            className={fullWidth ? "w-full !justify-between !px-3" : "!px-3"}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {triggerIcon && <span className="inline-flex shrink-0 items-center opacity-75">{triggerIcon}</span>}
              <span className="truncate text-[12px]">{triggerLabel}</span>
            </span>
            <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 shrink-0 opacity-60" />
          </GlassButtonGroupItem>
        </GlassDropdownMenuTrigger>
      </GlassButtonGroup>

      <GlassDropdownMenuContent align={align} sideOffset={8} className="min-w-44 text-[13px]">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <GlassDropdownMenuItem
              key={opt.value}
              onSelect={() => onValueChange(opt.value)}
              className={`h-9 rounded-xl px-3 text-[13px] ${active ? "font-semibold" : "font-medium"}`}
            >
              {opt.icon && <span className="inline-flex shrink-0 items-center">{opt.icon}</span>}
              <span className="min-w-0 flex-1 truncate">{opt.label}</span>
              {opt.badge !== undefined && (
                <span className="ml-2 font-mono text-[11px] opacity-60 tabular-nums">{opt.badge}</span>
              )}
              <span className="ml-1.5 inline-flex size-4 shrink-0 items-center justify-center">
                {active && <HugeiconsIcon icon={Tick02Icon} className="size-3.5 text-[var(--lg-primary)]" />}
              </span>
            </GlassDropdownMenuItem>
          );
        })}
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
  );
}
