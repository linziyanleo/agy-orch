import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  Archive02Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  ChevronRightIcon,
  CleanIcon,
  Clock01Icon,
  CommandLineIcon,
  CpuIcon,
  File02Icon,
  FileSearchIcon,
  GitBranchIcon,
  HistoryIcon,
  Message01Icon,
  Route02Icon,
  Search01Icon,
  Shield02Icon,
  SlidersHorizontalIcon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useEffect, useMemo, useRef, useState } from "react";
import { ParentReportRow, useParentGroupActivity } from "@/components/ParentActivityPanel";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassPopupSurface,
  GlassTabs,
  useGlassPopup,
} from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassPopupContext } from "@/components/liquid-glass/glass-popup";
import { SwipeArchiveCard } from "@/components/SwipeArchiveCard";
import { BackendLogo } from "@/lib/brand-icons";
import { formatExecStatus, formatRoundLabel } from "@/lib/formatters";
import type {
  ArchiveFilter,
  BackendProfileRecord,
  CodexThreadSummary,
  ParentReportSelection,
  RunScope,
  RunSummary,
  UiLang,
} from "@/types";

export const COMMAND_META: Record<string, { labelKey: string; icon: typeof CommandLineIcon }> = {
  "review-changes": { labelKey: "commandReview", icon: FileSearchIcon },
  "review-plan": { labelKey: "commandPlan", icon: File02Icon },
  delegate: { labelKey: "commandDelegate", icon: Route02Icon },
  dispatch: { labelKey: "commandDispatch", icon: CommandLineIcon },
};

export function getCommandLabel(command: string, tr: (k: string) => string): string {
  return COMMAND_META[command] ? tr(COMMAND_META[command].labelKey) : command;
}

export function getScopeLabel(scope: RunScope, tr: (k: string) => string): string {
  const map: Record<RunScope, string> = {
    conversation: "scopeConversation",
    workspace: "scopeWorkspace",
    unassigned: "scopeUnassigned",
    all: "scopeEverywhere",
  };
  return tr(map[scope]);
}

function getShortScopeLabel(scope: RunScope, tr: (k: string) => string): string {
  const map: Record<RunScope, string> = {
    conversation: "scopeShortConversation",
    workspace: "scopeShortWorkspace",
    unassigned: "scopeShortUnassigned",
    all: "scopeShortAll",
  };
  return tr(map[scope]);
}

function getHumanRunTitle(run: RunSummary): string {
  if ((!run.goalTitle || run.goalTitle === run.taskId) && run.taskScope) {
    return run.taskScope;
  }
  return run.goalTitle || run.taskId;
}

function computeCommonTaskPrefix(rows: RunSummary[]): string {
  if (rows.length < 2) return "";
  const splitRows = rows.map((r) => r.taskId.split("-"));
  const minParts = Math.min(...splitRows.map((p) => p.length));
  if (minParts <= 1) return "";
  const shared: string[] = [];
  for (let i = 0; i < minParts - 1; i++) {
    const seg = splitRows[0][i];
    if (!seg || splitRows.some((p) => p[i] !== seg)) break;
    shared.push(seg);
  }
  return shared.length > 0 ? `${shared.join("-")}-` : "";
}

function formatShortTime(iso: string, lang: UiLang): string {
  const d = new Date(iso);
  return Number.isFinite(+d)
    ? d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })
    : "";
}

function StatusGlyph({ status, tr }: { status: string; tr: (key: string) => string }) {
  const title = formatExecStatus(status, tr);
  if (status === "completed" || status === "succeeded") {
    return (
      <span className="shrink-0 text-[var(--lg-kind-new)]" title={title}>
        <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-3.5" />
      </span>
    );
  }
  if (status === "running") {
    return (
      <span className="inline-flex size-3.5 shrink-0 items-center justify-center" title={title}>
        <span className="status-pulse inline-block size-2 rounded-full bg-[var(--lg-primary)] ring-4 ring-[var(--lg-primary)]/20" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="shrink-0 text-[var(--lg-kind-removed)]" title={title}>
        <HugeiconsIcon icon={CancelCircleIcon} className="size-3.5" />
      </span>
    );
  }
  if (status === "cancelled") {
    return (
      <span className="shrink-0 text-[var(--lg-muted-fg)]" title={title}>
        <HugeiconsIcon icon={StopIcon} className="size-3.5" />
      </span>
    );
  }
  return (
    <span className="shrink-0 text-[var(--lg-muted-fg)]" title={title}>
      <HugeiconsIcon icon={Clock01Icon} className="size-3.5" />
    </span>
  );
}

export interface RunsSidebarProps {
  lang: UiLang;
  runs: RunSummary[];
  scopeRuns: RunSummary[];
  threads: CodexThreadSummary[];
  backends: BackendProfileRecord[];
  selectedRunId: string | null;
  selectedReport?: ParentReportSelection | null;
  runScope: RunScope;
  runCommandFilter: string;
  runAgentFilter: string;
  archiveFilter: ArchiveFilter;
  archivedCount: number;
  staleCount: number;
  runQuery: string;
  syncError: string;
  onRunQueryChange: (q: string) => void;
  onChangeFilter: (scope: RunScope, command: string) => void;
  onAgentFilterChange: (agent: string) => void;
  onArchiveFilterChange: (next: ArchiveFilter) => void;
  onRequestCleanStale: () => void;
  onRequestArchiveRun: (run: RunSummary) => void;
  onRestoreRun: (runId: string) => void;
  onSelectRun: (runId: string, review?: boolean) => void;
  onSelectParentReport: (report: ParentReportSelection) => void;
  onReviewThread: (threadId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function RunsSidebar({
  lang,
  runs,
  scopeRuns,
  threads,
  backends,
  selectedRunId,
  selectedReport = null,
  runScope,
  runCommandFilter,
  runAgentFilter,
  archiveFilter,
  archivedCount,
  staleCount,
  runQuery,
  syncError,
  onRunQueryChange,
  onChangeFilter,
  onAgentFilterChange,
  onArchiveFilterChange,
  onRequestCleanStale,
  onRequestArchiveRun,
  onRestoreRun,
  onSelectRun,
  onSelectParentReport,
  onReviewThread,
  tr,
}: RunsSidebarProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterPopup = useGlassPopup({ opening: "stretch", tempo: "quick" });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !document.querySelector('[role="dialog"], [role="alertdialog"]') &&
        target &&
        !target.matches("input,textarea,select,[contenteditable=true]")
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const query = runQuery.trim().toLocaleLowerCase();

  const hits = useMemo(() => {
    const byAgent =
      runAgentFilter === "all"
        ? runs
        : runs.filter((r) => (r.backend || "codex") === runAgentFilter);
    if (!query) return byAgent;
    return byAgent.filter((r) =>
      [r.goalTitle, r.taskScope, r.taskId, r.runId, r.backend, r.command, getCommandLabel(r.command, tr)].some((v) =>
        String(v || "")
          .toLocaleLowerCase()
          .includes(query),
      ),
    );
  }, [runs, runAgentFilter, query, tr]);

  const hiddenBlocking = useMemo(() => {
    const hitIds = new Set(hits.map((r) => r.runId));
    return scopeRuns.reduce(
      (n, r) => n + (hitIds.has(r.runId) ? 0 : r.findingCounts?.unresolvedBlocking || 0),
      0,
    );
  }, [hits, scopeRuns]);

  const activeFilterCount =
    (runCommandFilter !== "all" ? 1 : 0) +
    (runAgentFilter !== "all" ? 1 : 0) +
    (archiveFilter !== "active" ? 1 : 0);
  const filtered = Boolean(query || runCommandFilter !== "all" || runAgentFilter !== "all");

  const agentOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of backends) {
      map.set(b.name, b.display_name || b.displayName || b.name);
    }
    for (const r of scopeRuns) {
      if (r.backend && !map.has(r.backend)) map.set(r.backend, r.backend);
    }
    if (runAgentFilter !== "all" && !map.has(runAgentFilter)) {
      map.set(runAgentFilter, runAgentFilter);
    }
    return [
      {
        value: "all",
        label: tr("agentAll"),
        icon: <HugeiconsIcon icon={CpuIcon} className="size-3.5 opacity-70" />,
        badge: runs.length,
      },
      ...Array.from(map.entries()).map(([name, display]) => ({
        value: name,
        label: display,
        icon: <BackendLogo backend={name} className="size-3.5" />,
        badge: runs.filter((r) => (r.backend || "codex") === name).length,
      })),
    ];
  }, [backends, scopeRuns, runs, runAgentFilter, tr]);

  const cmdOptions = useMemo(() => {
    const entries = new Set<string>([
      ...Object.keys(COMMAND_META),
      ...scopeRuns.map((r) => r.command),
      runCommandFilter,
    ]);
    entries.delete("all");
    return [
      { value: "all", label: tr("cmdAll"), count: scopeRuns.length },
      ...Array.from(entries, (v) => ({
        value: v,
        label: getCommandLabel(v, tr),
        count: v === runCommandFilter ? runs.length : scopeRuns.filter((r) => r.command === v).length,
      })),
    ];
  }, [scopeRuns, runs.length, runCommandFilter, tr]);

  const blocked = useMemo(
    () => (archiveFilter === "archived" ? [] : hits.filter((r) => (r.findingCounts?.unresolvedBlocking || 0) > 0)),
    [hits, archiveFilter],
  );
  const approvalThreads = useMemo(
    () => (archiveFilter === "archived" ? [] : threads.filter((t) => (t.pendingApprovalsCount || 0) > 0)),
    [threads, archiveFilter],
  );

  const { groups, parents, duplicates } = useMemo(() => {
    const g = new Map<string, RunSummary[]>();
    const p = new Map<string, RunSummary[]>();
    const dups = new Map<string, number>();
    const blockedIds = new Set(blocked.map((r) => r.runId));

    for (const run of hits) {
      const title = getHumanRunTitle(run);
      dups.set(title, (dups.get(title) || 0) + 1);
      if (blockedIds.has(run.runId)) continue;

      if (run.conversationId && (run.groupProgress?.total ?? 0) > 1) {
        const siblings = p.get(run.conversationId) || [];
        siblings.push(run);
        p.set(run.conversationId, siblings);
        continue;
      }

      const date = new Date(run.startedAt);
      const key =
        run.executionStatus === "running"
          ? "running"
          : Number.isFinite(+date)
            ? date.toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" })
            : "—";
      const list = g.get(key) || [];
      list.push(run);
      g.set(key, list);
    }
    return { groups: g, parents: p, duplicates: dups };
  }, [hits, blocked, lang]);

  const runningRows = groups.get("running") || [];
  const dateGroups = Array.from(groups.entries()).filter(([k]) => k !== "running");

  const attentionCount =
    blocked.reduce((n, r) => n + (r.findingCounts?.unresolvedBlocking || 0), 0) +
    approvalThreads.reduce((n, t) => n + (t.pendingApprovalsCount || 0), 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Compact Single-Row Liquid Glass Search & Filter Toolbar */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--lg-border)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <GlassInput
              ref={searchInputRef}
              size="sm"
              type="search"
              aria-label={tr("runSearch")}
              placeholder={tr("runSearch")}
              clearLabel={tr("clearSearch")}
              value={runQuery}
              onValueChange={(next) => onRunQueryChange(next)}
              start={<HugeiconsIcon icon={Search01Icon} />}
              end={
                !runQuery ? (
                  <kbd className="rounded border border-[var(--lg-border-strong)] px-1.5 font-mono text-[10px] opacity-60">
                    /
                  </kbd>
                ) : undefined
              }
              className="!w-full"
            />
          </div>

          <Popover>
            <GlassPopupContext.Provider value={filterPopup}>
              <GlassButtonGroup
                size="sm"
                material="tinted"
                className="shrink-0 bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
              >
                <PopoverTrigger
                  render={
                    <GlassButtonGroupItem
                      aria-label={`${tr("filtersBtn")} · ${getScopeLabel(runScope, tr)}`}
                      className="!px-2.5"
                    >
                      <HugeiconsIcon icon={SlidersHorizontalIcon} className="size-3.5 opacity-80" />
                      <span className="max-w-[74px] truncate text-[11.5px] font-medium">
                        {getShortScopeLabel(runScope, tr)}
                      </span>
                      {activeFilterCount > 0 && (
                        <span className="inline-flex size-4 items-center justify-center rounded-full bg-[var(--lg-primary)] font-mono text-[10px] font-semibold text-white tabular-nums">
                          {activeFilterCount}
                        </span>
                      )}
                    </GlassButtonGroupItem>
                  }
                />
              </GlassButtonGroup>

              <PopoverContent
                data-glass-popup=""
                data-glass-skip=""
                align="end"
                side="bottom"
                sideOffset={8}
                className="group/glass z-50 w-72 max-w-[calc(100vw-1rem)] rounded-2xl p-3 text-[12px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900"
              >
                <GlassPopupSurface popup={filterPopup} />
                <GlassPopupContext.Provider value={null}>
                  <div data-glass-list="" className="flex flex-col gap-3">
                    {/* 1. Scope */}
                    <div className="space-y-1.5">
                      <div className="px-0.5 text-[11px] font-semibold opacity-70">{tr("scopeLabel")}</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(["conversation", "workspace", "unassigned", "all"] as RunScope[]).map((sc) => {
                          const active = runScope === sc;
                          return (
                            <button
                              key={sc}
                              type="button"
                              onClick={() => onChangeFilter(sc, runCommandFilter)}
                              className={`cursor-pointer truncate rounded-xl border px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                                active
                                  ? "border-[var(--lg-primary)]/45 bg-[var(--lg-primary)]/14 font-semibold text-[var(--lg-primary)]"
                                  : "border-current/10 bg-current/[0.04] hover:bg-current/[0.08]"
                              }`}
                            >
                              {getShortScopeLabel(sc, tr)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Command */}
                    <div className="space-y-1.5">
                      <div className="px-0.5 text-[11px] font-semibold opacity-70">{tr("commandLabel")}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {cmdOptions.map((opt) => {
                          const active = opt.value === runCommandFilter;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => onChangeFilter(runScope, opt.value)}
                              className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2 py-1 text-[11.5px] transition-colors ${
                                active
                                  ? "border-[var(--lg-primary)]/45 bg-[var(--lg-primary)]/14 font-semibold text-[var(--lg-primary)]"
                                  : "border-current/10 bg-current/[0.04] hover:bg-current/[0.08]"
                              }`}
                            >
                              <span>{opt.label}</span>
                              <span className="font-mono text-[10px] opacity-65 tabular-nums">{opt.count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 3. Agent */}
                    <div className="space-y-1.5">
                      <div className="px-0.5 text-[11px] font-semibold opacity-70">{tr("agentFilterLabel")}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {agentOptions.map((opt) => {
                          const active = opt.value === runAgentFilter;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => onAgentFilterChange(opt.value)}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2 py-1 text-[11.5px] transition-colors ${
                                active
                                  ? "border-[var(--lg-primary)]/45 bg-[var(--lg-primary)]/14 font-semibold text-[var(--lg-primary)]"
                                  : "border-current/10 bg-current/[0.04] hover:bg-current/[0.08]"
                              }`}
                            >
                              {opt.icon}
                              <span>{opt.label}</span>
                              <span className="font-mono text-[10px] opacity-65 tabular-nums">{opt.badge}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 4. Archive State + Clear */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <GlassTabs
                        aria-label={tr("filterArchived")}
                        size="sm"
                        value={archiveFilter}
                        onValueChange={onArchiveFilterChange}
                        className="shrink-0 [&>[role=radio]]:!px-2.5 [&>[role=radio]]:!text-[11px]"
                        options={[
                          { value: "active" as const, label: tr("filterActive") },
                          {
                            value: "archived" as const,
                            label: (
                              <span className="inline-flex items-center gap-1">
                                {tr("filterArchived")}
                                {archivedCount > 0 && (
                                  <span className="font-mono text-[10px] opacity-65 tabular-nums">{archivedCount}</span>
                                )}
                              </span>
                            ),
                          },
                        ]}
                      />
                      {(filtered || archiveFilter !== "active") && (
                        <button
                          type="button"
                          onClick={() => {
                            onRunQueryChange("");
                            onChangeFilter(runScope, "all");
                            onAgentFilterChange("all");
                            if (archiveFilter !== "active") onArchiveFilterChange("active");
                          }}
                          className="cursor-pointer text-[11px] font-medium text-[var(--lg-primary)] hover:underline"
                        >
                          {tr("clearFilters")}
                        </button>
                      )}
                    </div>
                  </div>
                </GlassPopupContext.Provider>
              </PopoverContent>
            </GlassPopupContext.Provider>
          </Popover>
        </div>

        {/* One-click Clean Stale Reviews (shown only when stale reviews exist in Active view) */}
        {archiveFilter === "active" && staleCount > 0 && (
          <GlassButton
            size="sm"
            material="tinted"
            className="w-full justify-center bg-amber-500 text-neutral-950 dark:bg-amber-400 dark:text-neutral-950"
            icon={<HugeiconsIcon icon={CleanIcon} />}
            iconPosition="start"
            onClick={onRequestCleanStale}
          >
            {tr("cleanStaleCount", { n: staleCount })}
          </GlassButton>
        )}
      </div>

      {/* Scrollable Runs Index */}
      <div className="side-nav-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-2.5 py-2.5">
        {syncError && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--lg-kind-removed)]/35 bg-[var(--lg-kind-removed)]/10 px-3 py-2 text-[12px] text-[var(--lg-kind-removed)]"
          >
            {tr("syncFailed")} · {syncError}
          </div>
        )}

        {filtered && (
          <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] text-[var(--lg-muted-fg)]">
            <span>{tr("resultCount", { n: hits.length })}</span>
            <button
              type="button"
              onClick={() => {
                onRunQueryChange("");
                onChangeFilter(runScope, "all");
                onAgentFilterChange("all");
              }}
              className="cursor-pointer font-medium text-[var(--lg-primary)] hover:underline"
            >
              {tr("clearFilters")}
            </button>
          </div>
        )}

        {hiddenBlocking > 0 && filtered && (
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-[11.5px] text-amber-800 dark:text-amber-300">
            <HugeiconsIcon icon={Alert02Icon} className="size-3.5 shrink-0" />
            <span>{tr("hiddenBlocking", { n: hiddenBlocking })}</span>
          </div>
        )}

        {/* Needs Attention Queue — Compact Liquid Glass Amber Rows */}
        {(blocked.length > 0 || approvalThreads.length > 0) && (
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-[var(--lg-fg)]">
              <span>{tr("needsAttention")}</span>
              <span className="font-mono text-[10.5px] font-medium text-[var(--lg-muted-fg)] tabular-nums">
                {attentionCount}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              {blocked.map((r) => {
                const detail = [
                  tr("badgeBlocking", { n: r.findingCounts?.unresolvedBlocking || 0 }),
                  getCommandLabel(r.command, tr),
                  r.freshnessStatus === "stale_by_code_change" ? tr("badgeStale") : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <SwipeArchiveCard
                    key={r.runId}
                    variant="compact"
                    tone="amber"
                    selected={selectedRunId === r.runId && !selectedReport}
                    archived={false}
                    actionLabel={tr("archiveBtn")}
                    releaseLabel={tr("swipeReleaseArchive")}
                    handleHint={tr("swipeHandleArchiveHint")}
                    title={`${getHumanRunTitle(r)} · ${r.runId}`}
                    onClick={() => onSelectRun(r.runId, true)}
                    onSwipeAction={() => onRequestArchiveRun(r)}
                  >
                    <div className="grid grid-cols-[16px_minmax(0,1fr)_14px] items-center gap-2 px-2.5 py-1.5">
                      <HugeiconsIcon icon={Alert02Icon} className="size-3.5 text-amber-600 dark:text-amber-400" />
                      <span className="min-w-0">
                        <strong className="block truncate text-[12px] font-semibold text-[var(--lg-fg)]">
                          {getHumanRunTitle(r)}
                        </strong>
                        <small className="block truncate text-[11px] text-[var(--lg-muted-fg)]">{detail}</small>
                      </span>
                      <HugeiconsIcon
                        icon={ChevronRightIcon}
                        className="size-3.5 text-[var(--lg-muted-fg)] transition-opacity duration-150 group-hover/swipe:opacity-0"
                      />
                    </div>
                  </SwipeArchiveCard>
                );
              })}
              {approvalThreads.map((t) => (
                <button
                  key={t.threadId}
                  type="button"
                  onClick={() => onReviewThread(t.threadId)}
                  className="grid w-full cursor-pointer grid-cols-[16px_minmax(0,1fr)_14px] items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/[0.09] px-2.5 py-1.5 text-left backdrop-blur-md transition-colors hover:border-amber-500/50 hover:bg-amber-500/[0.13]"
                >
                  <HugeiconsIcon icon={Clock01Icon} className="size-3.5 text-amber-600 dark:text-amber-400" />
                  <span className="min-w-0">
                    <strong className="block truncate text-[12px] font-semibold text-[var(--lg-fg)]">
                      {t.title}
                    </strong>
                    <small className="block truncate text-[11px] text-[var(--lg-muted-fg)]">
                      {tr("badgePendingApprovals", { n: t.pendingApprovalsCount })}
                    </small>
                  </span>
                  <HugeiconsIcon icon={ChevronRightIcon} className="size-3.5 text-[var(--lg-muted-fg)]" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Multi-Task Parent Groups */}
        {Array.from(parents, ([parent, rows]) => (
          <ParentRunGroup
            key={parent}
            parent={parent}
            rows={rows}
            forceExpand={Boolean(query)}
            duplicates={duplicates}
            selectedRunId={selectedRunId}
            selectedReport={selectedReport}
            lang={lang}
            archiveFilter={archiveFilter}
            onSelectRun={onSelectRun}
            onSelectParentReport={onSelectParentReport}
            onRequestArchiveRun={onRequestArchiveRun}
            onRestoreRun={onRestoreRun}
            tr={tr}
          />
        ))}

        {/* Running Now */}
        {runningRows.length > 0 && (
          <RunGroup
            title={tr("runningNow")}
            rows={runningRows}
            duplicates={duplicates}
            selectedRunId={selectedRunId}
            selectedReport={selectedReport}
            lang={lang}
            archiveFilter={archiveFilter}
            onSelectRun={onSelectRun}
            onRequestArchiveRun={onRequestArchiveRun}
            onRestoreRun={onRestoreRun}
            tr={tr}
          />
        )}

        {/* Historical Date Groups */}
        {dateGroups.map(([dateLabel, rows]) => (
          <RunGroup
            key={dateLabel}
            title={dateLabel}
            rows={rows}
            duplicates={duplicates}
            selectedRunId={selectedRunId}
            selectedReport={selectedReport}
            lang={lang}
            archiveFilter={archiveFilter}
            onSelectRun={onSelectRun}
            onRequestArchiveRun={onRequestArchiveRun}
            onRestoreRun={onRestoreRun}
            tr={tr}
          />
        ))}

        {/* Empty State */}
        {hits.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-3 px-3 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-2xl border border-[var(--lg-border-strong)] bg-[var(--lg-surface)] text-[var(--lg-muted-fg)]">
              <HugeiconsIcon icon={archiveFilter === "archived" ? Archive02Icon : Search01Icon} className="size-5" />
            </span>
            <div className="space-y-1">
              <p className="text-[13.5px] font-semibold text-[var(--lg-fg)]">
                {archiveFilter === "archived"
                  ? tr("emptyArchivedRuns")
                  : tr(filtered ? "noMatches" : "emptyRunsListTitle")}
              </p>
              <p className="text-[12px] text-[var(--lg-muted-fg)]">
                {getScopeLabel(runScope, tr)} ·{" "}
                {runCommandFilter === "all" ? tr("cmdAll") : getCommandLabel(runCommandFilter, tr)}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {filtered && (
                <GlassButton
                  size="sm"
                  onClick={() => {
                    onRunQueryChange("");
                    onChangeFilter(runScope, "all");
                    onAgentFilterChange("all");
                  }}
                >
                  {tr("clearFilters")}
                </GlassButton>
              )}
              {runScope !== "all" && (
                <GlassButton
                  size="sm"
                  onClick={() =>
                    onChangeFilter(runScope === "conversation" ? "workspace" : "all", runCommandFilter)
                  }
                >
                  {tr("widenScope")}
                </GlassButton>
              )}
            </div>
          </div>
        )}

        {runs.length >= 50 && (
          <p className="px-1 pt-1 text-[11px] text-[var(--lg-muted-fg)]">{tr("recentRunsLimit")}</p>
        )}
      </div>
    </div>
  );
}

function ParentRunGroup({
  parent,
  rows,
  forceExpand,
  duplicates,
  selectedRunId,
  selectedReport,
  lang,
  archiveFilter,
  onSelectRun,
  onSelectParentReport,
  onRequestArchiveRun,
  onRestoreRun,
  tr,
}: {
  parent: string;
  rows: RunSummary[];
  forceExpand: boolean;
  duplicates: Map<string, number>;
  selectedRunId: string | null;
  selectedReport: ParentReportSelection | null;
  lang: UiLang;
  archiveFilter: ArchiveFilter;
  onSelectRun: (runId: string) => void;
  onSelectParentReport: (report: ParentReportSelection) => void;
  onRequestArchiveRun: (run: RunSummary) => void;
  onRestoreRun: (runId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const isCurrentConversation = rows.some((r) => r.matchSource === "conversation");
  const [open, setOpen] = useState(() =>
    isCurrentConversation || rows.some((r) => r.executionStatus === "running"),
  );
  const prevCurrentConversationRef = useRef(isCurrentConversation);
  useEffect(() => {
    if (isCurrentConversation && !prevCurrentConversationRef.current) {
      setOpen(true);
    }
    prevCurrentConversationRef.current = isCurrentConversation;
  }, [isCurrentConversation]);
  const expanded = forceExpand || open;

  const progress = rows[0]?.groupProgress;
  const completed = progress?.completed ?? rows.filter((r) => r.executionStatus === "completed").length;
  const total = progress?.total ?? rows.length;
  const hasRunning = rows.some((r) => r.executionStatus === "running");
  const parentReportCursor = rows[0]?.parentReportCursor || "";

  const { activity } = useParentGroupActivity(
    rows[0].runId,
    `${completed}/${total}:${parentReportCursor}`,
    hasRunning,
  );
  const groupTitle = activity?.title || tr("parentTaskGroup", { id: parent.slice(0, 8) });

  const { sharedBackend, sharedCommand, sharedTime, commonPrefix } = useMemo(() => {
    const first = rows[0];
    const sameBackend = first?.backend && rows.every((r) => r.backend === first.backend) ? first.backend : "";
    const sameCmd = first?.command && rows.every((r) => r.command === first.command) ? first.command : "";
    const times = rows.map((r) => formatShortTime(r.startedAt, lang)).filter(Boolean);
    const firstTime = times.at(-1) || "";
    const lastTime = times[0] || "";
    const timeLabel = !firstTime ? "" : firstTime === lastTime ? firstTime : `${firstTime}–${lastTime}`;
    return {
      sharedBackend: sameBackend,
      sharedCommand: sameCmd,
      sharedTime: timeLabel,
      commonPrefix: computeCommonTaskPrefix(rows),
    };
  }, [rows, lang]);

  const progressBadgeCls = hasRunning
    ? "bg-[var(--lg-primary)]/12 text-[var(--lg-primary)]"
    : completed === total
      ? "bg-emerald-500/12 text-[var(--lg-kind-new)]"
      : "bg-[var(--lg-muted)] text-[var(--lg-muted-fg)]";

  return (
    <section className="flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-[var(--lg-hover)]"
      >
        <span className="flex min-w-0 flex-1 items-start gap-1.5">
          <HugeiconsIcon
            icon={ChevronRightIcon}
            className={`mt-0.5 size-3.5 shrink-0 text-[var(--lg-muted-fg)] transition-transform duration-150 ${
              expanded ? "rotate-90" : ""
            }`}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-semibold text-[var(--lg-fg)]" title={groupTitle}>
              {groupTitle}
            </span>
            {(sharedBackend || sharedCommand || sharedTime) && (
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--lg-muted-fg)]">
                {sharedBackend && (
                  <span className="inline-flex items-center gap-1">
                    <BackendLogo backend={sharedBackend} className="size-3" />
                    <span>{sharedBackend}</span>
                  </span>
                )}
                {sharedCommand && (
                  <>
                    {sharedBackend && <span>·</span>}
                    <span>{getCommandLabel(sharedCommand, tr)}</span>
                  </>
                )}
                {sharedTime && (
                  <>
                    {(sharedBackend || sharedCommand) && <span>·</span>}
                    <span className="font-mono tabular-nums">{sharedTime}</span>
                  </>
                )}
              </span>
            )}
          </span>
        </span>
        <span
          className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums ${progressBadgeCls}`}
        >
          {completed}/{total}
        </span>
      </button>

      {expanded && (
        <div className="flex flex-col gap-1 pl-1">
          {(activity?.reports || []).map((report) => (
            <ParentReportRow
              key={report.name}
              report={report}
              selected={
                selectedReport?.conversationId === parent && selectedReport?.reportName === report.name
              }
              onClick={() =>
                onSelectParentReport({
                  runId: rows[0].runId,
                  conversationId: parent,
                  parentTitle: groupTitle,
                  reportName: report.name,
                  summary: report.summary,
                  cwd: rows[0].effectiveCwd || rows[0].cwd,
                  completedCount: completed,
                  totalCount: total,
                  reportCursor: parentReportCursor,
                })
              }
              tr={tr}
            />
          ))}

          {rows.map((run) => (
            <RunRowCard
              key={run.runId}
              run={run}
              inGroup
              commonPrefix={commonPrefix}
              sharedBackend={sharedBackend}
              sharedCommand={sharedCommand}
              duplicates={duplicates}
              selected={selectedRunId === run.runId && !selectedReport}
              lang={lang}
              archiveFilter={archiveFilter}
              onSelectRun={onSelectRun}
              onRequestArchiveRun={onRequestArchiveRun}
              onRestoreRun={onRestoreRun}
              tr={tr}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function RunGroup({
  title,
  rows,
  duplicates,
  selectedRunId,
  selectedReport,
  lang,
  archiveFilter,
  onSelectRun,
  onRequestArchiveRun,
  onRestoreRun,
  tr,
}: {
  title: string;
  rows: RunSummary[];
  duplicates: Map<string, number>;
  selectedRunId: string | null;
  selectedReport: ParentReportSelection | null;
  lang: UiLang;
  archiveFilter: ArchiveFilter;
  onSelectRun: (runId: string) => void;
  onRequestArchiveRun: (run: RunSummary) => void;
  onRestoreRun: (runId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between px-1.5 pt-0.5 text-[11px] font-semibold text-[var(--lg-muted-fg)]">
        <span>{title}</span>
        <span className="font-mono text-[10.5px] font-medium tabular-nums">{rows.length}</span>
      </div>
      <div className="flex flex-col gap-1">
        {rows.map((run) => (
          <RunRowCard
            key={run.runId}
            run={run}
            inGroup={false}
            duplicates={duplicates}
            selected={selectedRunId === run.runId && !selectedReport}
            lang={lang}
            archiveFilter={archiveFilter}
            onSelectRun={onSelectRun}
            onRequestArchiveRun={onRequestArchiveRun}
            onRestoreRun={onRestoreRun}
            tr={tr}
          />
        ))}
      </div>
    </section>
  );
}

function RunRowCard({
  run,
  inGroup,
  commonPrefix = "",
  sharedBackend = "",
  sharedCommand = "",
  duplicates,
  selected,
  lang,
  archiveFilter,
  onSelectRun,
  onRequestArchiveRun,
  onRestoreRun,
  tr,
}: {
  run: RunSummary;
  inGroup: boolean;
  commonPrefix?: string;
  sharedBackend?: string;
  sharedCommand?: string;
  duplicates: Map<string, number>;
  selected: boolean;
  lang: UiLang;
  archiveFilter: ArchiveFilter;
  onSelectRun: (runId: string) => void;
  onRequestArchiveRun: (run: RunSummary) => void;
  onRestoreRun: (runId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const titleText = getHumanRunTitle(run);
  const shortTaskId =
    commonPrefix && run.taskId.startsWith(commonPrefix)
      ? run.taskId.slice(commonPrefix.length)
      : run.taskId;
  const timeText = formatShortTime(run.startedAt, lang);
  const CmdIcon = COMMAND_META[run.command]?.icon || CommandLineIcon;
  const roundLabel = formatRoundLabel(run.round, run.maxRounds, tr);
  const isArchived = archiveFilter === "archived" || Boolean(run.archived);

  const showCommand = !inGroup || !sharedCommand;
  const showBackend = !inGroup || !sharedBackend;
  const showExceptions =
    Boolean(roundLabel) ||
    Boolean(run.changedFilesCount) ||
    Boolean(run.worktreePath) ||
    run.freshnessStatus === "stale_by_code_change" ||
    Boolean(run.boundaryViolation) ||
    Boolean(run.linkedThreadId) ||
    (!inGroup && run.takeoverBlockedReason === "missing_directory") ||
    (duplicates.get(titleText) || 0) > 1;
  const showSecondMetaLine = !inGroup || showCommand || showBackend || showExceptions;

  const tooltip = [titleText, run.taskScope !== titleText ? run.taskScope : "", run.taskId, run.runId]
    .filter(Boolean)
    .join(" · ");

  return (
    <SwipeArchiveCard
      variant="compact"
      archived={isArchived}
      selected={selected}
      ariaCurrent={selected ? "true" : undefined}
      title={tooltip}
      actionLabel={isArchived ? tr("unarchiveBtn") : tr("archiveBtn")}
      releaseLabel={isArchived ? tr("swipeReleaseRestore") : tr("swipeReleaseArchive")}
      handleHint={isArchived ? tr("swipeHandleRestoreHint") : tr("swipeHandleArchiveHint")}
      onClick={() => onSelectRun(run.runId)}
      onSwipeAction={() => {
        if (isArchived) {
          onRestoreRun(run.runId);
        } else {
          onRequestArchiveRun(run);
        }
      }}
    >
      <div className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-1.5">
        <StatusGlyph status={run.executionStatus} tr={tr} />
        <span className="min-w-0">
          <strong className="block truncate text-[12px] font-medium text-[var(--lg-fg)]">
            {titleText}
          </strong>
          {showSecondMetaLine && (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--lg-muted-fg)]">
              {showCommand && (
                <span className="inline-flex items-center gap-1">
                  <HugeiconsIcon icon={CmdIcon} className="size-3" />
                  {getCommandLabel(run.command, tr)}
                </span>
              )}
              {showBackend && run.backend && (
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                  <BackendLogo backend={run.backend} className="size-3" />
                  {run.backend}
                </span>
              )}
              {roundLabel && <span className="text-[10.5px]">{roundLabel}</span>}
              {Boolean(run.changedFilesCount) && (
                <span className="inline-flex items-center gap-0.5">
                  <HugeiconsIcon icon={File02Icon} className="size-3" />
                  {tr("badgeFiles", { n: run.changedFilesCount })}
                </span>
              )}
              {Boolean(run.worktreePath) && (
                <span className="inline-flex items-center gap-0.5">
                  <HugeiconsIcon icon={GitBranchIcon} className="size-3" />
                  {tr("badgeWorktree")}
                </span>
              )}
              {run.freshnessStatus === "stale_by_code_change" && (
                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                  <HugeiconsIcon icon={HistoryIcon} className="size-3" />
                  {tr("badgeStale")}
                </span>
              )}
              {run.boundaryViolation && (
                <span className="inline-flex items-center gap-0.5 text-[var(--lg-kind-removed)]">
                  <HugeiconsIcon icon={Shield02Icon} className="size-3" />
                  {tr("badgeOutOfScope")}
                </span>
              )}
              {Boolean(run.linkedThreadId) && (
                <span className="inline-flex items-center gap-0.5 text-[var(--lg-primary)]">
                  <HugeiconsIcon icon={Message01Icon} className="size-3" />
                  {tr("badgeTakenOver")}
                </span>
              )}
              {!inGroup && run.takeoverBlockedReason === "missing_directory" && (
                <span className="rounded bg-[var(--lg-muted)] px-1 py-px text-[10px] text-[var(--lg-muted-fg)]">
                  {tr("badgeDirCleaned")}
                </span>
              )}
              {(duplicates.get(titleText) || 0) > 1 && (
                <code className="font-mono text-[10px] opacity-75">{run.runId}</code>
              )}
            </span>
          )}
          {run.executionStatus === "running" && run.liveActivity?.summary && (
            <span className="shimmer-text mt-0.5 block truncate text-[11px]">{run.liveActivity.summary}</span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {inGroup ? (
            <>
              {run.takeoverBlockedReason === "missing_directory" && (
                <span className="rounded bg-[var(--lg-muted)] px-1.5 py-px text-[10px] text-[var(--lg-muted-fg)] transition-opacity duration-150 group-focus-within/swipe:opacity-0 group-hover/swipe:hidden">
                  {tr("badgeDirCleaned")}
                </span>
              )}
              <code className="hidden font-mono text-[10px] text-[var(--lg-muted-fg)] group-hover/swipe:mr-11 group-hover/swipe:inline">
                {shortTaskId}
              </code>
            </>
          ) : (
            <time
              dateTime={run.startedAt}
              className="font-mono text-[10.5px] text-[var(--lg-muted-fg)] tabular-nums transition-opacity duration-150 group-focus-within/swipe:opacity-0 group-hover/swipe:opacity-0"
            >
              {timeText}
            </time>
          )}
        </span>
      </div>
    </SwipeArchiveCard>
  );
}
