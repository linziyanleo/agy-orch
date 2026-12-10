import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  Clock01Icon,
  CommandLineIcon,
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
import { useEffect, useMemo, useRef } from "react";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
} from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuTrigger,
} from "@/components/liquid-glass/glass-menu";
import type { CodexThreadSummary, RunScope, RunSummary, UiLang } from "@/types";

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
    all: "scopeEverywhere",
  };
  return tr(map[scope]);
}

function StatusGlyph({ status }: { status: string }) {
  if (status === "completed" || status === "succeeded") {
    return (
      <span className="mt-0.5 text-[var(--kind-new)]" title={status}>
        <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-4" />
      </span>
    );
  }
  if (status === "running") {
    return (
      <span className="mt-0.5 text-[var(--primary)]" title={status}>
        <span className="status-pulse inline-block size-2.5 rounded-full bg-[var(--primary)] ring-4 ring-[var(--primary)]/20" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="mt-0.5 text-[var(--kind-removed)]" title={status}>
        <HugeiconsIcon icon={CancelCircleIcon} className="size-4" />
      </span>
    );
  }
  if (status === "cancelled") {
    return (
      <span className="mt-0.5 text-[var(--muted-foreground)]" title={status}>
        <HugeiconsIcon icon={StopIcon} className="size-4" />
      </span>
    );
  }
  return (
    <span className="mt-0.5 text-[var(--muted-foreground)]" title={status}>
      <HugeiconsIcon icon={Clock01Icon} className="size-4" />
    </span>
  );
}

export interface RunsSidebarProps {
  lang: UiLang;
  runs: RunSummary[];
  scopeRuns: RunSummary[];
  threads: CodexThreadSummary[];
  selectedRunId: string | null;
  runScope: RunScope;
  runCommandFilter: string;
  runQuery: string;
  syncError: string;
  onRunQueryChange: (q: string) => void;
  onChangeFilter: (scope: RunScope, command: string) => void;
  onSelectRun: (runId: string, review?: boolean) => void;
  onReviewThread: (threadId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function RunsSidebar({
  lang,
  runs,
  scopeRuns,
  threads,
  selectedRunId,
  runScope,
  runCommandFilter,
  runQuery,
  syncError,
  onRunQueryChange,
  onChangeFilter,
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
    if (!query) return runs;
    return runs.filter((r) =>
      [r.goalTitle, r.taskId, r.runId, r.command, getCommandLabel(r.command, tr)].some((v) =>
        String(v || "")
          .toLocaleLowerCase()
          .includes(query),
      ),
    );
  }, [runs, query, tr]);

  const hiddenBlocking = useMemo(() => {
    const hitIds = new Set(hits.map((r) => r.runId));
    return scopeRuns.reduce(
      (n, r) => n + (hitIds.has(r.runId) ? 0 : r.findingCounts?.unresolvedBlocking || 0),
      0,
    );
  }, [hits, scopeRuns]);

  const filtered = Boolean(query || runCommandFilter !== "all");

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

  const blocked = useMemo(() => hits.filter((r) => (r.findingCounts?.unresolvedBlocking || 0) > 0), [hits]);
  const approvalThreads = useMemo(() => threads.filter((t) => (t.pendingApprovalsCount || 0) > 0), [threads]);

  const { groups, duplicates } = useMemo(() => {
    const g = new Map<string, RunSummary[]>();
    const dups = new Map<string, number>();
    for (const run of hits) {
      const title = run.goalTitle || run.taskId;
      dups.set(title, (dups.get(title) || 0) + 1);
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
    return { groups: g, duplicates: dups };
  }, [hits, lang]);

  const runningRows = groups.get("running") || [];
  const dateGroups = Array.from(groups.entries()).filter(([k]) => k !== "running");

  const attentionCount =
    blocked.reduce((n, r) => n + (r.findingCounts?.unresolvedBlocking || 0), 0) +
    approvalThreads.reduce((n, t) => n + (t.pendingApprovalsCount || 0), 0);

  const currentCmdLabel = cmdOptions.find((o) => o.value === runCommandFilter)?.label || runCommandFilter;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search & Glass Filter Row */}
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--border)] p-3">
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
              <kbd className="rounded border border-[var(--border-strong)] px-1.5 font-mono text-[10.5px] opacity-60">
                /
              </kbd>
            ) : undefined
          }
          className="!w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <GlassMenu tempo="quick">
            <GlassButtonGroup
              size="sm"
              material="tinted"
              className="w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100 [&>button]:w-full"
            >
              <GlassMenuTrigger asChild>
                <GlassButtonGroupItem
                  aria-label={`${tr("scopeLabel")} · ${getScopeLabel(runScope, tr)}`}
                  className="w-full !justify-between !px-3"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <HugeiconsIcon icon={Layers01Icon} className="size-3.5 shrink-0 opacity-70" />
                    <span className="truncate text-[12px]">{getScopeLabel(runScope, tr)}</span>
                  </span>
                  <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 shrink-0 opacity-60" />
                </GlassButtonGroupItem>
              </GlassMenuTrigger>
            </GlassButtonGroup>
            <GlassMenuContent align="start">
              <GlassMenuRadioGroup
                value={runScope}
                onValueChange={(v) => onChangeFilter(v as RunScope, runCommandFilter)}
              >
                {(["conversation", "workspace", "all"] as RunScope[]).map((sc) => (
                  <GlassMenuRadioItem key={sc} value={sc}>
                    {getScopeLabel(sc, tr)}
                  </GlassMenuRadioItem>
                ))}
              </GlassMenuRadioGroup>
            </GlassMenuContent>
          </GlassMenu>

          <GlassMenu tempo="quick">
            <GlassButtonGroup
              size="sm"
              material="tinted"
              className="w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100 [&>button]:w-full"
            >
              <GlassMenuTrigger asChild>
                <GlassButtonGroupItem
                  aria-label={`${tr("commandLabel")} · ${currentCmdLabel}`}
                  className="w-full !justify-between !px-3"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <HugeiconsIcon icon={CommandLineIcon} className="size-3.5 shrink-0 opacity-70" />
                    <span className="truncate text-[12px]">{currentCmdLabel}</span>
                  </span>
                  <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 shrink-0 opacity-60" />
                </GlassButtonGroupItem>
              </GlassMenuTrigger>
            </GlassButtonGroup>
            <GlassMenuContent align="end">
              <GlassMenuRadioGroup
                value={runCommandFilter}
                onValueChange={(v) => onChangeFilter(runScope, v)}
              >
                {cmdOptions.map((opt) => (
                  <GlassMenuRadioItem key={opt.value} value={opt.value}>
                    <span className="flex-1 truncate">{opt.label}</span>
                    <span className="ml-2 font-mono text-[11px] opacity-60 tabular-nums">{opt.count}</span>
                  </GlassMenuRadioItem>
                ))}
              </GlassMenuRadioGroup>
            </GlassMenuContent>
          </GlassMenu>
        </div>
      </div>

      {/* Scrollable Runs Index */}
      <div className="side-nav-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-2.5">
        {syncError && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--kind-removed)]/35 bg-[var(--kind-removed)]/10 px-3 py-2 text-[12px] text-[var(--kind-removed)]"
          >
            {tr("syncFailed")} · {syncError}
          </div>
        )}

        {filtered && (
          <div className="flex items-center justify-between gap-2 px-1 text-[12px] text-[var(--muted-foreground)]">
            <span>{tr("resultCount", { n: hits.length })}</span>
            <button
              type="button"
              onClick={() => {
                onRunQueryChange("");
                onChangeFilter(runScope, "all");
              }}
              className="cursor-pointer font-medium text-[var(--primary)] hover:underline"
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

        {/* Needs Attention Queue */}
        {(blocked.length > 0 || approvalThreads.length > 0) && (
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-1 pt-1 text-[11.5px] font-semibold text-[var(--foreground)]">
              <span>{tr("needsAttention")}</span>
              <span className="font-mono text-[11px] font-medium text-[var(--muted-foreground)] tabular-nums">
                {attentionCount}
              </span>
            </div>
            <div className="overflow-hidden rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] dark:bg-amber-400/[0.08]">
              {blocked.map((r) => {
                const detail = [
                  tr("badgeBlocking", { n: r.findingCounts?.unresolvedBlocking || 0 }),
                  getCommandLabel(r.command, tr),
                  r.freshnessStatus === "stale_by_code_change" ? tr("badgeStale") : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <button
                    key={r.runId}
                    type="button"
                    onClick={() => onSelectRun(r.runId, true)}
                    className="grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)_16px] items-start gap-2.5 border-b border-amber-500/20 px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-[var(--hover)]"
                  >
                    <HugeiconsIcon icon={Alert02Icon} className="mt-0.5 size-4 text-amber-600 dark:text-amber-400" />
                    <span className="min-w-0">
                      <strong className="block truncate text-[12.5px] font-semibold text-[var(--foreground)]">
                        {r.goalTitle || r.taskId}
                      </strong>
                      <small className="mt-0.5 block text-[11.5px] text-[var(--muted-foreground)]">{detail}</small>
                    </span>
                    <HugeiconsIcon icon={ChevronRightIcon} className="mt-0.5 size-4 text-[var(--muted-foreground)]" />
                  </button>
                );
              })}
              {approvalThreads.map((t) => (
                <button
                  key={t.threadId}
                  type="button"
                  onClick={() => onReviewThread(t.threadId)}
                  className="grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)_16px] items-start gap-2.5 border-b border-amber-500/20 px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-[var(--hover)]"
                >
                  <HugeiconsIcon icon={Clock01Icon} className="mt-0.5 size-4 text-amber-600 dark:text-amber-400" />
                  <span className="min-w-0">
                    <strong className="block truncate text-[12.5px] font-semibold text-[var(--foreground)]">
                      {t.title}
                    </strong>
                    <small className="mt-0.5 block text-[11.5px] text-[var(--muted-foreground)]">
                      {tr("badgePendingApprovals", { n: t.pendingApprovalsCount })}
                    </small>
                  </span>
                  <HugeiconsIcon icon={ChevronRightIcon} className="mt-0.5 size-4 text-[var(--muted-foreground)]" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Running Now */}
        {runningRows.length > 0 && (
          <RunGroup
            title={tr("runningNow")}
            rows={runningRows}
            duplicates={duplicates}
            selectedRunId={selectedRunId}
            lang={lang}
            onSelectRun={onSelectRun}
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
            onSelectRun={onSelectRun}
            tr={tr}
          />
        ))}

        {/* Empty State */}
        {hits.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-3 px-3 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--muted-foreground)]">
              <HugeiconsIcon icon={Search01Icon} className="size-5" />
            </span>
            <div className="space-y-1">
              <p className="text-[13.5px] font-semibold text-[var(--foreground)]">
                {tr(filtered ? "noMatches" : "emptyRunsListTitle")}
              </p>
              <p className="text-[12px] text-[var(--muted-foreground)]">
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

        <p className="px-1 pt-2 text-[11.5px] text-[var(--muted-foreground)]">{tr("recentRunsLimit")}</p>
      </div>
    </div>
  );
}

function RunGroup({
  title,
  rows,
  duplicates,
  selectedRunId,
  lang,
  onSelectRun,
  tr,
}: {
  title: string;
  rows: RunSummary[];
  duplicates: Map<string, number>;
  selectedRunId: string | null;
  lang: UiLang;
  onSelectRun: (runId: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between px-1 pt-1.5 text-[11.5px] font-semibold text-[var(--muted-foreground)]">
        <span>{title}</span>
        <span className="font-mono text-[11px] font-medium tabular-nums">{rows.length}</span>
      </div>
      <div className="flex flex-col gap-1">
        {rows.map((run) => {
          const titleText = run.goalTitle || run.taskId;
          const selected = selectedRunId === run.runId;
          const timestamp = new Date(run.startedAt);
          const timeText = Number.isFinite(+timestamp)
            ? timestamp.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })
            : "";
          const CmdIcon = COMMAND_META[run.command]?.icon || CommandLineIcon;

          return (
            <button
              key={run.runId}
              type="button"
              aria-current={selected ? "true" : undefined}
              title={`${titleText} · ${run.runId}`}
              onClick={() => onSelectRun(run.runId)}
              className={`grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                selected
                  ? "border-[var(--primary)]/45 bg-[var(--selection)]"
                  : "border-transparent bg-transparent hover:border-[var(--border)] hover:bg-[var(--hover)]"
              }`}
            >
              <StatusGlyph status={run.executionStatus} />
              <span className="min-w-0">
                <strong className="block truncate text-[12.5px] font-semibold text-[var(--foreground)]">
                  {titleText}
                </strong>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--muted-foreground)]">
                  <span className="inline-flex items-center gap-1">
                    <HugeiconsIcon icon={CmdIcon} className="size-3.5" />
                    {getCommandLabel(run.command, tr)}
                  </span>
                  {Boolean(run.round) && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                      R{run.round}/{run.maxRounds}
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
                      Worktree
                    </span>
                  )}
                  {run.freshnessStatus === "stale_by_code_change" && (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <HugeiconsIcon icon={HistoryIcon} className="size-3" />
                      {tr("badgeStale")}
                    </span>
                  )}
                  {run.boundaryViolation && (
                    <span className="inline-flex items-center gap-1 text-[var(--kind-removed)]">
                      <HugeiconsIcon icon={Shield02Icon} className="size-3" />
                      {tr("badgeOutOfScope")}
                    </span>
                  )}
                  {Boolean(run.linkedThreadId) && (
                    <span className="inline-flex items-center gap-1 text-[var(--primary)]">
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
                className="font-mono text-[11px] text-[var(--muted-foreground)] tabular-nums"
              >
                {timeText}
              </time>
            </button>
          );
        })}
      </div>
    </section>
  );
}
