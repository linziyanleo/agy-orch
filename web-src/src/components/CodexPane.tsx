import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  AiChat02Icon,
  ArrowRight02Icon,
  ArrowUp02Icon,
  ChevronDownIcon,
  Folder01Icon,
  SentIcon,
  Shield01Icon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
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
import { openFileInHost, shortPath } from "@/lib/api";
import { BackendLogo } from "@/lib/brand-icons";
import { formatRelativeTime } from "@/lib/i18n";
import { DiffView, MarkdownView } from "@/lib/markdown";
import type {
  CapabilitiesData,
  ChatDraftConfig,
  CodexApproval,
  CodexThreadDetail,
  CodexThreadSummary,
  UiLang,
} from "@/types";

function StatusDot({ status }: { status: string }) {
  const cls =
    status === "running"
      ? "bg-emerald-500 status-pulse ring-4 ring-emerald-500/20"
      : status === "waiting_approval"
        ? "bg-amber-500"
        : status === "failed" || status === "error"
          ? "bg-rose-500"
          : status === "idle" || status === "completed"
            ? "bg-emerald-500"
            : "bg-[var(--muted-foreground)]";
  return <span className={`inline-block size-2 shrink-0 rounded-full ${cls}`} />;
}

export function CodexSidebar({
  threads,
  selectedThreadId,
  lang,
  onSelectThread,
  onOpenNewThread,
  tr,
}: {
  threads: CodexThreadSummary[];
  selectedThreadId: string | null;
  lang: UiLang;
  onSelectThread: (threadId: string) => void;
  onOpenNewThread: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
        <span className="text-[12px] font-semibold text-[var(--muted-foreground)]">
          {tr("sectionThreads")}
        </span>
        <GlassButton
          size="sm"
          material="tinted"
          className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
          icon={<HugeiconsIcon icon={Add01Icon} />}
          iconPosition="start"
          onClick={onOpenNewThread}
        >
          {tr("newChatShort")}
        </GlassButton>
      </div>

      <div className="side-nav-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
        {threads.length === 0 ? (
          <p className="px-2 py-6 text-center text-[12px] text-[var(--muted-foreground)]">
            {tr("emptyThreadsSidebar")}
          </p>
        ) : (
          threads.map((th) => {
            const selected = th.threadId === selectedThreadId;
            return (
              <button
                key={th.threadId}
                type="button"
                onClick={() => onSelectThread(th.threadId)}
                className={`flex w-full cursor-pointer flex-col gap-1.5 rounded-2xl border p-3 text-left transition-colors ${
                  selected
                    ? "border-[var(--primary)]/50 bg-[var(--selection)]"
                    : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <StatusDot status={th.status} />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--foreground)]">
                    {th.title}
                  </span>
                  <span className="shrink-0 font-mono text-[10.5px] text-[var(--muted-foreground)]">
                    {formatRelativeTime(lang, th.updatedAt)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted-foreground)]">
                    {th.model}
                  </span>
                  <span className="rounded-md bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted-foreground)]">
                    {th.sandbox}
                  </span>
                  {th.pendingApprovalsCount > 0 && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                      {tr("badgePendingApprovals", { n: th.pendingApprovalsCount })}
                    </span>
                  )}
                  {th.originRun && (
                    <span className="rounded-full bg-[var(--primary)]/12 px-2 py-0.5 text-[10.5px] font-medium text-[var(--primary)]">
                      {tr("badgeTakeoverFrom", { cmd: th.originRun.command })}
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export interface CodexPaneProps {
  capabilities: CapabilitiesData | null;
  threads: CodexThreadSummary[];
  selectedThreadId: string | null;
  selectedThreadDetail: CodexThreadDetail | null;
  threadOverride: Partial<ChatDraftConfig> | undefined;
  draftConfig: ChatDraftConfig;
  composerText: string;
  submittingTurn: boolean;
  syncError: string;
  isNarrow: boolean;
  onSelectThread: (threadId: string) => void;
  onOpenNewThread: () => void;
  onOpenModelPicker: () => void;
  onComposerChange: (text: string) => void;
  onSendOrSteer: () => void;
  onInterrupt: () => void;
  onApprovalDecision: (threadId: string, approvalId: string, decision: string, extra?: Record<string, unknown>) => Promise<void>;
  onViewOriginRun: (runId: string) => void;
  onShareThread: (threadId: string, turnId: string) => void;
  onRetryCodex: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function CodexPane({
  capabilities,
  threads,
  selectedThreadId,
  selectedThreadDetail,
  threadOverride,
  draftConfig,
  composerText,
  submittingTurn,
  syncError,
  isNarrow,
  onSelectThread,
  onOpenNewThread,
  onOpenModelPicker,
  onComposerChange,
  onSendOrSteer,
  onInterrupt,
  onApprovalDecision,
  onViewOriginRun,
  onShareThread,
  onRetryCodex,
  tr,
}: CodexPaneProps) {
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [denyDraftId, setDenyDraftId] = useState<string | null>(null);
  const [denyReasonText, setDenyReasonText] = useState("");
  const [userInputDrafts, setUserInputDrafts] = useState<Map<string, string>>(() => new Map());

  const th = selectedThreadDetail ? { ...selectedThreadDetail, ...threadOverride } : null;
  const cap = capabilities?.codexAppServer;

  useEffect(() => {
    setDenyDraftId(null);
    setDenyReasonText("");
  }, [selectedThreadId]);

  if (cap && !cap.available) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--muted-foreground)]">
          <HugeiconsIcon icon={AiChat02Icon} className="size-6" />
        </span>
        <div className="space-y-1">
          <h2 className="m-0 text-[15px] font-semibold text-[var(--foreground)]">{tr("codexMissingTitle")}</h2>
          <p className="mx-auto max-w-sm text-[12.5px] text-[var(--muted-foreground)]">
            {cap.errorMessage || tr("codexMissingDesc")}
          </p>
        </div>
        <GlassButton
          size="md"
          material="tinted"
          className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
          onClick={onRetryCodex}
        >
          {tr("retryDetect")}
        </GlassButton>
      </div>
    );
  }

  const activeModel = th?.model || draftConfig.model || tr("optionDefault");
  const activeEffort = th?.effort || draftConfig.effort || "";
  const activeSandbox = th?.sandbox || draftConfig.sandbox || "read-only";
  const activePolicy = th?.approvalPolicy || draftConfig.approvalPolicy || "on-request";
  const isStreaming = th?.status === "running" || th?.status === "waiting_approval";

  const sandboxLabelKey: Record<string, string> = {
    "read-only": "ctxReadonly",
    "workspace-write": "ctxWrite",
    "danger-full-access": "fullAccess",
  };

  const modelDisplayName =
    capabilities?.models?.find((m) => m.id === activeModel)?.label ||
    capabilities?.models?.find((m) => m.id === activeModel)?.displayName ||
    activeModel;

  const effortLabels: Record<string, string> = {
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra high",
    max: "Max",
    ultra: "Ultra",
  };

  const configHeader = (
    <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        {isNarrow ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <GlassMenu tempo="quick">
              <GlassButtonGroup
                size="sm"
                material="tinted"
                className="min-w-0 flex-1 bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100 [&>button]:w-full"
              >
                <GlassMenuTrigger asChild>
                  <GlassButtonGroupItem className="w-full !justify-between !px-3">
                    <span className="truncate text-[12.5px]">
                      {th ? th.title : tr("selectThreadPlaceholder", { n: threads.length })}
                    </span>
                    <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 shrink-0 opacity-60" />
                  </GlassButtonGroupItem>
                </GlassMenuTrigger>
              </GlassButtonGroup>
              <GlassMenuContent align="start">
                <GlassMenuRadioGroup
                  value={selectedThreadId || ""}
                  onValueChange={(v) => v && onSelectThread(v)}
                >
                  {threads.map((t) => (
                    <GlassMenuRadioItem key={t.threadId} value={t.threadId}>
                      <span className="flex-1 truncate">{t.title}</span>
                      <span className="ml-2 font-mono text-[10.5px] opacity-60">{t.status}</span>
                    </GlassMenuRadioItem>
                  ))}
                </GlassMenuRadioGroup>
              </GlassMenuContent>
            </GlassMenu>
            <GlassButton
              size="sm"
              material="tinted"
              aria-label={tr("newChatShort")}
              className="w-8 bg-[#007AFF] !px-0 text-white dark:bg-[#0A84FF]"
              onClick={onOpenNewThread}
            >
              <HugeiconsIcon icon={Add01Icon} />
            </GlassButton>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <StatusDot status={th?.status || "idle"} />
              <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--foreground)]">
                {th ? th.title : tr("domainCodex")}
              </span>
              {th && (
                <span className="hidden rounded-full border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)] sm:inline-block">
                  {shortPath(th.cwd)}
                </span>
              )}
            </div>
            <GlassButton
              size="sm"
              aria-label={tr("newChatShort")}
              title={tr("newChatShort")}
              className="w-8 !px-0"
              onClick={onOpenNewThread}
            >
              <HugeiconsIcon icon={Add01Icon} />
            </GlassButton>
          </>
        )}
      </div>

      {/* Context strip + Liquid Glass Model Picker Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11.5px] text-[var(--muted-foreground)]">
          <span
            className="inline-flex min-w-0 items-center gap-1"
            title={th?.cwd || draftConfig.cwd}
          >
            <HugeiconsIcon icon={Folder01Icon} className="size-3.5 shrink-0" />
            <span className="truncate">{shortPath(th?.cwd || draftConfig.cwd) || tr("noDirSelected")}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <HugeiconsIcon icon={Shield01Icon} className="size-3.5 shrink-0" />
            <span>
              {tr(sandboxLabelKey[activeSandbox] || activeSandbox)} · {activePolicy}
            </span>
          </span>
          {capabilities?.computerUse?.enabled && (
            <span className="rounded-full bg-[var(--primary)]/12 px-2 py-0.5 text-[10.5px] font-medium text-[var(--primary)]">
              {tr("labelComputerUse")} · {tr("enabled")}
            </span>
          )}
        </div>

        <GlassButton
          size="sm"
          material="tinted"
          onClick={onOpenModelPicker}
          disabled={Boolean(selectedThreadId && !selectedThreadDetail)}
          icon={<HugeiconsIcon icon={ChevronDownIcon} />}
          className="max-w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <BackendLogo backend="codex" className="size-3.5 shrink-0" />
            <span className="truncate font-semibold">{modelDisplayName}</span>
            {activeEffort && (
              <span className="border-l border-current/20 pl-1.5 text-[11px] font-normal opacity-75">
                {effortLabels[activeEffort] || activeEffort}
              </span>
            )}
          </span>
        </GlassButton>
      </div>
    </div>
  );

  if (!th && selectedThreadId) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {configHeader}
        <div className="flex flex-1 items-center justify-center p-6 text-[13px] text-[var(--muted-foreground)]">
          {syncError || tr("threadLoading")}
        </div>
      </div>
    );
  }

  if (!th) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {configHeader}
        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--primary)]">
            <HugeiconsIcon icon={AiChat02Icon} className="size-6" />
          </span>
          <div className="space-y-1">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--foreground)]">{tr("emptyCodexTitle")}</h2>
            <p className="mx-auto max-w-sm text-[12.5px] leading-relaxed text-[var(--muted-foreground)]">
              {tr("emptyCodexDesc")}
            </p>
          </div>
          <GlassButton
            size="md"
            material="tinted"
            className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
            icon={<HugeiconsIcon icon={Add01Icon} />}
            iconPosition="start"
            onClick={onOpenNewThread}
          >
            {tr("newChat")}
          </GlassButton>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {configHeader}

      {/* Sticky Approval Banner */}
      {th.pendingApprovals && th.pendingApprovals.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/12 px-4 py-2 text-[12px]">
          <span>
            <strong className="text-amber-800 dark:text-amber-300">{tr("stickyApprovalTitle")}</strong> ·{" "}
            {tr("stickyApprovalDesc", { n: th.pendingApprovals.length })}
          </span>
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-amber-500 text-neutral-950"
            onClick={() => {
              const target = document.getElementById(`appr-${th.pendingApprovals[0].approvalId}`);
              target?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          >
            {tr("jumpToApproval")}
          </GlassButton>
        </div>
      )}

      {/* Chat Scroll Stage */}
      <div ref={chatScrollRef} id="chat-scroll" className="chat-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
        <div className="mx-auto flex w-full max-w-[820px] flex-col gap-4">
          {th.originRun && (
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--primary)]/30 bg-[var(--primary)]/8 px-3.5 py-2.5 text-[12px]">
              <div className="min-w-0 flex-1">
                <strong className="text-[var(--foreground)]">{tr("originRunBanner")}</strong>:{" "}
                <span className="font-mono">{th.originRun.command}</span> ·{" "}
                <span className="font-mono">{th.originRun.runId}</span>
                {th.originRun.summary && (
                  <p className="mt-1 mb-0 text-[var(--muted-foreground)]">{th.originRun.summary}</p>
                )}
              </div>
              <GlassButton size="sm" onClick={() => onViewOriginRun(th.originRun!.runId)}>
                {tr("viewOriginRun")}
              </GlassButton>
            </div>
          )}

          {(!th.turns || th.turns.length === 0) && (
            <div className="py-12 text-center text-[13px] text-[var(--muted-foreground)]">
              {tr("threadReadyHint")}
            </div>
          )}

          {(th.turns || []).map((turn) => {
            if (turn.role === "user") {
              return (
                <div
                  key={turn.turnId}
                  className="max-w-[86%] self-end rounded-2xl rounded-br-md border border-[var(--primary)]/28 bg-[var(--primary)]/10 px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-[var(--foreground)]"
                >
                  {turn.isSteer && (
                    <div className="mb-1">
                      <span className="rounded-full bg-[var(--primary)]/18 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--primary)]">
                        {tr("steerBadge")}
                      </span>
                    </div>
                  )}
                  {turn.userText || ""}
                </div>
              );
            }

            return (
              <div key={turn.turnId} className="flex flex-col gap-2.5">
                {(turn.blocks || []).map((b, bi) => {
                  if (b.kind === "reasoning") {
                    return (
                      <details
                        key={bi}
                        open={b.status === "streaming"}
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--hover)]">
                          <span className="rounded-md bg-[var(--muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--muted-foreground)]">
                            {tr("reasoningLabel")}
                          </span>
                          <span
                            className={`min-w-0 flex-1 truncate ${
                              b.status === "streaming" ? "shimmer-text" : "text-[var(--muted-foreground)]"
                            }`}
                          >
                            {b.summary || tr("thinking")}
                          </span>
                          {b.durationMs ? (
                            <span className="font-mono text-[10.5px] text-[var(--muted-foreground)]">
                              {(b.durationMs / 1000).toFixed(1)}s
                            </span>
                          ) : null}
                          <HugeiconsIcon
                            icon={ChevronDownIcon}
                            className="size-3.5 text-[var(--muted-foreground)] transition-transform duration-200 group-open:rotate-180"
                          />
                        </summary>
                        <div className="border-t border-[var(--border)] bg-[var(--code)] p-3">
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {b.fullText || ""}
                          </pre>
                        </div>
                      </details>
                    );
                  }
                  if (b.kind === "command") {
                    return (
                      <details
                        key={bi}
                        open={b.status === "running"}
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--hover)]">
                          <StatusDot
                            status={b.status === "running" ? "running" : b.status === "failed" ? "failed" : "completed"}
                          />
                          <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                            $ {b.command || "command"}
                          </span>
                          {b.exitCode !== null && b.exitCode !== undefined && (
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] ${
                                b.exitCode === 0
                                  ? "bg-emerald-500/15 text-[var(--kind-new)]"
                                  : "bg-rose-500/15 text-[var(--kind-removed)]"
                              }`}
                            >
                              exit {b.exitCode}
                            </span>
                          )}
                          <HugeiconsIcon
                            icon={ChevronDownIcon}
                            className="size-3.5 text-[var(--muted-foreground)] transition-transform duration-200 group-open:rotate-180"
                          />
                        </summary>
                        <div className="border-t border-[var(--border)] bg-[var(--code)] p-3">
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {b.output || tr("noOutput")}
                          </pre>
                        </div>
                      </details>
                    );
                  }
                  if (b.kind === "file_diff") {
                    return (
                      <details
                        key={bi}
                        open
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--hover)]">
                          <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                            {b.changeKind || "M"}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-mono">{b.path}</span>
                          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--kind-new)]">
                            +{b.additions || 0}
                          </span>
                          <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--kind-removed)]">
                            -{b.deletions || 0}
                          </span>
                        </summary>
                        <div className="border-t border-[var(--border)] p-2.5">
                          <DiffView unifiedDiff={b.unifiedDiff} emptyText={tr("noDiffContent")} />
                        </div>
                      </details>
                    );
                  }
                  if (b.kind === "mcp_tool") {
                    return (
                      <details
                        key={bi}
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--hover)]">
                          <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                            {b.server}/{b.tool}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[var(--muted-foreground)]">
                            {b.summary || ""}
                          </span>
                        </summary>
                        <div className="border-t border-[var(--border)] bg-[var(--code)] p-3">
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] whitespace-pre-wrap break-words">
                            {b.summary || ""}
                          </pre>
                        </div>
                      </details>
                    );
                  }
                  if (b.kind === "markdown") {
                    return (
                      <div key={bi} className="px-1">
                        <MarkdownView
                          source={b.text}
                          copyLabel={tr("copyCode")}
                          copiedLabel={tr("copied")}
                        />
                      </div>
                    );
                  }
                  return null;
                })}

                {(!turn.blocks || turn.blocks.length === 0) && turn.status === "streaming" && (
                  <div className="shimmer-text px-1 text-[12.5px]">{tr("codexWorking")}</div>
                )}

                {turn.status !== "streaming" && (
                  <div className="flex items-center gap-2 px-1 text-[11px] text-[var(--muted-foreground)]">
                    <span className="rounded-md bg-[var(--muted)] px-1.5 py-0.5 font-mono">
                      {turn.status}
                    </span>
                    {turn.durationMs ? (
                      <span className="font-mono tabular-nums">{(turn.durationMs / 1000).toFixed(1)}s</span>
                    ) : null}
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={() => onShareThread(th.threadId, turn.turnId)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
                    >
                      <HugeiconsIcon icon={SentIcon} className="size-3.5" />
                      <span>{tr("shareToMain")}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Pending Approvals */}
          {(th.pendingApprovals || []).map((appr) => (
            <ApprovalCard
              key={appr.approvalId}
              appr={appr}
              isDenying={denyDraftId === appr.approvalId}
              denyReasonText={denyReasonText}
              userInputValue={userInputDrafts.get(appr.approvalId) || ""}
              onToggleDeny={() => setDenyDraftId((prev) => (prev === appr.approvalId ? null : appr.approvalId))}
              onDenyReasonChange={setDenyReasonText}
              onUserInputChange={(val) =>
                setUserInputDrafts((prev) => {
                  const next = new Map(prev);
                  next.set(appr.approvalId, val);
                  return next;
                })
              }
              onDecision={onApprovalDecision}
              tr={tr}
            />
          ))}
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-[var(--border)] px-3.5 py-2.5">
        <div
          className={`mx-auto flex max-w-[820px] flex-col gap-2 rounded-2xl border bg-[var(--surface)] px-3.5 py-2.5 transition-colors ${
            isStreaming
              ? "border-[var(--primary)]/55 ring-2 ring-[var(--primary)]/12"
              : "border-[var(--border-strong)] focus-within:border-[var(--primary)] focus-within:ring-2 focus-within:ring-[var(--primary)]/15"
          }`}
        >
          <textarea
            id="composer-input"
            rows={2}
            value={composerText}
            onChange={(e) => onComposerChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSendOrSteer();
              }
            }}
            placeholder={isStreaming ? tr("composerPlaceholderStreaming") : tr("composerPlaceholderIdle")}
            className="max-h-36 min-h-[38px] w-full resize-none border-0 bg-transparent text-[13px] leading-relaxed text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)]"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--muted-foreground)]">
              {composerText ? tr("draftStored") : tr("draftHint")}
            </span>
            <div className="flex items-center gap-2">
              {isStreaming ? (
                <>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-rose-600 text-white"
                    icon={<HugeiconsIcon icon={StopIcon} />}
                    iconPosition="start"
                    onClick={onInterrupt}
                  >
                    {tr("btnStop")}
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
                    disabled={!composerText.trim() || submittingTurn}
                    icon={<HugeiconsIcon icon={ArrowRight02Icon} />}
                    iconPosition="start"
                    onClick={onSendOrSteer}
                  >
                    {tr("btnSteer")}
                  </GlassButton>
                </>
              ) : (
                <GlassButton
                  size="sm"
                  material="tinted"
                  aria-label={tr("btnSend")}
                  title={tr("btnSend")}
                  className="w-8 bg-[#007AFF] !px-0 text-white dark:bg-[#0A84FF]"
                  disabled={!composerText.trim() || submittingTurn}
                  onClick={onSendOrSteer}
                >
                  <HugeiconsIcon icon={ArrowUp02Icon} />
                </GlassButton>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ApprovalCard({
  appr,
  isDenying,
  denyReasonText,
  userInputValue,
  onToggleDeny,
  onDenyReasonChange,
  onUserInputChange,
  onDecision,
  tr,
}: {
  appr: CodexApproval;
  isDenying: boolean;
  denyReasonText: string;
  userInputValue: string;
  onToggleDeny: () => void;
  onDenyReasonChange: (v: string) => void;
  onUserInputChange: (v: string) => void;
  onDecision: (threadId: string, approvalId: string, decision: string, extra?: Record<string, unknown>) => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const highRisk = appr.riskLevel === "high";
  return (
    <div
      id={`appr-${appr.approvalId}`}
      className={`approval-card flex flex-col gap-3 rounded-2xl border bg-[var(--surface)] p-4 shadow-xs ${
        highRisk ? "border-[var(--kind-removed)]/55" : "border-amber-500/45"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            highRisk
              ? "bg-rose-500/15 text-[var(--kind-removed)]"
              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          }`}
        >
          {tr("approvalBadge", { kind: appr.kind })}
        </span>
        <strong className="min-w-0 flex-1 text-[13px] font-semibold text-[var(--foreground)]">
          {appr.title}
        </strong>
      </div>

      {appr.reason && <p className="m-0 text-[12px] text-[var(--muted-foreground)]">{appr.reason}</p>}

      {appr.kind === "commandExecution" && appr.commandPayload && (
        <div className="flex flex-col gap-2">
          <pre className="m-0 max-h-56 overflow-auto rounded-xl bg-[var(--code)] p-3 font-mono text-[11.5px] whitespace-pre-wrap break-words">
            {appr.commandPayload.command}
          </pre>
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            <span className="rounded-md bg-[var(--muted)] px-2 py-0.5">
              cwd: {shortPath(appr.commandPayload.cwd)}
            </span>
            <span className="rounded-md bg-[var(--muted)] px-2 py-0.5">{appr.commandPayload.sandbox}</span>
          </div>
        </div>
      )}

      {appr.kind === "fileChange" && appr.fileChangePayload && (
        <div className="flex flex-col gap-2">
          {appr.fileChangePayload.files.map((f, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 font-mono text-[11.5px]">
                <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-[10.5px]">{f.kind}</span>
                <code>{f.path}</code>
              </div>
              {f.unifiedDiff && <DiffView unifiedDiff={f.unifiedDiff} emptyText={tr("noDiffContent")} />}
            </div>
          ))}
        </div>
      )}

      {appr.kind === "permissions" && appr.permissionsPayload && (
        <div className="flex flex-col gap-1 text-[12px]">
          {appr.permissionsPayload.scopes.map((s, i) => (
            <div key={i}>
              <strong>{s.label}</strong>: <code className="font-mono text-[11px]">{s.detail}</code>
            </div>
          ))}
        </div>
      )}

      {appr.kind === "requestUserInput" && appr.userInputPayload && (
        <div className="flex flex-col gap-2.5">
          <div className="text-[13px]">{appr.userInputPayload.question}</div>
          {appr.userInputPayload.options && appr.userInputPayload.options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {appr.userInputPayload.options.map((o) => (
                <GlassButton
                  key={o.id}
                  size="sm"
                  onClick={() => onDecision(appr.threadId, appr.approvalId, "answer", { selectedOptionId: o.id })}
                >
                  {o.label}
                </GlassButton>
              ))}
            </div>
          )}
          {appr.userInputPayload.allowFreeText && (
            <div className="flex items-center gap-2">
              <GlassInput
                size="sm"
                type={appr.userInputPayload.isSecret ? "password" : "text"}
                placeholder={tr("approvalInputPlaceholder")}
                value={userInputValue}
                onValueChange={onUserInputChange}
                className="!w-full flex-1"
              />
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
                onClick={() =>
                  onDecision(appr.threadId, appr.approvalId, "answer", { answerText: userInputValue })
                }
              >
                {tr("approvalSubmit")}
              </GlassButton>
            </div>
          )}
        </div>
      )}

      {appr.kind === "requestUserInput" ? (
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-rose-600 text-white"
            onClick={() => onDecision(appr.threadId, appr.approvalId, "deny")}
          >
            {tr("approvalCancelAbort")}
          </GlassButton>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              onClick={() => onDecision(appr.threadId, appr.approvalId, "allow")}
            >
              {tr("approvalAllow")}
            </GlassButton>
            {appr.kind !== "permissions" && (
              <GlassButton
                size="sm"
                onClick={() => onDecision(appr.threadId, appr.approvalId, "allow_session")}
              >
                {tr("approvalAllowSession")}
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-rose-600 text-white"
              onClick={() => onDecision(appr.threadId, appr.approvalId, "deny")}
            >
              {tr("approvalDeny")}
            </GlassButton>
            <button
              type="button"
              onClick={onToggleDeny}
              className="cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
            >
              {tr("approvalDenyWithReason")}
            </button>
          </div>
          {isDenying && (
            <div className="flex items-center gap-2">
              <GlassInput
                size="sm"
                placeholder={tr("approvalDenyPlaceholder")}
                value={denyReasonText}
                onValueChange={onDenyReasonChange}
                className="!w-full flex-1"
              />
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-rose-600 text-white"
                onClick={() => onDecision(appr.threadId, appr.approvalId, "deny", { reason: denyReasonText })}
              >
                {tr("approvalConfirmDeny")}
              </GlassButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CodexInspector({
  thread,
  tr,
}: {
  thread: CodexThreadDetail;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  return (
    <aside className="inspector-pane flex min-h-0 flex-col gap-3 overflow-y-auto p-3.5">
      <section className="flex flex-col gap-2">
        <h3 className="m-0 px-1 text-[11.5px] font-semibold text-[var(--muted-foreground)]">
          {tr("inspectorContext")}
        </h3>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <dl className="m-0 grid grid-cols-[64px_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-[11.5px]">
            <dt className="font-medium text-[var(--muted-foreground)]">{tr("inspectorDir")}</dt>
            <dd className="m-0 font-mono break-all text-[var(--foreground)]">{thread.cwd}</dd>
            <dt className="font-medium text-[var(--muted-foreground)]">{tr("inspectorSandbox")}</dt>
            <dd className="m-0 font-mono text-[var(--foreground)]">{thread.sandbox}</dd>
            <dt className="font-medium text-[var(--muted-foreground)]">{tr("inspectorApproval")}</dt>
            <dd className="m-0 font-mono text-[var(--foreground)]">{thread.approvalPolicy}</dd>
          </dl>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 px-1 text-[11.5px] font-semibold text-[var(--muted-foreground)]">
          {tr("inspectorTouchedFiles")} ({thread.touchedFiles?.length || 0})
        </h3>
        {thread.touchedFiles && thread.touchedFiles.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {thread.touchedFiles.map((f, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                  {f.status}
                </span>
                <button
                  type="button"
                  onClick={() => openFileInHost(thread.cwd, f.path)}
                  className="min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-left font-mono text-[11px] hover:border-[var(--primary)]/50 hover:text-[var(--primary)]"
                >
                  {f.path}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 px-1 text-[12px] text-[var(--muted-foreground)]">{tr("inspectorNoFiles")}</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 px-1 text-[11.5px] font-semibold text-[var(--muted-foreground)]">
          {tr("inspectorAudit")} ({thread.approvalHistory?.length || 0})
        </h3>
        {thread.approvalHistory && thread.approvalHistory.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {thread.approvalHistory
              .slice(-10)
              .reverse()
              .map((h, i) => (
                <div
                  key={i}
                  className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-[11.5px]"
                >
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      h.decision === "deny"
                        ? "bg-rose-500/15 text-[var(--kind-removed)]"
                        : "bg-emerald-500/15 text-[var(--kind-new)]"
                    }`}
                  >
                    {h.decision}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{h.title}</span>
                </div>
              ))}
          </div>
        ) : (
          <p className="m-0 px-1 text-[12px] text-[var(--muted-foreground)]">{tr("inspectorNoAudit")}</p>
        )}
      </section>
    </aside>
  );
}
