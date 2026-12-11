import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  Archive02Icon,
  ArrowLeft02Icon,
  ChevronDownIcon,
  CleanIcon,
  CommandLineIcon,
  File02Icon,
  GitBranchIcon,
  HistoryIcon,
  Layers01Icon,
  LinkSquare02Icon,
  Message01Icon,
  Plug01Icon,
  Refresh01Icon,
  RotateClockwiseIcon,
  Search01Icon,
  SentIcon,
  ServerStack01Icon,
  Shield01Icon,
  SparklesIcon,
  StopIcon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { GlassFilterDropdown } from "@/components/GlassFilterDropdown";
import { GlassLoading } from "@/components/GlassLoading";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { openFileInHost } from "@/lib/api";
import { defaultRunTab } from "@/lib/run-detail";
import { useRunEvents } from "@/lib/use-run-events";
import { BackendLogo } from "@/lib/brand-icons";
import {
  formatAcceptanceStatus,
  formatEffortLabel,
  formatEventTitle,
  formatExecStatus,
  formatFreshnessStatus,
  formatRoundLabel,
  formatSandboxLabel,
} from "@/lib/formatters";
import { DiffView, MarkdownView } from "@/lib/markdown";
import { FindingsPanel, type DispositionDraft } from "@/components/FindingsPanel";
import { getCommandLabel } from "@/components/RunsSidebar";
import { RunHistory, RunReport } from "@/components/RunHistory";
import type { FindingFilter, RunDetail, RunSubtab, RunSummary, UiLang } from "@/types";

const EVENT_TYPES: Record<string, { labelKey: string; icon: typeof ServerStack01Icon }> = {
  reasoning: { labelKey: "eventReason", icon: SparklesIcon },
  command_execution: { labelKey: "eventCmd", icon: CommandLineIcon },
  mcp_tool_call: { labelKey: "eventTool", icon: Plug01Icon },
  file_change: { labelKey: "eventFiles", icon: File02Icon },
  agent_message: { labelKey: "eventMsg", icon: Message01Icon },
  error: { labelKey: "eventError", icon: Alert02Icon },
  web_search: { labelKey: "eventSearch", icon: Search01Icon },
  system: { labelKey: "eventSystem", icon: ServerStack01Icon },
};

export interface DiffCacheEntry {
  loading: boolean;
  unifiedDiff?: string;
  error?: string;
}

export interface RunDetailPaneProps {
  run: RunDetail | null;
  selectedRunId: string | null;
  scopeRuns: RunSummary[];
  lang: UiLang;
  isNarrow: boolean;
  showInspector: boolean;
  subtab: RunSubtab;
  findingFilter: FindingFilter;
  eventFilter: string;
  expandedDiffFile: string | null;
  diffCache: Map<string, DiffCacheEntry>;
  disposeDrafts: Map<string, DispositionDraft>;
  syncError: string;
  onBackToList: () => void;
  onSubtabChange: (tab: RunSubtab) => void;
  onFindingFilterChange: (f: FindingFilter) => void;
  onEventFilterChange: (f: string) => void;
  onSelectRound: (runId: string) => void;
  onCancelRun: (runId: string) => void;
  onCheckFreshness: (runId: string) => void;
  onTakeoverRun: (runId: string) => void;
  onOpenLinkedThread: (threadId: string) => void;
  onShareRun: (runId: string) => void;
  onToggleDiff: (runId: string, filePath: string) => void;
  onDraftChange: (runId: string, findingId: string, draft: DispositionDraft) => void;
  onSaveDisposition: (runId: string, findingId: string) => Promise<void>;
  onRequestArchiveRun: (run: RunDetail) => void;
  onRestoreRun: (runId: string) => void;
  onRequestCleanStale: () => void;
  staleCount: number;
  onSwitchToCodex: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function RunDetailPane({
  run,
  selectedRunId,
  scopeRuns,
  lang,
  isNarrow,
  showInspector,
  subtab,
  findingFilter,
  eventFilter,
  expandedDiffFile,
  diffCache,
  disposeDrafts,
  syncError,
  onBackToList,
  onSubtabChange,
  onFindingFilterChange,
  onEventFilterChange,
  onSelectRound,
  onCancelRun,
  onCheckFreshness,
  onTakeoverRun,
  onOpenLinkedThread,
  onShareRun,
  onToggleDiff,
  onDraftChange,
  onSaveDisposition,
  onRequestArchiveRun,
  onRestoreRun,
  onRequestCleanStale,
  staleCount,
  onSwitchToCodex,
  tr,
}: RunDetailPaneProps) {
  const findingsInInspector = showInspector && run?.parsedOutput?.kind === "review";
  const activeTab = findingsInInspector && subtab === "findings" ? defaultRunTab(run.executionStatus) : subtab;
  const stream = useRunEvents(activeTab === "stream" ? run?.runId ?? null : null,
    run?.executionStatus === "running" ? run.liveActivity?.updatedAt : run?.executionStatus);
  const wasRunningRef = useRef(run?.executionStatus === "running");
  const [justFinishedNotice, setJustFinishedNotice] = useState(false);

  useEffect(() => {
    const status = run?.executionStatus;
    if (status === "running") {
      wasRunningRef.current = true;
      setJustFinishedNotice(false);
    } else if (wasRunningRef.current && status) {
      wasRunningRef.current = false;
      setJustFinishedNotice(true);
    }
  }, [run?.executionStatus]);
  if (!run && selectedRunId) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        {isNarrow && (
          <GlassButton
            size="sm"
            aria-label={tr("backToList")}
            title={tr("backToList")}
            className="w-8 !px-0"
            onClick={onBackToList}
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} />
          </GlassButton>
        )}
        <GlassLoading variant="inline" label={syncError || tr("runLoading")} />
      </div>
    );
  }

  if (!run) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-[var(--lg-border-strong)] bg-[var(--lg-surface)] text-[var(--lg-primary)] shadow-xs">
          <HugeiconsIcon icon={Layers01Icon} className="size-6" />
        </span>
        <div className="space-y-1">
          <h2 className="m-0 text-[15px] font-semibold tracking-[-0.015em] text-[var(--lg-fg)]">
            {tr("noSelectedRunTitle")}
          </h2>
          <p className="mx-auto max-w-sm text-[12.5px] leading-relaxed text-[var(--lg-muted-fg)]">
            {tr("noSelectedRunDesc")}
          </p>
        </div>
        <GlassButton
          size="md"
          material="tinted"
          className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
          icon={<HugeiconsIcon icon={Message01Icon} />}
          iconPosition="start"
          onClick={onSwitchToCodex}
        >
          {tr("switchToCodex")}
        </GlassButton>
      </div>
    );
  }

  const findings = run.parsedOutput?.kind === "review" ? run.parsedOutput.findings || [] : [];

  const rounds = scopeRuns
    .filter((r) => r.taskId === run.taskId && r.command === run.command && r.cwd === run.cwd && (r.round || 0) > 0)
    .sort((a, b) => (a.round || 0) - (b.round || 0));

  const events = stream.page?.items || [];
  const eventTypeSet = Array.from(new Set(events.map((e) => e.itemType)));
  const filteredEvents = events.filter((e) => eventFilter === "all" || e.itemType === eventFilter);

  const subtabOptions: Array<{ value: RunSubtab; label: React.ReactNode }> = [
    { value: "overview", label: tr("subtabResult") },
    { value: "stream", label: tr("subtabStream") },
    ...(!findingsInInspector
      ? [
          {
            value: "findings" as const,
            label: (
              <span className="inline-flex items-center gap-1.5">
                {tr("subtabFindings")}
                {findings.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 font-mono text-[10.5px] tabular-nums ${
                      (run.findingCounts?.unresolvedBlocking || 0) > 0
                        ? "bg-rose-500/20 text-rose-600 dark:text-rose-300"
                        : "opacity-65"
                    }`}
                  >
                    {findings.length}
                  </span>
                )}
              </span>
            ),
          },
        ]
      : []),
    {
      value: "diff",
      label: (
        <span className="inline-flex items-center gap-1.5">
          {tr("subtabDiff")}
          {(run.changedFiles?.length || 0) > 0 && (
            <span className="font-mono text-[10.5px] opacity-65 tabular-nums">{run.changedFiles?.length}</span>
          )}
        </span>
      ),
    },
    ...(run.backend === "codex" && run.backendSessionId
      ? [{ value: "history" as const, label: tr("runHistory") }] : []),
  ];

  const outSummary =
    run.parsedOutput?.kind === "review"
      ? run.parsedOutput.summary
      : run.parsedOutput?.kind === "delegate"
        ? run.parsedOutput.summary
        : run.parsedOutput?.kind === "dispatch"
          ? run.parsedOutput.text
          : "";

  const customJson =
    run.parsedOutput?.kind === "custom" ? JSON.stringify(run.parsedOutput.data, null, 2) : "";
  const humanPrimary = Boolean((!run.goalTitle || run.goalTitle === run.taskId) && run.taskScope);
  const displayTitle = humanPrimary ? run.taskScope! : (run.goalTitle || run.taskId);
  const showTaskIdChip = Boolean(run.taskId && displayTitle !== run.taskId);
  const startedTime = new Date(run.startedAt).toLocaleTimeString(lang, {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Detail Header */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--lg-border)] px-4 py-3">
        <div className="flex items-center gap-2">
          {isNarrow && (
            <GlassButton
              size="sm"
              aria-label={tr("backToList")}
              title={tr("backToList")}
              className="w-8 !px-0"
              onClick={onBackToList}
            >
              <HugeiconsIcon icon={ArrowLeft02Icon} />
            </GlassButton>
          )}
          <HugeiconsIcon icon={Task01Icon} className="size-4 shrink-0 text-[var(--lg-primary)]" />
          <h1
            className="m-0 min-w-0 flex-1 truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[var(--lg-fg)]"
            title={displayTitle}
          >
            {displayTitle}
          </h1>
          {showTaskIdChip && (
            <code className="shrink-0 rounded-md border border-[var(--lg-border)] bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--lg-muted-fg)]">
              {run.taskId}
            </code>
          )}
        </div>
        {!humanPrimary && run.taskScope && run.taskScope !== displayTitle && (
          <p className="m-0 line-clamp-2 break-words text-[12px] text-[var(--lg-muted-fg)]">{run.taskScope}</p>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--lg-muted-fg)]">
          <span title={run.command}>{getCommandLabel(run.command, tr)}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[var(--lg-fg)]">
            <BackendLogo backend={run.backend || "codex"} className="size-3.5" />
            <span>
              {run.backend}
              {run.model ? ` (${run.model})` : ""}
            </span>
          </span>
          <span aria-hidden="true">·</span>
          <time
            dateTime={run.startedAt}
            title={new Date(run.startedAt).toLocaleString(lang)}
            className="font-mono text-[11.5px] tabular-nums"
          >
            {startedTime}
          </time>

          {rounds.length > 1 ? (
            <GlassFilterDropdown
              material="clear"
              align="start"
              value={run.runId}
              onValueChange={onSelectRound}
              triggerLabel={<span>{formatRoundLabel(run.round, run.maxRounds, tr)}</span>}
              ariaLabel={formatRoundLabel(run.round, run.maxRounds, tr)}
              options={rounds.map((r) => ({
                value: r.runId,
                label: <span>{formatRoundLabel(r.round, r.maxRounds, tr)}</span>,
              }))}
            />
          ) : run.round ? (
            <span className="inline-flex items-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--lg-fg)]">
              {formatRoundLabel(run.round, run.maxRounds, tr)}
            </span>
          ) : null}

          {run.sandbox && run.sandbox !== "read-only" && (
            <span
              title={run.sandbox}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--lg-fg)]"
            >
              <HugeiconsIcon icon={Shield01Icon} className="size-3" />
              <span>{formatSandboxLabel(run.sandbox, tr)}</span>
            </span>
          )}

          {run.worktreePath && (
            <span
              title={run.worktreePath}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--lg-fg)]"
            >
              <HugeiconsIcon icon={GitBranchIcon} className="size-3" />
              <span>{tr("badgeWorktree")}</span>
            </span>
          )}

          {run.takeoverBlockedReason === "missing_directory" && (
            <span>· {tr("runDirectoryGone")}</span>
          )}
        </div>

        {/* Action Row: all `size="sm"` (32px), separated by `gap-2` (8px) */}
        <div className="flex flex-wrap items-center gap-2 py-0.5">
          {run.executionStatus === "running" ? (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-rose-600 text-white"
              icon={<HugeiconsIcon icon={StopIcon} />}
              iconPosition="start"
              onClick={() => onCancelRun(run.runId)}
            >
              {tr("cancelRun")}
            </GlassButton>
          ) : run.linkedThreadId && !run.takeoverBlockedReason ? (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              icon={<HugeiconsIcon icon={Message01Icon} />}
              iconPosition="start"
              onClick={() => onOpenLinkedThread(run.linkedThreadId!)}
            >
              {tr("openTakenOver")}
            </GlassButton>
          ) : run.takeoverBlockedReason === "missing_directory" && run.backend === "codex" && run.backendSessionId ? (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
              icon={<HugeiconsIcon icon={HistoryIcon} />}
              iconPosition="start"
              onClick={() => onSubtabChange("history")}
            >
              {tr("runHistory")}
            </GlassButton>
          ) : (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              disabled={!run.canTakeover}
              title={tr(run.takeoverBlockedReason ? "runDirectoryGone" : run.canTakeover ? "takeoverHintReady" : "takeoverHintDisabled")}
              icon={<HugeiconsIcon icon={Message01Icon} />}
              iconPosition="start"
              onClick={() => onTakeoverRun(run.runId)}
            >
              {tr("takeoverRun")}
            </GlassButton>
          )}

          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
            icon={<HugeiconsIcon icon={SentIcon} />}
            iconPosition="start"
            onClick={() => onShareRun(run.runId)}
          >
            {tr("shareToMain")}
          </GlassButton>

          {run.archived ? (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
              icon={<HugeiconsIcon icon={RotateClockwiseIcon} />}
              iconPosition="start"
              onClick={() => onRestoreRun(run.runId)}
            >
              {tr("unarchiveBtn")}
            </GlassButton>
          ) : (
            <GlassButton
              size="sm"
              material="tinted"
              aria-label={tr("archiveBtn")}
              title={tr("archiveBtn")}
              className="w-8 bg-[#eceef2] !px-0 text-neutral-900 transition-colors hover:bg-amber-500 hover:text-white dark:bg-[#23272e] dark:text-neutral-100 dark:hover:bg-amber-400 dark:hover:text-neutral-950"
              onClick={() => onRequestArchiveRun(run)}
            >
              <HugeiconsIcon icon={Archive02Icon} />
            </GlassButton>
          )}
        </div>
      </div>

      {/* Subtabs Row (extra vertical breathing room so GlassTabs hover swell never clips) */}
      <div className="flex shrink-0 items-center overflow-x-auto border-b border-[var(--lg-border)] px-4 py-2.5">
        <GlassTabs
          aria-label={run.goalTitle || run.taskId}
          size="sm"
          value={activeTab}
          onValueChange={onSubtabChange}
          options={subtabOptions}
        />
      </div>

      {/* Scrollable Body */}
      <div className="scroll-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3.5">
        {/* Status Banners */}
        {run.boundaryViolation && (
          <div className="rounded-2xl border border-[var(--lg-kind-removed)]/40 bg-[var(--lg-kind-removed)]/10 px-3.5 py-2.5 text-[12px]">
            <strong className="text-[var(--lg-kind-removed)]">{tr("boundaryViolationTitle")}</strong>:{" "}
            {tr("boundaryViolationDesc")}
            {(run.boundaryViolations || []).map((p, i) => (
              <span key={p}>
                {i > 0 ? ", " : ""}
                <code className="font-mono text-[11px]">{p}</code>
              </span>
            ))}
          </div>
        )}

        {(run.freshnessStatus === "stale_by_code_change" || run.freshnessStatus === "invalid_boundary") && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3.5 text-[12px]">
            <div>
              <strong className="text-amber-800 dark:text-amber-300">
                {tr("staleReviewTitle", { status: formatFreshnessStatus(run.freshnessStatus, tr) })}
              </strong>
              <p className="mt-0.5 mb-0 text-[var(--lg-muted-fg)]">{tr("staleReviewDesc")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 py-0.5">
              <GlassButton
                size="sm"
                icon={<HugeiconsIcon icon={Refresh01Icon} />}
                iconPosition="start"
                onClick={() => onCheckFreshness(run.runId)}
              >
                {tr("recheckFreshness")}
              </GlassButton>
              <GlassButton
                size="sm"
                icon={<HugeiconsIcon icon={SentIcon} />}
                iconPosition="start"
                onClick={() => onShareRun(run.runId)}
              >
                {tr("shareForRereview")}
              </GlassButton>
              {!run.archived && staleCount > 0 && (
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-amber-500 text-neutral-950 dark:bg-amber-400 dark:text-neutral-950"
                  icon={<HugeiconsIcon icon={CleanIcon} />}
                  iconPosition="start"
                  onClick={onRequestCleanStale}
                >
                  {tr("cleanStaleCount", { n: staleCount })}
                </GlassButton>
              )}
            </div>
          </div>
        )}

        {run.failureKind && (
          <div className="rounded-2xl border border-[var(--lg-kind-removed)]/40 bg-[var(--lg-kind-removed)]/10 px-3.5 py-2.5 text-[12px]">
            <strong className="text-[var(--lg-kind-removed)]">
              {tr("execFailureTitle", { kind: run.failureKind })}
            </strong>
            : {run.failureMessage || tr("seeStderr")}
          </div>
        )}

        {/* STREAM TAB */}
        {activeTab === "history" && <RunHistory key={run.runId} run={run} tr={tr} />}
        {activeTab === "stream" && (
          <div className="flex flex-col gap-2.5">
            {justFinishedNotice && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.08] px-3.5 py-2 text-[12px] backdrop-blur-md">
                <span className="font-medium text-[var(--lg-fg)]">{tr("runFinishedStayOnStream")}</span>
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
                  onClick={() => {
                    setJustFinishedNotice(false);
                    onSubtabChange("overview");
                  }}
                >
                  {tr("viewResultNow")}
                </GlassButton>
              </div>
            )}
            {stream.error && (
              <div className="flex items-center gap-2 text-[12px]" role="alert">
                <span>{stream.error}</span>
                <GlassButton size="sm" onClick={stream.retry}>{tr("retryEvents")}</GlassButton>
              </div>
            )}
            {stream.page && events.length > 0 && (
              <div className="flex items-center gap-2 text-[12px] text-[var(--lg-muted-fg)]">
                <span>{tr(stream.page.nextBefore ? "recentEventLines" : "allEventLines", { n: events.length })}</span>
                {stream.page.nextBefore && (
                  <GlassButton size="sm" disabled={stream.loadingEarlier} onClick={stream.loadEarlier}>
                    {tr(stream.loadingEarlier ? "loading" : "earlierEvents")}
                  </GlassButton>
                )}
              </div>
            )}
            {events.length > 0 && (
              <div>
                <GlassFilterDropdown
                  align="start"
                  value={eventFilter}
                  onValueChange={onEventFilterChange}
                  triggerIcon={<HugeiconsIcon icon={CommandLineIcon} className="size-3.5" />}
                  triggerLabel={
                    eventFilter === "all"
                      ? tr("allEvents")
                      : tr(EVENT_TYPES[eventFilter]?.labelKey || "eventSystem")
                  }
                  ariaLabel={tr("allEvents")}
                  options={[
                    { value: "all", label: tr("allEvents"), badge: events.length },
                    ...eventTypeSet.map((t) => ({
                      value: t,
                      label: tr(EVENT_TYPES[t]?.labelKey || "eventSystem"),
                      badge: events.filter((e) => e.itemType === t).length,
                    })),
                  ]}
                />
              </div>
            )}

            {filteredEvents.length === 0 ? (
              <div className="py-12 text-center text-[12.5px] text-[var(--lg-muted-fg)]">
                {!stream.page ? (stream.error ? "" : tr("loading")) :
                  events.length > 0 ? tr("noMatchingEvents") :
                  run.executionStatus === "running" ? tr("waitingEvents") :
                  tr(stream.page.source ? "noEvents" : "missingEventLog")}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]">
                {filteredEvents.map((ev) => {
                  const meta = EVENT_TYPES[ev.itemType] || EVENT_TYPES.system;
                  const toneCls =
                    ev.status === "failed"
                      ? "text-[var(--lg-kind-removed)]"
                      : ev.status === "running"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-[var(--lg-muted-fg)]";
                  const trimmedText = (ev.text || "").trim();
                  const hasMeaningfulText = Boolean(
                    trimmedText && trimmedText !== "思考中…" && trimmedText !== "Thinking…",
                  );
                  const hasBody = Boolean(
                    ev.command || ev.fileChanges?.length || hasMeaningfulText || ev.mcpCall,
                  );

                  const rowHeader = (
                    <>
                      <time className="shrink-0 font-mono text-[11px] text-[var(--lg-muted-fg)] tabular-nums">
                        {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString(lang) : `@${ev.offset} B`}
                      </time>
                      <span className={`shrink-0 ${toneCls}`} title={tr(meta.labelKey)}>
                        <HugeiconsIcon icon={meta.icon} className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[var(--lg-fg)]">
                        {ev.lineStatus ? tr(ev.lineStatus === "oversized" ? "oversizedEvent" : "malformedEvent", { n: ev.byteLength }) :
                          formatEventTitle(ev.title, meta.labelKey, tr)}
                      </span>
                      {ev.command?.exitCode !== null && ev.command?.exitCode !== undefined && (
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium ${
                            ev.command.exitCode === 0
                              ? "bg-emerald-500/15 text-[var(--lg-kind-new)]"
                              : "bg-rose-500/15 text-[var(--lg-kind-removed)]"
                          }`}
                        >
                          {tr("exitCodeBadge", { code: ev.command.exitCode })}
                        </span>
                      )}
                    </>
                  );

                  if (!hasBody) {
                    return (
                      <div
                        key={ev.offset}
                        className="exec-block flex items-center gap-2.5 border-b border-[var(--lg-border)] px-3 py-2 text-[12px] last:border-b-0"
                      >
                        {rowHeader}
                      </div>
                    );
                  }

                  return (
                    <details
                      key={ev.offset}
                      open={ev.itemType === "error"}
                      className="disclose exec-block group border-b border-[var(--lg-border)] last:border-b-0"
                    >
                      <summary className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[12px] transition-colors select-none hover:bg-[var(--lg-hover)]">
                        {rowHeader}
                        <HugeiconsIcon
                          icon={ChevronDownIcon}
                          className="size-3.5 shrink-0 text-[var(--lg-muted-fg)] transition-transform duration-200 group-open:rotate-180"
                        />
                      </summary>
                      <div className="border-t border-[var(--lg-border)] bg-[var(--lg-code)]/70 px-3 py-2.5">
                        {ev.command ? (
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {ev.command.cmd}
                            {ev.command.outputTail ? `\n\n${ev.command.outputTail}` : ""}
                          </pre>
                        ) : ev.fileChanges?.length ? (
                          <div className="flex flex-col gap-1 font-mono text-[11.5px]">
                            {ev.fileChanges.map((c, ci) => (
                              <div key={ci} className="flex items-center gap-2">
                                <span className="rounded bg-[var(--lg-muted)] px-1.5 py-0.5 text-[10.5px]">
                                  {c.kind}
                                </span>
                                <code className="break-all">{c.path}</code>
                              </div>
                            ))}
                          </div>
                        ) : hasMeaningfulText ? (
                          <MarkdownView
                            source={ev.text}
                            copyLabel={tr("copyCode")}
                            copiedLabel={tr("copied")}
                          />
                        ) : ev.mcpCall ? (
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {`${ev.mcpCall.server}/${ev.mcpCall.tool}\n${ev.mcpCall.argsPreview || ""}\n${ev.mcpCall.resultPreview || ""}`}
                          </pre>
                        ) : null}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}

            {run.stderrTail?.lines && run.stderrTail.lines.length > 0 && (
              <details className="disclose exec-block group overflow-hidden rounded-2xl border border-amber-500/35 bg-[var(--lg-surface)]">
                <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--lg-hover)]">
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                    stderr
                  </span>
                  <span className="flex-1 text-[var(--lg-muted-fg)]">
                    {tr("stderrLines", { n: run.stderrTail.lineCount })}
                  </span>
                  <HugeiconsIcon
                    icon={ChevronDownIcon}
                    className="size-3.5 text-[var(--lg-muted-fg)] transition-transform duration-200 group-open:rotate-180"
                  />
                </summary>
                <div className="border-t border-[var(--lg-border)] bg-[var(--lg-code)] p-3">
                  <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                    {run.stderrTail.lines.join("\n")}
                  </pre>
                </div>
              </details>
            )}
          </div>
        )}

        {/* FINDINGS TAB */}
        {activeTab === "findings" && (
          <FindingsPanel
            run={run}
            lang={lang}
            filter={findingFilter}
            onFilterChange={onFindingFilterChange}
            drafts={disposeDrafts}
            onDraftChange={onDraftChange}
            onSaveDisposition={onSaveDisposition}
            tr={tr}
          />
        )}

        {/* DIFF TAB */}
        {activeTab === "diff" && (
          <div className="flex flex-col gap-2">
            {(run.changedFiles || []).length === 0 ? (
              <div className="py-12 text-center text-[12.5px] text-[var(--lg-muted-fg)]">
                {tr("noDiffChanges")}
              </div>
            ) : (
              (run.changedFiles || []).map((f) => {
                const isOpen = expandedDiffFile === f.path;
                const diffObj = diffCache.get(`${run.runId}:${f.path}`);
                return (
                  <div
                    key={f.path}
                    className="exec-block overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
                  >
                    <div className="flex items-center gap-2 px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onToggleDiff(run.runId, f.path)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-[12px]"
                      >
                        <span className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold">
                          {f.status}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--lg-fg)]">
                          {f.path}
                        </span>
                        {f.additions !== null && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] text-[var(--lg-kind-new)]">
                            +{f.additions}
                          </span>
                        )}
                        {f.deletions !== null && (
                          <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[10.5px] text-[var(--lg-kind-removed)]">
                            -{f.deletions}
                          </span>
                        )}
                        {!f.inScope && (
                          <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-medium text-[var(--lg-kind-removed)]">
                            {tr("badgeOutOfScope")}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openFileInHost(run.effectiveCwd, f.path)}
                        title={tr("openFile")}
                        aria-label={tr("openFile")}
                        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-[var(--lg-muted-fg)] transition-colors hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
                      >
                        <HugeiconsIcon icon={LinkSquare02Icon} className="size-3.5" />
                      </button>
                    </div>

                    {isOpen && (
                      <div className="border-t border-[var(--lg-border)] p-2.5">
                        {diffObj?.loading ? (
                          <div className="shimmer-text px-2 py-3 text-[12px]">{tr("loadingDiff")}</div>
                        ) : diffObj?.error ? (
                          <div className="rounded-xl border border-[var(--lg-kind-removed)]/40 bg-[var(--lg-kind-removed)]/10 p-2.5 text-[12px] text-[var(--lg-kind-removed)]">
                            {diffObj.error}
                          </div>
                        ) : (
                          <DiffView
                            unifiedDiff={diffObj?.unifiedDiff}
                            emptyText={tr("noDiffContent")}
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* OVERVIEW TAB */}
        {activeTab === "overview" && (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
              {outSummary && <RunReport key={run.runId} run={run} tr={tr} text={outSummary} />}
              {customJson && (
                <pre className="m-0 overflow-auto rounded-xl bg-[var(--lg-code)] p-3 font-mono text-[12px] whitespace-pre-wrap break-words">
                  {customJson}
                </pre>
              )}
              {(run.parsedOutput?.kind === "delegate" || run.parsedOutput?.kind === "review") && (
                <details className="mt-3 text-[12px]">
                  <summary className="cursor-pointer select-none font-medium text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]">
                    {tr("structuredResult")}
                  </summary>
                  <pre className="mt-2 max-h-80 overflow-auto rounded-xl bg-[var(--lg-code)] p-3 font-mono text-[11.5px] whitespace-pre-wrap break-words">
                    {JSON.stringify(run.parsedOutput, null, 2)}
                  </pre>
                </details>
              )}
              {!run.parsedOutput && <span className="text-[12px] text-[var(--lg-muted-fg)]">{tr("noRunResult")}</span>}
            </div>
            <details className="group rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-3">
              <summary className="cursor-pointer select-none text-[12px] font-medium text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]">
                {tr("runMetaAndFiles")}
              </summary>
              <dl className="mt-3 mb-0 grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[12px]">
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvRunId")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">{run.runId}</dd>
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvTaskId")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">{run.taskId}</dd>
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvAttribution")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                  {run.conversationId || tr("matchedByWorkspace")} · {run.matchSource}
                </dd>
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvBackend")}</dt>
                <dd className="m-0 break-all text-[var(--lg-fg)]">
                  <span className="font-mono">{run.backend}</span> /{" "}
                  <span className="font-mono">{run.model || tr("optionDefault")}</span> /{" "}
                  {run.effort ? formatEffortLabel(run.effort, tr) : tr("optionDefault")} /{" "}
                  {formatSandboxLabel(run.sandbox, tr)}
                </dd>
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvCwd")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">{run.effectiveCwd}</dd>
                {run.worktreePath && (
                  <>
                    <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvWorktree")}</dt>
                    <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">{run.worktreePath}</dd>
                  </>
                )}
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvSession")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                  {run.backendSessionId || tr("none")}
                </dd>
                <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvStatus")}</dt>
                <dd className="m-0 break-all text-[var(--lg-fg)]">
                  {formatExecStatus(run.executionStatus, tr)} /{" "}
                  {formatAcceptanceStatus(run.acceptanceStatus, tr)} /{" "}
                  {formatFreshnessStatus(run.freshnessStatus, tr)}
                </dd>
                {run.resultSources && (
                  <>
                    <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("resultSources")}</dt>
                    <dd className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      {([
                        ["resultRecord", run.resultSources.record],
                        ["resultFile", run.resultSources.lastMessage],
                        ["eventFile", run.resultSources.events],
                      ] as const).map(([label, file]) =>
                        file ? (
                          <button
                            key={label}
                            type="button"
                            title={file}
                            className="cursor-pointer font-mono text-[11.5px] text-[var(--lg-primary)] underline underline-offset-2"
                            onClick={() => openFileInHost(run.effectiveCwd, file)}
                          >
                            {tr(label)} · {file.split("/").pop()}
                          </button>
                        ) : null,
                      )}
                    </dd>
                  </>
                )}
              </dl>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
