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
  Layers01Icon,
  Message01Icon,
  Route02Icon,
  Search01Icon,
  Shield02Icon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { GlassFilterDropdown } from "@/components/GlassFilterDropdown";
import { ParentActivityPanel } from "@/components/ParentActivityPanel";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { SwipeArchiveCard } from "@/components/SwipeArchiveCard";
import { BackendLogo } from "@/lib/brand-icons";
import { formatExecStatus, formatRoundLabel } from "@/lib/formatters";
import type { ArchiveFilter, BackendProfileRecord, CodexThreadSummary, RunScope, RunSummary, UiLang } from "@/types";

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

function StatusGlyph({ status, tr }: { status: string; tr: (key: string) => string }) {
  const title = formatExecStatus(status, tr);
  if (status === "completed" || status === "succeeded") {
    return (
      <span className="mt-0.5 text-[var(--lg-kind-new)]" title={title}>
        <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-4" />
      </span>
    );
  }
  if (status === "running") {
    return (
      <span className="mt-0.5 text-[var(--lg-primary)]" title={title}>
        <span className="status-pulse inline-block size-2.5 rounded-full bg-[var(--lg-primary)] ring-4 ring-[var(--lg-primary)]/20" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="mt-0.5 text-[var(--lg-kind-removed)]" title={title}>
        <HugeiconsIcon icon={CancelCircleIcon} className="size-4" />
      </span>
    );
  }
  if (status === "cancelled") {
    return (
      <span className="mt-0.5 text-[var(--lg-muted-fg)]" title={title}>
        <HugeiconsIcon icon={StopIcon} className="size-4" />
      </span>
    );
  }
  return (
    <span className="mt-0.5 text-[var(--lg-muted-fg)]" title={title}>
      <HugeiconsIcon icon={Clock01Icon} className="size-4" />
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
  onReviewThread,
  tr,
}: RunsSidebarProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);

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

  const currentAgentOption = agentOptions.find((o) => o.value === runAgentFilter) || agentOptions[0];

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
    const parents = new Map<string, RunSummary[]>();
    const dups = new Map<string, number>();
    for (const run of hits) {
      const title = run.goalTitle || run.taskId;
      dups.set(title, (dups.get(title) || 0) + 1);
      if (run.conversationId && run.groupProgress) {
        const siblings = parents.get(run.conversationId) || [];
        siblings.push(run);
        parents.set(run.conversationId, siblings);
        continue;
      }
      if ((run.findingCounts?.unresolvedBlocking || 0) > 0) continue;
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
    return { groups: g, parents, duplicates: dups };
  }, [hits, lang]);

  const runningRows = groups.get("running") || [];
  const dateGroups = Array.from(groups.entries()).filter(([k]) => k !== "running");

  const attentionCount =
    blocked.reduce((n, r) => n + (r.findingCounts?.unresolvedBlocking || 0), 0) +
    approvalThreads.reduce((n, t) => n + (t.pendingApprovalsCount || 0), 0);

  const currentCmdLabel = cmdOptions.find((o) => o.value === runCommandFilter)?.label || runCommandFilter;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search & Glass Filter Row (generous 14px padding prevents Glass hover clipping) */}
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--lg-border)] p-3.5">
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
              <kbd className="rounded border border-[var(--lg-border-strong)] px-1.5 font-mono text-[10.5px] opacity-60">
                /
              </kbd>
            ) : undefined
          }
          className="!w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <GlassFilterDropdown
            fullWidth
            align="start"
            value={runScope}
            onValueChange={(v) => onChangeFilter(v as RunScope, runCommandFilter)}
            triggerIcon={<HugeiconsIcon icon={Layers01Icon} className="size-3.5" />}
            triggerLabel={getScopeLabel(runScope, tr)}
            ariaLabel={`${tr("scopeLabel")} · ${getScopeLabel(runScope, tr)}`}
            options={(["conversation", "workspace", "unassigned", "all"] as RunScope[]).map((sc) => ({
              value: sc,
              label: getScopeLabel(sc, tr),
            }))}
          />

          <GlassFilterDropdown
            fullWidth
            align="end"
            value={runCommandFilter}
            onValueChange={(v) => onChangeFilter(runScope, v)}
            triggerIcon={<HugeiconsIcon icon={CommandLineIcon} className="size-3.5" />}
            triggerLabel={currentCmdLabel}
            ariaLabel={`${tr("commandLabel")} · ${currentCmdLabel}`}
            options={cmdOptions.map((opt) => ({
              value: opt.value,
              label: opt.label,
              badge: opt.count,
            }))}
          />
        </div>

        {/* Balanced row: Active/Archived segmented tabs on left, Agent dropdown on right */}
        <div className="flex items-center justify-between gap-2">
          <GlassTabs
            aria-label={tr("filterArchived")}
            size="sm"
            value={archiveFilter}
            onValueChange={onArchiveFilterChange}
            className="shrink-0 [&>[role=radio]]:!px-2.5 [&>[role=radio]]:!text-[11.5px]"
            options={[
              { value: "active" as const, label: tr("filterActive") },
              {
                value: "archived" as const,
                label: (
                  <span className="inline-flex items-center gap-1">
                    {tr("filterArchived")}
                    {archivedCount > 0 && (
                      <span className="font-mono text-[10.5px] opacity-65 tabular-nums">{archivedCount}</span>
                    )}
                  </span>
                ),
              },
            ]}
          />

          <GlassFilterDropdown
            align="end"
            value={runAgentFilter}
            onValueChange={onAgentFilterChange}
            triggerIcon={
              runAgentFilter === "all" ? (
                <HugeiconsIcon icon={CpuIcon} className="size-3.5" />
              ) : (
                <BackendLogo backend={runAgentFilter} className="size-3.5" />
              )
            }
            triggerLabel={currentAgentOption?.label || tr("agentAll")}
            ariaLabel={`${tr("agentFilterLabel")} · ${currentAgentOption?.label || tr("agentAll")}`}
            options={agentOptions}
            className="min-w-0"
          />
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
      <div className="side-nav-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-2.5">
        {syncError && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--lg-kind-removed)]/35 bg-[var(--lg-kind-removed)]/10 px-3 py-2 text-[12px] text-[var(--lg-kind-removed)]"
          >
            {tr("syncFailed")} · {syncError}
          </div>
        )}

        {filtered && (
          <div className="flex items-center justify-between gap-2 px-1 text-[12px] text-[var(--lg-muted-fg)]">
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
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-[12px] text-amber-800 dark:text-amber-300">
            <HugeiconsIcon icon={Alert02Icon} className="size-4 shrink-0" />
            <span>{tr("hiddenBlocking", { n: hiddenBlocking })}</span>
          </div>
        )}

        {/* Needs Attention Queue — Liquid Glass Swipeable Cards */}
        {(blocked.length > 0 || approvalThreads.length > 0) && (
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1 pt-1 text-[11.5px] font-semibold text-[var(--lg-fg)]">
              <span>{tr("needsAttention")}</span>
              <span className="font-mono text-[11px] font-medium text-[var(--lg-muted-fg)] tabular-nums">
                {attentionCount}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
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
                    tone="amber"
                    selected={selectedRunId === r.runId}
                    archived={false}
                    actionLabel={tr("archiveBtn")}
                    releaseLabel={tr("swipeReleaseArchive")}
                    handleHint={tr("swipeHandleArchiveHint")}
                    title={`${r.goalTitle || r.taskId} · ${r.runId}`}
                    onClick={() => onSelectRun(r.runId, true)}
                    onSwipeAction={() => onRequestArchiveRun(r)}
                  >
                    <div className="grid grid-cols-[18px_minmax(0,1fr)_16px] items-start gap-2.5 px-3 py-2.5">
                      <HugeiconsIcon icon={Alert02Icon} className="mt-0.5 size-4 text-amber-600 dark:text-amber-400" />
                      <span className="min-w-0">
                        <strong className="block truncate text-[12.5px] font-semibold text-[var(--lg-fg)]">
                          {r.goalTitle || r.taskId}
                        </strong>
                        <small className="mt-0.5 block text-[11.5px] text-[var(--lg-muted-fg)]">{detail}</small>
                      </span>
                      <HugeiconsIcon
                        icon={ChevronRightIcon}
                        className="mt-0.5 size-4 text-[var(--lg-muted-fg)] transition-opacity duration-150 group-hover/swipe:opacity-0"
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
                  className="grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)_16px] items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/[0.09] px-3 py-2.5 text-left shadow-[0_1px_4px_rgba(245,158,11,0.08),inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-md transition-colors hover:border-amber-500/50 hover:bg-amber-500/[0.13]"
                >
                  <HugeiconsIcon icon={Clock01Icon} className="mt-0.5 size-4 text-amber-600 dark:text-amber-400" />
                  <span className="min-w-0">
                    <strong className="block truncate text-[12.5px] font-semibold text-[var(--lg-fg)]">
                      {t.title}
                    </strong>
                    <small className="mt-0.5 block text-[11.5px] text-[var(--lg-muted-fg)]">
                      {tr("badgePendingApprovals", { n: t.pendingApprovalsCount })}
                    </small>
                  </span>
                  <HugeiconsIcon icon={ChevronRightIcon} className="mt-0.5 size-4 text-[var(--lg-muted-fg)]" />
                </button>
              ))}
            </div>
          </section>
        )}

        {Array.from(parents, ([parent, rows]) => (
          <RunGroup
            key={parent}
            title={tr("parentTaskGroup", { id: parent.slice(0, 8) })}
            parent={parent}
            rows={rows}
            duplicates={duplicates}
            selectedRunId={selectedRunId}
            lang={lang}
            archiveFilter={archiveFilter}
            onSelectRun={onSelectRun}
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

        <p className="px-1 pt-2 text-[11.5px] text-[var(--lg-muted-fg)]">{tr("recentRunsLimit")}</p>
      </div>
    </div>
  );
}

function RunGroup({
  title,
  parent,
  rows,
  duplicates,
  selectedRunId,
  lang,
  archiveFilter,
  onSelectRun,
  onRequestArchiveRun,
  onRestoreRun,
  tr,
}: {
  title: string;
  parent?: string;
  rows: RunSummary[];
  duplicates: Map<string, number>;
  selectedRunId: string | null;
  lang: UiLang;
  archiveFilter: ArchiveFilter;
  onSelectRun: (runId: string) => void;
  onRequestArchiveRun: (run: RunSummary) => void;
  onRestoreRun: (runId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const progress = parent && rows[0].groupProgress;
  const [parentTitle, setParentTitle] = useState("");
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between px-1 pt-1.5 text-[11.5px] font-semibold text-[var(--lg-muted-fg)]">
        <span title={parent}>{parentTitle || title}</span>
        <span className="text-[11px] font-medium tabular-nums">{progress ? tr("taskGroupProgress", progress) : rows.length}</span>
      </div>
      {parent && <ParentActivityPanel rows={rows} lang={lang} tr={tr} onTitle={setParentTitle} />}
      <div className="flex flex-col gap-2">
        {rows.map((run) => {
          const titleText = run.goalTitle || run.taskId;
          const selected = selectedRunId === run.runId;
          const timestamp = new Date(run.startedAt);
          const timeText = Number.isFinite(+timestamp)
            ? timestamp.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })
            : "";
          const CmdIcon = COMMAND_META[run.command]?.icon || CommandLineIcon;
          const roundLabel = formatRoundLabel(run.round, run.maxRounds, tr);
          const isArchived = archiveFilter === "archived" || Boolean(run.archived);

          return (
            <SwipeArchiveCard
              key={run.runId}
              archived={isArchived}
              selected={selected}
              ariaCurrent={selected ? "true" : undefined}
              title={`${titleText} · ${run.runId}`}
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
              <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-2.5 px-3 py-2.5">
                <StatusGlyph status={run.executionStatus} tr={tr} />
                <span className="min-w-0">
                  <strong className="block truncate text-[12.5px] font-semibold text-[var(--lg-fg)]">
                    {titleText}
                  </strong>
                  {run.taskScope && <small className="mt-0.5 block break-words text-[11.5px] text-[var(--lg-muted-fg)]">{run.taskScope}</small>}
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--lg-muted-fg)]">
                    <span className="inline-flex items-center gap-1">
                      <HugeiconsIcon icon={CmdIcon} className="size-3.5" />
                      {getCommandLabel(run.command, tr)}
                    </span>
                    {run.backend && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                        <BackendLogo backend={run.backend} className="size-3" />
                        {run.backend}
                      </span>
                    )}
                    {roundLabel && (
                      <span className="inline-flex items-center gap-1 text-[11px]">
                        {roundLabel}
                      </span>
                    )}
                    {Boolean(run.changedFilesCount) && (
                      <span className="inline-flex items-center gap-1">
                        <HugeiconsIcon icon={File02Icon} className="size-3" />
                        {tr("badgeFiles", { n: run.changedFilesCount })}
                      </span>
                    )}
                    {Boolean(run.worktreePath) && (
                      <span className="inline-flex items-center gap-1">
                        <HugeiconsIcon icon={GitBranchIcon} className="size-3" />
                        {tr("badgeWorktree")}
                      </span>
                    )}
                    {run.freshnessStatus === "stale_by_code_change" && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                        <HugeiconsIcon icon={HistoryIcon} className="size-3" />
                        {tr("badgeStale")}
                      </span>
                    )}
                    {run.boundaryViolation && (
                      <span className="inline-flex items-center gap-1 text-[var(--lg-kind-removed)]">
                        <HugeiconsIcon icon={Shield02Icon} className="size-3" />
                        {tr("badgeOutOfScope")}
                      </span>
                    )}
                    {Boolean(run.linkedThreadId) && (
                      <span className="inline-flex items-center gap-1 text-[var(--lg-primary)]">
                        <HugeiconsIcon icon={Message01Icon} className="size-3" />
                        {tr("badgeTakenOver")}
                      </span>
                    )}
                    {(duplicates.get(titleText) || 0) > 1 && (
                      <code className="font-mono text-[10.5px] opacity-75">{run.runId}</code>
                    )}
                  </span>
                  {run.executionStatus === "running" && run.liveActivity?.summary && (
                    <span className="shimmer-text mt-1 block truncate text-[11.5px]">{run.liveActivity.summary}</span>
                  )}
                </span>
                <time
                  dateTime={run.startedAt}
                  className="font-mono text-[11px] text-[var(--lg-muted-fg)] tabular-nums transition-opacity duration-150 group-focus-within/swipe:opacity-0 group-hover/swipe:opacity-0"
                >
                  {timeText}
                </time>
              </div>
            </SwipeArchiveCard>
          );
        })}
      </div>
    </section>
  );
}
