import { HugeiconsIcon } from "@hugeicons/react";
import {
  AiChat02Icon,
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
import { OrchMark } from "@/lib/brand-icons";
import type { DomainTab, ThemeMode, UiLang } from "@/types";

export interface TopBarProps {
  lang: UiLang;
  onLangChange: (next: UiLang) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  domain: DomainTab;
  onDomainChange: (next: DomainTab) => void;
  onToggleSettings: () => void;
  onRefresh: () => void;
  unresolvedBlocking: number;
  pendingApprovals: number;
  syncError: string;
  lastSync: string;
  isWideHeader: boolean;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function TopBar({
  lang,
  onLangChange,
  theme,
  onToggleTheme,
  domain,
  onDomainChange,
  onToggleSettings,
  onRefresh,
  unresolvedBlocking,
  pendingApprovals,
  syncError,
  lastSync,
  isWideHeader,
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

  const settingsActive = domain === "settings";
  const themeLabel = theme === "dark" ? tr("themeLight") : tr("themeDark");

  if (isWideHeader) {
    return (
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-3.5">
        {/* Leading: Brand title + direct inline 中 / En glass switcher */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2 select-none">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--primary)] shadow-xs">
              <OrchMark className="size-4" />
            </span>
            <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--foreground)]">
              {tr("appTitle")}
            </span>
          </div>
          <GlassTabs
            aria-label={tr("langSwitchAria")}
            size="md"
            value={lang}
            onValueChange={onLangChange}
            options={langOptions}
            className="shrink-0"
          />
        </div>

        {/* Center: Primary navigation tabs (40px row) */}
        <GlassTabs
          aria-label={tr("appTitle")}
          size="md"
          value={domain === "settings" ? null : domain}
          onValueChange={(val) => onDomainChange(val)}
          options={domainOptions}
          className="shrink-0"
        />

        {/* Trailing: Sync status + unified glass utility controls (40px row) */}
        <div className="flex items-center gap-2.5">
          {syncLabel && (
            <span
              className={`hidden text-[11.5px] tabular-nums whitespace-nowrap xl:inline ${
                syncError ? "font-medium text-[var(--kind-removed)]" : "text-[var(--muted-foreground)]"
              }`}
            >
              {syncLabel}
            </span>
          )}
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
              className={`!px-0 ${settingsActive ? "text-[var(--primary)]" : ""}`}
            >
              <HugeiconsIcon icon={SlidersHorizontalIcon} />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      </header>
    );
  }

  /* Compact / AUX_PANE header: Row 1 (32px controls), Row 2 (36px domain GlassTabs alone) */
  return (
    <header className="relative z-20 flex shrink-0 flex-col gap-2 border-b border-[var(--border)] px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex min-w-0 items-center gap-1.5 select-none">
            <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--primary)]">
              <OrchMark className="size-3.5" />
            </span>
            <span className="truncate text-[13px] font-semibold tracking-[-0.015em] text-[var(--foreground)]">
              {tr("appTitle")}
            </span>
          </div>
          <GlassButtonGroup
            aria-label={tr("langSwitchAria")}
            size="sm"
            material="clear"
            className="h-8 shrink-0 !p-px"
          >
            <GlassButtonGroupItem
              aria-pressed={lang === "zh-CN"}
              onClick={() => onLangChange("zh-CN")}
              className={`!px-2.5 text-[11.5px] ${
                lang === "zh-CN" ? "font-bold text-[var(--primary)]" : "opacity-60"
              }`}
            >
              {tr("langZh")}
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-pressed={lang === "en"}
              onClick={() => onLangChange("en")}
              className={`!px-2.5 text-[11.5px] ${
                lang === "en" ? "font-bold text-[var(--primary)]" : "opacity-60"
              }`}
            >
              {tr("langEn")}
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>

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
            className={`!px-0 ${settingsActive ? "text-[var(--primary)]" : ""}`}
          >
            <HugeiconsIcon icon={SlidersHorizontalIcon} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      <div className="flex items-center justify-between gap-2">
        <GlassTabs
          aria-label={tr("appTitle")}
          size="sm"
          value={domain === "settings" ? null : domain}
          onValueChange={(val) => onDomainChange(val)}
          options={domainOptions}
          className="w-full [&>[role=radio]]:flex-1"
        />
      </div>
    </header>
  );
}
