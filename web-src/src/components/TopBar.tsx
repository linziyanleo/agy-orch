import type { CSSProperties } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AiChat02Icon,
  Download01Icon,
  Moon02Icon,
  Refresh01Icon,
  SlidersHorizontalIcon,
  Sun01Icon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassTabs,
} from "@/components/liquid-glass";
import { followGlass } from "@/components/liquid-glass/glass-layer";
import { OrchLogo } from "@/components/OrchLogo";
import type { DomainTab, ThemeMode, UiLang } from "@/types";

export interface TopBarProps {
  lang: UiLang;
  onLangChange: (next: UiLang) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  domain: DomainTab;
  settingsOpen: boolean;
  onDomainChange: (next: DomainTab) => void;
  onToggleSettings: () => void;
  onRefresh: () => void;
  unresolvedBlocking: number;
  pendingApprovals: number;
  syncError: string;
  lastSync: string;
  isWideHeader: boolean;
  hasRemoteUpdate?: boolean;
  latestVersionLabel?: string;
  updateCompatible?: boolean;
  remoteCommitShort?: string;
  hotUpdating?: boolean;
  onHotUpdate?: () => void | Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function TopBar({
  lang,
  onLangChange,
  theme,
  onToggleTheme,
  domain,
  settingsOpen,
  onDomainChange,
  onToggleSettings,
  onRefresh,
  unresolvedBlocking,
  pendingApprovals,
  syncError,
  lastSync,
  isWideHeader,
  hasRemoteUpdate = false,
  latestVersionLabel = "",
  updateCompatible = true,
  remoteCommitShort = "",
  hotUpdating = false,
  onHotUpdate,
  tr,
}: TopBarProps) {
  const domainOptions = [
    {
      value: "runs" as const,
      icon: <HugeiconsIcon icon={Task01Icon} />,
      label: (
        <span className="inline-flex items-center gap-1.5">
          <span>{tr("tasksShort")}</span>
          {unresolvedBlocking > 0 && (
            <span
              className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-500/20 px-1.5 text-[11px] leading-4 font-semibold text-amber-700 tabular-nums dark:bg-amber-400/20 dark:text-amber-300"
              aria-label={tr("badgeBlocking", { n: unresolvedBlocking })}
            >
              {unresolvedBlocking}
            </span>
          )}
        </span>
      ),
    },
    {
      value: "codex" as const,
      icon: <HugeiconsIcon icon={AiChat02Icon} />,
      label: (
        <span className="inline-flex items-center gap-1.5">
          <span>{tr("domainCodex")}</span>
          {pendingApprovals > 0 && (
            <span
              className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-500/20 px-1.5 text-[11px] leading-4 font-semibold text-amber-700 tabular-nums dark:bg-amber-400/20 dark:text-amber-300"
              aria-label={tr("badgePendingApprovals", { n: pendingApprovals })}
            >
              {pendingApprovals}
            </span>
          )}
        </span>
      ),
    },
  ];

  const langOptions = [
    { value: "zh-CN" as const, label: tr("langZh") },
    { value: "en" as const, label: tr("langEn") },
  ];

  const syncLabel = syncError
    ? tr("syncFailed")
    : lastSync
      ? tr("lastSync", { time: lastSync })
      : "";

  const settingsActive = settingsOpen;
  const themeLabel = theme === "dark" ? tr("themeLight") : tr("themeDark");
  const showHotUpdate = Boolean((hasRemoteUpdate || hotUpdating) && onHotUpdate);
  const hotUpdateTooltip = latestVersionLabel
    ? updateCompatible
      ? tr("topHotUpdateVersionTooltip", { version: latestVersionLabel })
      : tr("topHotUpdateIncompatTooltip", { version: latestVersionLabel })
    : remoteCommitShort
      ? `${tr("topHotUpdateTooltip")} (${remoteCommitShort})`
      : tr("topHotUpdateTooltip");

  const syncHeaderGlass = (el: HTMLElement | null) => {
    const header = el?.closest("header");
    if (header) followGlass(header);
  };

  const renderHotUpdateButton = (size: "sm" | "md") => {
    if (!showHotUpdate || !onHotUpdate) return null;
    const revealText = hotUpdating
      ? tr("hotUpdatingShort")
      : latestVersionLabel
        ? size === "md"
          ? tr("topHotUpdateVersionReveal", { version: latestVersionLabel })
          : latestVersionLabel
        : tr("topHotUpdateReveal");
    const keepOpen = hotUpdating || Boolean(latestVersionLabel);
    const toneClass = !updateCompatible && !hotUpdating
      ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-neutral-950"
      : "bg-[#007AFF] text-white dark:bg-[#0A84FF]";
    return (
      <GlassButtonGroup
        aria-label={tr("hotUpdateTitle")}
        size={size}
        material="tinted"
        disabled={hotUpdating}
        data-testid="topbar-hot-update"
        className={`${size === "sm" ? "h-8 !p-0.5" : "h-10 !p-1"} shrink-0 ${toneClass}`}
      >
        <GlassButtonGroupItem
          reveal={revealText}
          title={hotUpdateTooltip}
          disabled={hotUpdating}
          style={keepOpen ? ({ "--glass-open": 1 } as CSSProperties) : undefined}
          onPointerEnter={(e) => syncHeaderGlass(e.currentTarget)}
          onPointerLeave={(e) => syncHeaderGlass(e.currentTarget)}
          onFocus={(e) => syncHeaderGlass(e.currentTarget)}
          onBlur={(e) => syncHeaderGlass(e.currentTarget)}
          onClick={() => void Promise.resolve(onHotUpdate()).catch(() => {})}
        >
          <HugeiconsIcon icon={Download01Icon} />
        </GlassButtonGroupItem>
      </GlassButtonGroup>
    );
  };

  if (isWideHeader) {
    return (
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--lg-border)] px-4">
        {/* Leading: Brand logo + Liquid Glass display title */}
        <div className="flex min-w-0 items-center">
          <div className="orch-brand-trigger inline-flex h-10 cursor-pointer items-center gap-2.5 select-none">
            <OrchLogo size="md" />
            <span className="orch-brand-title truncate py-0.5 text-[16px]">
              {tr("appTitle")}
            </span>
          </div>
        </div>

        {/* Center: Primary navigation tabs (40px row) */}
        <GlassTabs
          aria-label={tr("appTitle")}
          size="md"
          value={domain}
          onValueChange={(val) => onDomainChange(val)}
          options={domainOptions}
          className="shrink-0"
        />

        {/* Trailing: Sync status + right-aligned 中 / En switcher + unified glass utility controls (40px row) */}
        <div className="flex items-center gap-2">
          {syncLabel && (
            <span
              className={`hidden text-[11.5px] tabular-nums whitespace-nowrap xl:inline ${
                syncError ? "font-medium text-[var(--lg-kind-removed)]" : "text-[var(--lg-muted-fg)]"
              }`}
            >
              {syncLabel}
            </span>
          )}
          {renderHotUpdateButton("md")}
          <GlassTabs
            aria-label={tr("langSwitchAria")}
            size="md"
            value={lang}
            onValueChange={onLangChange}
            options={langOptions}
            className="shrink-0 [&_[role=radio]]:!px-3"
          />
          <GlassButtonGroup
            aria-label={tr("settingsTooltip")}
            size="md"
            material="clear"
            className="h-10 !p-[3px]"
          >
            <GlassButtonGroupItem
              aria-label={tr("refreshTooltip")}
              title={tr("refreshTooltip")}
              onClick={onRefresh}
              className="!px-0"
            >
              <HugeiconsIcon icon={Refresh01Icon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label={themeLabel}
              title={themeLabel}
              onClick={onToggleTheme}
              className="!px-0"
            >
              <HugeiconsIcon icon={theme === "dark" ? Sun01Icon : Moon02Icon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label={tr("settingsTooltip")}
              title={tr("settingsTooltip")}
              aria-pressed={settingsActive}
              onClick={onToggleSettings}
              className={`!px-0 ${settingsActive ? "text-[var(--lg-primary)]" : ""}`}
            >
              <HugeiconsIcon icon={SlidersHorizontalIcon} />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      </header>
    );
  }

  /* Compact / AUX_PANE header: Row 1 (Brand left, 中/En + utility icons right-aligned), Row 2 (domain GlassTabs) */
  return (
    <header className="relative z-20 flex shrink-0 flex-col gap-2 border-b border-[var(--lg-border)] px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="orch-brand-trigger inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 select-none">
          <OrchLogo size="sm" />
          <span className="orch-brand-title truncate py-0.5 text-[14.5px]">
            {tr("appTitle")}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {renderHotUpdateButton("sm")}
          <GlassTabs
            aria-label={tr("langSwitchAria")}
            size="sm"
            value={lang}
            onValueChange={onLangChange}
            options={langOptions}
            className="h-8 shrink-0 !gap-0.5 !p-0.5 [&_[role=radio]]:!px-2.5 [&_[role=radio]]:!text-[11.5px]"
          />

          <GlassButtonGroup
            aria-label={tr("settingsTooltip")}
            size="sm"
            material="clear"
            className="h-8 shrink-0 !p-px"
          >
            <GlassButtonGroupItem
              aria-label={tr("refreshTooltip")}
              title={tr("refreshTooltip")}
              onClick={onRefresh}
              className="!px-0"
            >
              <HugeiconsIcon icon={Refresh01Icon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label={themeLabel}
              title={themeLabel}
              onClick={onToggleTheme}
              className="!px-0"
            >
              <HugeiconsIcon icon={theme === "dark" ? Sun01Icon : Moon02Icon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label={tr("settingsTooltip")}
              title={tr("settingsTooltip")}
              aria-pressed={settingsActive}
              onClick={onToggleSettings}
              className={`!px-0 ${settingsActive ? "text-[var(--lg-primary)]" : ""}`}
            >
              <HugeiconsIcon icon={SlidersHorizontalIcon} />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <GlassTabs
          aria-label={tr("appTitle")}
          size="sm"
          value={domain}
          onValueChange={(val) => onDomainChange(val)}
          options={domainOptions}
          className="w-full [&>[role=radio]]:flex-1"
        />
      </div>
    </header>
  );
}
