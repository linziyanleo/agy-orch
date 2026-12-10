import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowLeft02Icon,
  ChevronDownIcon,
  CommandLineIcon,
  File02Icon,
  Layers01Icon,
  LinkSquare02Icon,
  Message01Icon,
  Plug01Icon,
  Refresh01Icon,
  Search01Icon,
  SentIcon,
  ServerStack01Icon,
  Shield01Icon,
  SparklesIcon,
  StopIcon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassTabs,
} from "@/components/liquid-glass";
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuTrigger,
} from "@/components/liquid-glass/glass-menu";
import { openFileInHost } from "@/lib/api";
import { DiffView, MarkdownView } from "@/lib/markdown";
import { FindingsPanel, type DispositionDraft } from "@/components/FindingsPanel";
import { getCommandLabel } from "@/components/RunsSidebar";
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
  onSwitchToCodex,
  tr,
}: RunDetailPaneProps) {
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
        <div className="shimmer-text text-[13px]">{syncError || tr("runLoading")}</div>
      </div>
    );
  }

  if (!run) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--primary)] shadow-xs">
          <HugeiconsIcon icon={Layers01Icon} className="size-6" />
        </span>
        <div className="space-y-1">
          <h2 className="m-0 text-[15px] font-semibold tracking-[-0.015em] text-[var(--foreground)]">
            {tr("noSelectedRunTitle")}
          </h2>
          <p className="mx-auto max-w-sm text-[12.5px] leading-relaxed text-[var(--muted-foreground)]">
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
  const findingsInInspector = showInspector && run.parsedOutput?.kind === "review";
  const activeTab: RunSubtab = findingsInInspector && subtab === "findings" ? "stream" : subtab;

  const rounds = scopeRuns
    .filter((r) => r.taskId === run.taskId && r.command === run.command && r.cwd === run.cwd && (r.round || 0) > 0)
    .sort((a, b) => (a.round || 0) - (b.round || 0));

  const events = run.events?.items || [];
  const eventTypeSet = Array.from(new Set(events.map((e) => e.itemType)));
  const filteredEvents = events.filter((e) => eventFilter === "all" || e.itemType === eventFilter);

  const subtabOptions: Array<{ value: RunSubtab; label: React.ReactNode }> = [
    {
      value: "stream",
      label: (
        <span className="inline-flex items-center gap-1.5">
          {tr("subtabStream")}
          <span className="font-mono text-[10.5px] opacity-65 tabular-nums">{run.events?.totalCount || 0}</span>
        </span>
      ),
    },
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
    { value: "overview", label: tr("subtabOverview") },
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Detail Header */}
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--border)] px-4 py-3">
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
          <HugeiconsIcon icon={Task01Icon} className="size-4 shrink-0 text-[var(--primary)]" />
          <h1
            className="m-0 min-w-0 flex-1 truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[var(--foreground)]"
            title={run.goalTitle || run.taskId}
          >
            {run.goalTitle || run.taskId}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          <span
            title={run.command}
            className="inline-flex items-center rounded-full border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2.5 py-0.5 font-medium text-[var(--primary)]"
          >
            {getCommandLabel(run.command, tr)}
          </span>

          {rounds.length > 1 ? (
            <GlassMenu tempo="quick">
              <GlassButtonGroup size="sm" material="clear" className="h-8 !p-px">
                <GlassMenuTrigger asChild>
                  <GlassButtonGroupItem className="!px-2.5 font-mono text-[11.5px]">
                    R{run.round}/{run.maxRounds}
                    <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 opacity-60" />
                  </GlassButtonGroupItem>
                </GlassMenuTrigger>
              </GlassButtonGroup>
              <GlassMenuContent align="start">
                <GlassMenuRadioGroup value={run.runId} onValueChange={onSelectRound}>
                  {rounds.map((r) => (
                    <GlassMenuRadioItem key={r.runId} value={r.runId}>
                      R{r.round}/{r.maxRounds}
                    </GlassMenuRadioItem>
                  ))}
                </GlassMenuRadioGroup>
              </GlassMenuContent>
            </GlassMenu>
          ) : run.round ? (
            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)]">
              R{run.round}/{run.maxRounds}
            </span>
          ) : null}

          <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)]">
            {run.backend}
            {run.model ? ` · ${run.model}` : ""}
          </span>

          <span className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
            <HugeiconsIcon icon={Shield01Icon} className="size-3.5" />
            <span>{run.sandbox}</span>
            <span>·</span>
            <span>{new Date(run.startedAt).toLocaleString(lang)}</span>
            <span>·</span>
            <code className="font-mono text-[11px]">{run.runId}</code>
          </span>
        </div>

        {/* Action Row: all `size="sm"` (32px), separated by `gap-2` (8px) */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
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
          ) : run.linkedThreadId ? (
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
          ) : (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              disabled={!run.canTakeover}
              title={run.canTakeover ? tr("takeoverHintReady") : tr("takeoverHintDisabled")}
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
        </div>
      </div>

      {/* Subtabs Row */}
      <div className="flex shrink-0 items-center overflow-x-auto border-b border-[var(--border)] px-4 py-2">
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
          <div className="rounded-2xl border border-[var(--kind-removed)]/40 bg-[var(--kind-removed)]/10 px-3.5 py-2.5 text-[12px]">
            <strong className="text-[var(--kind-removed)]">{tr("boundaryViolationTitle")}</strong>:{" "}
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
          <div className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-[12px]">
            <div>
              <strong className="text-amber-800 dark:text-amber-300">
                {tr("staleReviewTitle", { status: run.freshnessStatus })}
              </strong>
              <p className="mt-0.5 mb-0 text-[var(--muted-foreground)]">{tr("staleReviewDesc")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
            </div>
          </div>
        )}

        {run.failureKind && (
          <div className="rounded-2xl border border-[var(--kind-removed)]/40 bg-[var(--kind-removed)]/10 px-3.5 py-2.5 text-[12px]">
            <strong className="text-[var(--kind-removed)]">
              {tr("execFailureTitle", { kind: run.failureKind })}
            </strong>
            : {run.failureMessage || tr("seeStderr")}
          </div>
        )}

        {/* STREAM TAB */}
        {activeTab === "stream" && (
          <div className="flex flex-col gap-2.5">
            {events.length > 0 && (
              <div>
                <GlassMenu tempo="quick">
                  <GlassButtonGroup
                    size="sm"
                    material="tinted"
                    className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                  >
                    <GlassMenuTrigger asChild>
                      <GlassButtonGroupItem>
                        <HugeiconsIcon icon={CommandLineIcon} className="size-3.5 opacity-70" />
                        <span>
                          {eventFilter === "all"
                            ? tr("allEvents")
                            : tr(EVENT_TYPES[eventFilter]?.labelKey || "eventSystem")}
                        </span>
                        <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 opacity-60" />
                      </GlassButtonGroupItem>
                    </GlassMenuTrigger>
                  </GlassButtonGroup>
                  <GlassMenuContent align="start">
                    <GlassMenuRadioGroup value={eventFilter} onValueChange={onEventFilterChange}>
                      <GlassMenuRadioItem value="all">
                        <span className="flex-1">{tr("allEvents")}</span>
                        <span className="ml-3 font-mono text-[11px] opacity-60 tabular-nums">{events.length}</span>
                      </GlassMenuRadioItem>
                      {eventTypeSet.map((t) => (
                        <GlassMenuRadioItem key={t} value={t}>
                          <span className="flex-1">{tr(EVENT_TYPES[t]?.labelKey || "eventSystem")}</span>
                          <span className="ml-3 font-mono text-[11px] opacity-60 tabular-nums">
                            {events.filter((e) => e.itemType === t).length}
                          </span>
                        </GlassMenuRadioItem>
                      ))}
                    </GlassMenuRadioGroup>
                  </GlassMenuContent>
                </GlassMenu>
              </div>
            )}

            {filteredEvents.length === 0 ? (
              <div className="py-12 text-center text-[12.5px] text-[var(--muted-foreground)]">
                {run.executionStatus === "running" ? tr("waitingEvents") : tr("noEvents")}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
                {filteredEvents.map((ev, idx) => {
                  const meta = EVENT_TYPES[ev.itemType] || EVENT_TYPES.system;
                  const toneCls =
                    ev.status === "failed"
                      ? "text-[var(--kind-removed)]"
                      : ev.status === "running"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-[var(--muted-foreground)]";
                  const hasBody = Boolean(
                    ev.command || ev.fileChanges?.length || ev.text || ev.mcpCall,
                  );

                  return (
                    <details
                      key={ev.seq ?? ev.id ?? idx}
                      open={ev.itemType === "error"}
                      className="disclose exec-block group border-b border-[var(--border)] last:border-b-0"
                    >
                      <summary className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[12px] transition-colors select-none hover:bg-[var(--hover)]">
                        <time className="shrink-0 font-mono text-[11px] text-[var(--muted-foreground)] tabular-nums">
                          {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString(lang) : `#${ev.seq}`}
                        </time>
                        <span className={`shrink-0 ${toneCls}`} title={tr(meta.labelKey)}>
                          <HugeiconsIcon icon={meta.icon} className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[var(--foreground)]">
                          {ev.title || tr(meta.labelKey)}
                        </span>
                        {ev.command?.exitCode !== null && ev.command?.exitCode !== undefined && (
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium ${
                              ev.command.exitCode === 0
                                ? "bg-emerald-500/15 text-[var(--kind-new)]"
                                : "bg-rose-500/15 text-[var(--kind-removed)]"
                            }`}
                          >
                            exit {ev.command.exitCode}
                          </span>
                        )}
                        {hasBody && (
                          <HugeiconsIcon
                            icon={ChevronDownIcon}
                            className="size-3.5 shrink-0 text-[var(--muted-foreground)] transition-transform duration-200 group-open:rotate-180"
                          />
                        )}
                      </summary>
                      {hasBody && (
                        <div className="border-t border-[var(--border)] bg-[var(--code)]/70 px-3 py-2.5">
                          {ev.command ? (
                            <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                              {ev.command.cmd}
                              {ev.command.outputTail ? `\n\n${ev.command.outputTail}` : ""}
                            </pre>
                          ) : ev.fileChanges?.length ? (
                            <div className="flex flex-col gap-1 font-mono text-[11.5px]">
                              {ev.fileChanges.map((c, ci) => (
                                <div key={ci} className="flex items-center gap-2">
                                  <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-[10.5px]">
                                    {c.kind}
                                  </span>
                                  <code className="break-all">{c.path}</code>
                                </div>
                              ))}
                            </div>
                          ) : ev.text ? (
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
                      )}
                    </details>
                  );
                })}
              </div>
            )}

            {run.stderrTail?.lines && run.stderrTail.lines.length > 0 && (
              <details className="disclose exec-block group overflow-hidden rounded-2xl border border-amber-500/35 bg-[var(--surface)]">
                <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--hover)]">
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                    stderr
                  </span>
                  <span className="flex-1 text-[var(--muted-foreground)]">
                    {tr("stderrLines", { n: run.stderrTail.lineCount })}
                  </span>
                  <HugeiconsIcon
                    icon={ChevronDownIcon}
                    className="size-3.5 text-[var(--muted-foreground)] transition-transform duration-200 group-open:rotate-180"
                  />
                </summary>
                <div className="border-t border-[var(--border)] bg-[var(--code)] p-3">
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
              <div className="py-12 text-center text-[12.5px] text-[var(--muted-foreground)]">
                {tr("noDiffChanges")}
              </div>
            ) : (
              (run.changedFiles || []).map((f) => {
                const isOpen = expandedDiffFile === f.path;
                const diffObj = diffCache.get(`${run.runId}:${f.path}`);
                return (
                  <div
                    key={f.path}
                    className="exec-block overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                  >
                    <div className="flex items-center gap-2 px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onToggleDiff(run.runId, f.path)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-[12px]"
                      >
                        <span className="rounded-md bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold">
                          {f.status}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--foreground)]">
                          {f.path}
                        </span>
                        {f.additions !== null && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] text-[var(--kind-new)]">
                            +{f.additions}
                          </span>
                        )}
                        {f.deletions !== null && (
                          <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[10.5px] text-[var(--kind-removed)]">
                            -{f.deletions}
                          </span>
                        )}
                        {!f.inScope && (
                          <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-medium text-[var(--kind-removed)]">
                            {tr("badgeOutOfScope")}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openFileInHost(run.effectiveCwd, f.path)}
                        title={tr("openFile")}
                        aria-label={tr("openFile")}
                        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
                      >
                        <HugeiconsIcon icon={LinkSquare02Icon} className="size-3.5" />
                      </button>
                    </div>

                    {isOpen && (
                      <div className="border-t border-[var(--border)] p-2.5">
                        {diffObj?.loading ? (
                          <div className="shimmer-text px-2 py-3 text-[12px]">{tr("loadingDiff")}</div>
                        ) : diffObj?.error ? (
                          <div className="rounded-xl border border-[var(--kind-removed)]/40 bg-[var(--kind-removed)]/10 p-2.5 text-[12px] text-[var(--kind-removed)]">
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
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <dl className="m-0 grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[12px]">
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvRunId")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">{run.runId}</dd>
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvTaskId")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">{run.taskId}</dd>
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvAttribution")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                  {run.conversationId || tr("matchedByWorkspace")} · {run.matchSource}
                </dd>
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvBackend")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                  {run.backend} / {run.model || "default"} / {run.effort || "default"} / {run.sandbox}
                </dd>
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvCwd")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">{run.effectiveCwd}</dd>
                {run.worktreePath && (
                  <>
                    <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvWorktree")}</dt>
                    <dd className="m-0 font-mono break-all text-[var(--foreground)]">{run.worktreePath}</dd>
                  </>
                )}
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvSession")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                  {run.backendSessionId || tr("none")}
                </dd>
                <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvStatus")}</dt>
                <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                  {run.executionStatus} / {run.acceptanceStatus} / {run.freshnessStatus}
                </dd>
              </dl>
            </div>

            {outSummary && (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <MarkdownView
                  source={outSummary}
                  copyLabel={tr("copyCode")}
                  copiedLabel={tr("copied")}
                />
              </div>
            )}

            {customJson && (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <pre className="m-0 max-h-96 overflow-auto rounded-xl bg-[var(--code)] p-3 font-mono text-[11.5px] leading-relaxed">
                  {customJson}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
