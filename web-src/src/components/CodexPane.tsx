import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  AiChat02Icon,
  Archive02Icon,
  ArrowRight02Icon,
  ArrowUp02Icon,
  ChevronDownIcon,
  ComputerIcon,
  CpuIcon,
  Folder01Icon,
  RotateClockwiseIcon,
  SentIcon,
  Shield01Icon,
  SlidersHorizontalIcon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AttachmentStrip,
  AttachPlusMenu,
  uploadFilesToAttachments,
} from "@/components/AttachPlusMenu";
import { GlassFilterDropdown } from "@/components/GlassFilterDropdown";
import { GlassLoading } from "@/components/GlassLoading";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { SwipeArchiveCard } from "@/components/SwipeArchiveCard";
import { openFileInHost, shortPath } from "@/lib/api";
import { BackendLogo } from "@/lib/brand-icons";
import {
  formatEffortLabel,
  formatExecStatus,
  formatPolicyLabel,
  formatSandboxLabel,
} from "@/lib/formatters";
import { formatRelativeTime } from "@/lib/i18n";
import { DiffView, MarkdownView } from "@/lib/markdown";
import type {
  ArchiveFilter,
  AttachmentItem,
  BackendCatalog,
  BackendProfileRecord,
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
            : "bg-[var(--lg-muted-fg)]";
  return <span className={`inline-block size-2 shrink-0 rounded-full ${cls}`} />;
}

function buildChatAgentOptions(
  threads: CodexThreadSummary[],
  backends: BackendProfileRecord[],
  agentFilter: string,
  tr: (key: string, vars?: Record<string, unknown>) => string,
) {
  const map = new Map<string, string>();
  map.set("codex", "Codex");
  for (const b of backends) {
    map.set(b.name, b.display_name || b.displayName || b.name);
  }
  for (const th of threads) {
    const b = th.backend || "codex";
    if (!map.has(b)) map.set(b, b);
  }
  if (agentFilter !== "all" && !map.has(agentFilter)) {
    map.set(agentFilter, agentFilter);
  }
  return [
    {
      value: "all",
      label: tr("agentAll"),
      icon: <HugeiconsIcon icon={CpuIcon} className="size-3.5 opacity-70" />,
      badge: threads.length,
    },
    ...Array.from(map.entries()).map(([name, display]) => ({
      value: name,
      label: display,
      icon: <BackendLogo backend={name} className="size-3.5" />,
      badge: threads.filter((t) => (t.backend || "codex") === name).length,
    })),
  ];
}

export function CodexSidebar({
  threads,
  backends,
  agentFilter,
  archiveFilter,
  archivedCount,
  selectedThreadId,
  lang,
  onAgentFilterChange,
  onArchiveFilterChange,
  onSelectThread,
  onRequestArchiveThread,
  onRestoreThread,
  onOpenNewThread,
  onOpenAgentSettings,
  tr,
}: {
  threads: CodexThreadSummary[];
  backends: BackendProfileRecord[];
  agentFilter: string;
  archiveFilter: ArchiveFilter;
  archivedCount: number;
  selectedThreadId: string | null;
  lang: UiLang;
  onAgentFilterChange: (next: string) => void;
  onArchiveFilterChange: (next: ArchiveFilter) => void;
  onSelectThread: (threadId: string) => void;
  onRequestArchiveThread: (thread: CodexThreadSummary) => void;
  onRestoreThread: (threadId: string) => void;
  onOpenNewThread: () => void;
  onOpenAgentSettings: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const agentOptions = useMemo(
    () => buildChatAgentOptions(threads, backends, agentFilter, tr),
    [threads, backends, agentFilter, tr],
  );
  const filteredThreads = useMemo(
    () =>
      agentFilter === "all"
        ? threads
        : threads.filter((t) => (t.backend || "codex") === agentFilter),
    [threads, agentFilter],
  );
  const currentAgentOpt = agentOptions.find((o) => o.value === agentFilter) || agentOptions[0];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--lg-border)] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[var(--lg-muted-fg)]">
            {tr("sectionThreads")}
          </span>
          <GlassButton
            size="sm"
            material="tinted"
            aria-label={tr("newChatShort")}
            title={tr("newChatShort")}
            className="w-8 bg-[#007AFF] !px-0 text-white dark:bg-[#0A84FF]"
            onClick={onOpenNewThread}
          >
            <HugeiconsIcon icon={Add01Icon} />
          </GlassButton>
        </div>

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
            value={agentFilter}
            onValueChange={onAgentFilterChange}
            triggerIcon={
              agentFilter === "all" ? (
                <HugeiconsIcon icon={CpuIcon} className="size-3.5" />
              ) : (
                <BackendLogo backend={agentFilter} className="size-3.5" />
              )
            }
            triggerLabel={currentAgentOpt?.label || tr("agentAll")}
            ariaLabel={`${tr("agentFilterLabel")} · ${currentAgentOpt?.label || tr("agentAll")}`}
            options={agentOptions}
            className="min-w-0"
          />
        </div>
      </div>

      <div className="side-nav-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
        {filteredThreads.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 px-2 py-6 text-center">
            <p className="m-0 text-[12px] leading-relaxed text-[var(--lg-muted-fg)]">
              {archiveFilter === "archived"
                ? tr("emptyArchivedThreads")
                : agentFilter !== "all" && agentFilter !== "codex"
                  ? tr("agentChatUnsupportedHint")
                  : tr("emptyThreadsSidebar")}
            </p>
            {archiveFilter === "active" && agentFilter !== "all" && agentFilter !== "codex" && (
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                icon={<HugeiconsIcon icon={SlidersHorizontalIcon} />}
                iconPosition="start"
                onClick={onOpenAgentSettings}
              >
                {tr("manageAgents")}
              </GlassButton>
            )}
          </div>
        ) : (
          filteredThreads.map((th) => {
            const selected = th.threadId === selectedThreadId;
            const threadBackend = th.backend || "codex";
            const isArchived = archiveFilter === "archived" || Boolean(th.archived);
            return (
              <SwipeArchiveCard
                key={th.threadId}
                archived={isArchived}
                selected={selected}
                ariaCurrent={selected ? "true" : undefined}
                title={th.title}
                actionLabel={isArchived ? tr("unarchiveBtn") : tr("archiveBtn")}
                releaseLabel={isArchived ? tr("swipeReleaseRestore") : tr("swipeReleaseArchive")}
                handleHint={isArchived ? tr("swipeHandleRestoreHint") : tr("swipeHandleArchiveHint")}
                onClick={() => onSelectThread(th.threadId)}
                onSwipeAction={() => {
                  if (isArchived) {
                    onRestoreThread(th.threadId);
                  } else {
                    onRequestArchiveThread(th);
                  }
                }}
              >
                <div className="flex w-full flex-col gap-1.5 p-3">
                  <div className="flex items-center gap-2">
                    <StatusDot status={th.status} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--lg-fg)]">
                      {th.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] text-[var(--lg-muted-fg)] transition-opacity duration-150 group-focus-within/swipe:opacity-0 group-hover/swipe:opacity-0">
                      {formatRelativeTime(lang, th.updatedAt)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--lg-muted-fg)]">
                      <BackendLogo backend={threadBackend} className="size-3" />
                      {threadBackend}
                    </span>
                    {th.protocol === "acp" && (
                      <span className="rounded-md bg-[var(--lg-primary)]/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--lg-primary)]">
                        {tr("acpBadge")}
                      </span>
                    )}
                    {th.model && (
                      <span className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--lg-muted-fg)]">
                        {th.model}
                      </span>
                    )}
                    <span
                      title={th.sandbox}
                      className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--lg-muted-fg)]"
                    >
                      {formatSandboxLabel(th.sandbox, tr)}
                    </span>
                    {th.pendingApprovalsCount > 0 && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                        {tr("badgePendingApprovals", { n: th.pendingApprovalsCount })}
                      </span>
                    )}
                    {th.originRun && (
                      <span className="rounded-full bg-[var(--lg-primary)]/12 px-2 py-0.5 text-[10.5px] font-medium text-[var(--lg-primary)]">
                        {tr("badgeTakeoverFrom", { cmd: th.originRun.command })}
                      </span>
                    )}
                  </div>
                </div>
              </SwipeArchiveCard>
            );
          })
        )}
      </div>
    </div>
  );
}

export interface CodexPaneProps {
  capabilities: CapabilitiesData | null;
  catalogs: BackendCatalog[];
  threads: CodexThreadSummary[];
  backends: BackendProfileRecord[];
  agentFilter: string;
  archiveFilter: ArchiveFilter;
  archivedCount: number;
  selectedThreadId: string | null;
  selectedThreadDetail: CodexThreadDetail | null;
  threadOverride: Partial<ChatDraftConfig> | undefined;
  draftConfig: ChatDraftConfig;
  composerText: string;
  composerAttachments: AttachmentItem[];
  submittingTurn: boolean;
  syncError: string;
  isNarrow: boolean;
  onAgentFilterChange: (next: string) => void;
  onArchiveFilterChange: (next: ArchiveFilter) => void;
  onSelectThread: (threadId: string) => void;
  onRequestArchiveThread: (thread: CodexThreadSummary) => void;
  onRestoreThread: (threadId: string) => void;
  onOpenNewThread: () => void;
  onOpenModelPicker: () => void;
  onOpenAgentSettings: () => void;
  onComposerChange: (text: string) => void;
  onAddAttachments: (items: AttachmentItem[]) => void;
  onRemoveAttachment: (index: number) => void;
  onToggleComputerUse: (enabled: boolean) => void;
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
  catalogs,
  threads,
  backends,
  agentFilter,
  archiveFilter,
  archivedCount,
  selectedThreadId,
  selectedThreadDetail,
  threadOverride,
  draftConfig,
  composerText,
  composerAttachments,
  submittingTurn,
  syncError,
  isNarrow,
  onAgentFilterChange,
  onArchiveFilterChange,
  onSelectThread,
  onRequestArchiveThread,
  onRestoreThread,
  onOpenNewThread,
  onOpenModelPicker,
  onOpenAgentSettings,
  onComposerChange,
  onAddAttachments,
  onRemoveAttachment,
  onToggleComputerUse,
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
  const [dragActive, setDragActive] = useState(false);

  const filteredThreads = useMemo(
    () =>
      agentFilter === "all"
        ? threads
        : threads.filter((t) => (t.backend || "codex") === agentFilter),
    [threads, agentFilter],
  );
  const agentOptions = useMemo(
    () => buildChatAgentOptions(threads, backends, agentFilter, tr),
    [threads, backends, agentFilter, tr],
  );
  const currentAgentOpt = agentOptions.find((o) => o.value === agentFilter) || agentOptions[0];

  const th = selectedThreadDetail ? { ...selectedThreadDetail, ...threadOverride } : null;
  const cap = capabilities?.codexAppServer;
  const anyChatAgentAvailable = Boolean(
    cap?.available ||
      backends.some((b) => b.acp_available || b.acpAvailable) ||
      catalogs.some((c) => c.acpAvailable),
  );

  useEffect(() => {
    setDenyDraftId(null);
    setDenyReasonText("");
  }, [selectedThreadId]);

  if (cap && !anyChatAgentAvailable && threads.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-[var(--lg-border-strong)] bg-[var(--lg-surface)] text-[var(--lg-muted-fg)]">
          <HugeiconsIcon icon={AiChat02Icon} className="size-6" />
        </span>
        <div className="space-y-1">
          <h2 className="m-0 text-[15px] font-semibold text-[var(--lg-fg)]">{tr("codexMissingTitle")}</h2>
          <p className="mx-auto max-w-sm text-[12.5px] text-[var(--lg-muted-fg)]">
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

  const activeBackend = th?.backend || draftConfig.backend || "codex";
  const activeModel = th?.model || draftConfig.model || tr("optionDefault");
  const activeEffort = th?.effort !== undefined ? th.effort : draftConfig.effort || "";
  const activeSandbox = th?.sandbox || draftConfig.sandbox || "read-only";
  const activePolicy = th?.approvalPolicy || draftConfig.approvalPolicy || "on-request";
  const activeComputerUse = Boolean(
    activeBackend === "codex" && (th?.computerUse ?? draftConfig.computerUse ?? capabilities?.computerUse?.enabled),
  );
  const isStreaming = th?.status === "running" || th?.status === "waiting_approval";
  const canSend = Boolean(composerText.trim() || composerAttachments.length > 0) && !submittingTurn;

  const activeCatalog = catalogs.find((c) => c.name === activeBackend);
  const modelDisplayName =
    activeCatalog?.models?.find((m) => m.id === activeModel)?.label ||
    activeCatalog?.models?.find((m) => m.id === activeModel)?.displayName ||
    capabilities?.models?.find((m) => m.id === activeModel)?.label ||
    capabilities?.models?.find((m) => m.id === activeModel)?.displayName ||
    activeModel;

  const configHeader = (
    <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--lg-border)] px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        {isNarrow ? (
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {/* Row 1: Full-width conversation selector + New Chat (+ Archive when selected) */}
            <div className="flex min-w-0 items-center gap-2">
              <div className="min-w-0 flex-1">
                <GlassFilterDropdown
                  fullWidth
                  align="start"
                  value={selectedThreadId || ""}
                  onValueChange={(v) => v && onSelectThread(v)}
                  triggerLabel={th ? th.title : tr("selectThreadPlaceholder", { n: filteredThreads.length })}
                  ariaLabel={tr("sectionThreads")}
                  options={filteredThreads.map((t) => ({
                    value: t.threadId,
                    label: t.title,
                    icon: <BackendLogo backend={t.backend || "codex"} className="size-3.5" />,
                    badge: formatExecStatus(t.status, tr),
                  }))}
                />
              </div>
              {th && (
                <GlassButton
                  size="sm"
                  material="tinted"
                  aria-label={th.archived ? tr("unarchiveBtn") : tr("archiveBtn")}
                  title={th.archived ? tr("unarchiveBtn") : tr("archiveBtn")}
                  className={`w-8 shrink-0 bg-[#eceef2] !px-0 text-neutral-900 transition-colors dark:bg-[#23272e] dark:text-neutral-100 ${
                    th.archived
                      ? "hover:bg-emerald-500 hover:text-white dark:hover:bg-emerald-500 dark:hover:text-white"
                      : "hover:bg-amber-500 hover:text-white dark:hover:bg-amber-400 dark:hover:text-neutral-950"
                  }`}
                  onClick={() => (th.archived ? onRestoreThread(th.threadId) : onRequestArchiveThread(th))}
                >
                  <HugeiconsIcon icon={th.archived ? RotateClockwiseIcon : Archive02Icon} />
                </GlassButton>
              )}
              <GlassButton
                size="sm"
                material="tinted"
                aria-label={tr("newChatShort")}
                title={tr("newChatShort")}
                className="w-8 shrink-0 bg-[#007AFF] !px-0 text-white dark:bg-[#0A84FF]"
                onClick={onOpenNewThread}
              >
                <HugeiconsIcon icon={Add01Icon} />
              </GlassButton>
            </div>
            {/* Row 2: Balanced split — Active/Archived left, Agent filter right */}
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
                value={agentFilter}
                onValueChange={onAgentFilterChange}
                triggerIcon={
                  agentFilter === "all" ? (
                    <HugeiconsIcon icon={CpuIcon} className="size-3.5" />
                  ) : (
                    <BackendLogo backend={agentFilter} className="size-3.5" />
                  )
                }
                triggerLabel={currentAgentOpt?.label || tr("agentAll")}
                ariaLabel={`${tr("agentFilterLabel")} · ${currentAgentOpt?.label || tr("agentAll")}`}
                options={agentOptions}
                className="min-w-0 shrink-0"
              />
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <StatusDot status={th?.status || "idle"} />
              <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--lg-fg)]">
                {th ? th.title : tr("domainCodex")}
              </span>
              {th && (
                <span className="hidden rounded-full border border-[var(--lg-border)] bg-[var(--lg-muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--lg-muted-fg)] sm:inline-block">
                  {shortPath(th.cwd)}
                </span>
              )}
            </div>
            {th && (
              <GlassButton
                size="sm"
                material="tinted"
                aria-label={th.archived ? tr("unarchiveBtn") : tr("archiveBtn")}
                title={th.archived ? tr("unarchiveBtn") : tr("archiveBtn")}
                className={`w-8 shrink-0 bg-[#eceef2] !px-0 text-neutral-900 transition-colors dark:bg-[#23272e] dark:text-neutral-100 ${
                  th.archived
                    ? "hover:bg-emerald-500 hover:text-white dark:hover:bg-emerald-500 dark:hover:text-white"
                    : "hover:bg-amber-500 hover:text-white dark:hover:bg-amber-400 dark:hover:text-neutral-950"
                }`}
                onClick={() => (th.archived ? onRestoreThread(th.threadId) : onRequestArchiveThread(th))}
              >
                <HugeiconsIcon icon={th.archived ? RotateClockwiseIcon : Archive02Icon} />
              </GlassButton>
            )}
          </div>
        )}
      </div>

      {/* Context strip + Liquid Glass Model Picker Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11.5px] text-[var(--lg-muted-fg)]">
          <span
            className="inline-flex min-w-0 items-center gap-1"
            title={th?.cwd || draftConfig.cwd}
          >
            <HugeiconsIcon icon={Folder01Icon} className="size-3.5 shrink-0" />
            <span className="truncate">{shortPath(th?.cwd || draftConfig.cwd) || tr("noDirSelected")}</span>
          </span>
          <span className="inline-flex items-center gap-1" title={`${activeSandbox} · ${activePolicy}`}>
            <HugeiconsIcon icon={Shield01Icon} className="size-3.5 shrink-0" />
            <span>
              {formatSandboxLabel(activeSandbox, tr)} · {formatPolicyLabel(activePolicy, tr)}
            </span>
          </span>
          {th?.protocol === "acp" && (
            <span className="rounded-full bg-[var(--lg-primary)]/12 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--lg-primary)]">
              {tr("acpBadge")}
            </span>
          )}
          {activeComputerUse && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--lg-primary)]/12 px-2 py-0.5 text-[10.5px] font-medium text-[var(--lg-primary)]">
              <HugeiconsIcon icon={ComputerIcon} className="size-3" />
              {tr("labelComputerUse")}
            </span>
          )}
        </div>

        <GlassButton
          size="sm"
          material="tinted"
          data-testid="chat-model-picker-btn"
          onClick={onOpenModelPicker}
          disabled={Boolean(selectedThreadId && !selectedThreadDetail)}
          icon={<HugeiconsIcon icon={ChevronDownIcon} />}
          className="max-w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <BackendLogo backend={activeBackend} className="size-3.5 shrink-0" />
            <span className="truncate font-semibold">{modelDisplayName}</span>
            {activeEffort && (
              <span
                data-testid="chat-active-effort"
                className="border-l border-current/20 pl-1.5 text-[11px] font-normal opacity-75"
              >
                {formatEffortLabel(activeEffort, tr)}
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
        <div className="flex flex-1 items-center justify-center p-6">
          <GlassLoading variant="inline" label={syncError || tr("threadLoading")} />
        </div>
      </div>
    );
  }

  if (!th) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {configHeader}
        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-[var(--lg-border-strong)] bg-[var(--lg-surface)] text-[var(--lg-primary)]">
            <HugeiconsIcon icon={AiChat02Icon} className="size-6" />
          </span>
          <div className="space-y-1">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--lg-fg)]">{tr("emptyCodexTitle")}</h2>
            <p className="mx-auto max-w-sm text-[12.5px] leading-relaxed text-[var(--lg-muted-fg)]">
              {agentFilter !== "all" && agentFilter !== "codex"
                ? tr("agentChatUnsupportedHint")
                : tr("emptyCodexDesc")}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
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
            {agentFilter !== "all" && agentFilter !== "codex" && (
              <GlassButton
                size="md"
                material="tinted"
                className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                icon={<HugeiconsIcon icon={SlidersHorizontalIcon} />}
                iconPosition="start"
                onClick={onOpenAgentSettings}
              >
                {tr("manageAgents")}
              </GlassButton>
            )}
          </div>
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
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--lg-primary)]/30 bg-[var(--lg-primary)]/8 px-3.5 py-2.5 text-[12px]">
              <div className="min-w-0 flex-1">
                <strong className="text-[var(--lg-fg)]">{tr("originRunBanner")}</strong>:{" "}
                <span className="font-mono">{th.originRun.command}</span> ·{" "}
                <span className="font-mono">{th.originRun.runId}</span>
                {th.originRun.summary && (
                  <p className="mt-1 mb-0 text-[var(--lg-muted-fg)]">{th.originRun.summary}</p>
                )}
              </div>
              <GlassButton size="sm" onClick={() => onViewOriginRun(th.originRun!.runId)}>
                {tr("viewOriginRun")}
              </GlassButton>
            </div>
          )}

          {(!th.turns || th.turns.length === 0) && (
            <div className="py-12 text-center text-[13px] text-[var(--lg-muted-fg)]">
              {tr("threadReadyHint")}
            </div>
          )}

          {(th.turns || []).map((turn) => {
            if (turn.role === "user") {
              return (
                <div
                  key={turn.turnId}
                  className="flex max-w-[86%] flex-col gap-2 self-end rounded-2xl rounded-br-md border border-[var(--lg-primary)]/28 bg-[var(--lg-primary)]/10 px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-[var(--lg-fg)]"
                >
                  {turn.isSteer && (
                    <div>
                      <span className="rounded-full bg-[var(--lg-primary)]/18 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--lg-primary)]">
                        {tr("steerBadge")}
                      </span>
                    </div>
                  )}
                  {turn.attachments && turn.attachments.length > 0 && (
                    <AttachmentStrip attachments={turn.attachments} readonly />
                  )}
                  {turn.userText ? <div>{turn.userText}</div> : null}
                </div>
              );
            }

            return (
              <div key={turn.turnId} className="flex flex-col gap-2.5">
                {(turn.blocks || []).map((b, bi) => {
                  if (b.kind === "reasoning") {
                    const rawDetail = (b.fullText || "").trim();
                    const summaryText = (b.summary || "").trim();
                    const hasDetail = Boolean(
                      rawDetail &&
                        rawDetail !== "思考中…" &&
                        rawDetail !== "Thinking…" &&
                        rawDetail !== summaryText,
                    );
                    const reasoningHeader = (
                      <>
                        <span className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--lg-muted-fg)]">
                          {tr("reasoningLabel")}
                        </span>
                        <span
                          className={`min-w-0 flex-1 truncate ${
                            b.status === "streaming" ? "shimmer-text" : "text-[var(--lg-muted-fg)]"
                          }`}
                        >
                          {summaryText || tr("thinking")}
                        </span>
                        {b.durationMs ? (
                          <span className="font-mono text-[10.5px] text-[var(--lg-muted-fg)]">
                            {(b.durationMs / 1000).toFixed(1)}s
                          </span>
                        ) : null}
                      </>
                    );

                    if (!hasDetail) {
                      return (
                        <div
                          key={bi}
                          data-testid="reasoning-non-expandable"
                          className="exec-block flex items-center gap-2 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 text-[12px]"
                        >
                          {reasoningHeader}
                        </div>
                      );
                    }

                    return (
                      <details
                        key={bi}
                        data-testid="reasoning-expandable"
                        open={b.status === "streaming"}
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--lg-hover)]">
                          {reasoningHeader}
                          <HugeiconsIcon
                            icon={ChevronDownIcon}
                            className="size-3.5 text-[var(--lg-muted-fg)] transition-transform duration-200 group-open:rotate-180"
                          />
                        </summary>
                        <div className="border-t border-[var(--lg-border)] bg-[var(--lg-code)] p-3">
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {rawDetail}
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
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--lg-hover)]">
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
                                  ? "bg-emerald-500/15 text-[var(--lg-kind-new)]"
                                  : "bg-rose-500/15 text-[var(--lg-kind-removed)]"
                              }`}
                            >
                              {tr("exitCodeBadge", { code: b.exitCode })}
                            </span>
                          )}
                          <HugeiconsIcon
                            icon={ChevronDownIcon}
                            className="size-3.5 text-[var(--lg-muted-fg)] transition-transform duration-200 group-open:rotate-180"
                          />
                        </summary>
                        <div className="border-t border-[var(--lg-border)] bg-[var(--lg-code)] p-3">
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
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--lg-hover)]">
                          <span className="rounded bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                            {b.changeKind || "M"}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-mono">{b.path}</span>
                          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--lg-kind-new)]">
                            +{b.additions || 0}
                          </span>
                          <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--lg-kind-removed)]">
                            -{b.deletions || 0}
                          </span>
                        </summary>
                        <div className="border-t border-[var(--lg-border)] p-2.5">
                          <DiffView unifiedDiff={b.unifiedDiff} emptyText={tr("noDiffContent")} />
                        </div>
                      </details>
                    );
                  }
                  if (b.kind === "mcp_tool") {
                    const toolDetail = (b.summary || "").trim();
                    if (!toolDetail) {
                      return (
                        <div
                          key={bi}
                          className="exec-block flex items-center gap-2 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 text-[12px]"
                        >
                          <span className="rounded bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                            {b.server}/{b.tool}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <details
                        key={bi}
                        className="disclose exec-block group overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
                      >
                        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] select-none hover:bg-[var(--lg-hover)]">
                          <span className="rounded bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                            {b.server}/{b.tool}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[var(--lg-muted-fg)]">
                            {toolDetail}
                          </span>
                          <HugeiconsIcon
                            icon={ChevronDownIcon}
                            className="size-3.5 text-[var(--lg-muted-fg)] transition-transform duration-200 group-open:rotate-180"
                          />
                        </summary>
                        <div className="border-t border-[var(--lg-border)] bg-[var(--lg-code)] p-3">
                          <pre className="m-0 max-h-72 overflow-auto font-mono text-[11.5px] whitespace-pre-wrap break-words">
                            {toolDetail}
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
                  <div className="flex items-center gap-2 px-1 text-[11px] text-[var(--lg-muted-fg)]">
                    <span className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5">
                      {formatExecStatus(turn.status, tr)}
                    </span>
                    {turn.durationMs ? (
                      <span className="font-mono tabular-nums">{(turn.durationMs / 1000).toFixed(1)}s</span>
                    ) : null}
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={() => onShareThread(th.threadId, turn.turnId)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)] transition-colors hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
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

      {/* Composer with Drag-and-Drop, Paste & Bottom-Right `+` Attachment/Computer Use Menu */}
      <div className="shrink-0 border-t border-[var(--lg-border)] px-4 py-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragActive(false);
          }}
          onDrop={async (e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer?.files?.length) {
              try {
                const items = await uploadFilesToAttachments(e.dataTransfer.files);
                if (items.length > 0) onAddAttachments(items);
              } catch (err) {
                toast.error((err as Error).message);
              }
            }
          }}
          className={`relative mx-auto flex max-w-[820px] flex-col gap-2 rounded-2xl border bg-[var(--lg-surface)] px-4 py-3 transition-colors ${
            dragActive
              ? "border-[var(--lg-primary)] ring-2 ring-[var(--lg-primary)]/20"
              : isStreaming
                ? "border-[var(--lg-primary)]/55 ring-2 ring-[var(--lg-primary)]/12"
                : "border-[var(--lg-border-strong)] focus-within:border-[var(--lg-primary)] focus-within:ring-2 focus-within:ring-[var(--lg-primary)]/15"
          }`}
        >
          {dragActive && (
            <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl bg-[var(--lg-primary)]/12 text-[12.5px] font-semibold text-[var(--lg-primary)] backdrop-blur-xs">
              {tr("attachDropOverlay")}
            </div>
          )}

          <AttachmentStrip
            attachments={composerAttachments}
            removeLabel={tr("attachRemove")}
            onRemove={onRemoveAttachment}
          />

          <textarea
            id="composer-input"
            rows={2}
            value={composerText}
            onChange={(e) => onComposerChange(e.target.value)}
            onPaste={async (e) => {
              const files = e.clipboardData?.files;
              if (files && files.length > 0) {
                e.preventDefault();
                try {
                  const items = await uploadFilesToAttachments(files);
                  if (items.length > 0) onAddAttachments(items);
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSendOrSteer();
              }
            }}
            placeholder={isStreaming ? tr("composerPlaceholderStreaming") : tr("composerPlaceholderIdle")}
            className="max-h-36 min-h-[38px] w-full resize-none border-0 bg-transparent text-[13px] leading-relaxed text-[var(--lg-fg)] outline-none placeholder:text-[var(--lg-muted-fg)]"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {activeComputerUse && (
                <button
                  type="button"
                  onClick={() => onToggleComputerUse(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--lg-primary)]/14 px-2 py-0.5 text-[11px] font-semibold text-[var(--lg-primary)] transition-colors hover:bg-[var(--lg-primary)]/22"
                >
                  <HugeiconsIcon icon={ComputerIcon} className="size-3.5" />
                  <span>{tr("computerUseToggle")}</span>
                </button>
              )}
              <span className="truncate text-[11.5px] text-[var(--lg-muted-fg)]">
                {composerText ? tr("draftStored") : tr("draftHint")}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <AttachPlusMenu
                cwd={th?.cwd || draftConfig.cwd}
                disabled={submittingTurn}
                showComputerUse={activeBackend === "codex"}
                computerUse={activeComputerUse}
                attachmentsCount={composerAttachments.length}
                onAddAttachments={onAddAttachments}
                onToggleComputerUse={onToggleComputerUse}
                tr={tr}
              />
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
                  {th?.protocol !== "acp" && (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
                      disabled={!canSend}
                      icon={<HugeiconsIcon icon={ArrowRight02Icon} />}
                      iconPosition="start"
                      onClick={onSendOrSteer}
                    >
                      {tr("btnSteer")}
                    </GlassButton>
                  )}
                </>
              ) : (
                <GlassButton
                  size="sm"
                  material="tinted"
                  aria-label={tr("btnSend")}
                  title={tr("btnSend")}
                  className="w-8 bg-[#007AFF] !px-0 text-white dark:bg-[#0A84FF]"
                  disabled={!canSend}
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
      className={`approval-card flex flex-col gap-3 rounded-2xl border bg-[var(--lg-surface)] p-4 shadow-xs ${
        highRisk ? "border-[var(--lg-kind-removed)]/55" : "border-amber-500/45"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            highRisk
              ? "bg-rose-500/15 text-[var(--lg-kind-removed)]"
              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          }`}
        >
          {tr("approvalBadge", { kind: appr.kind })}
        </span>
        <strong className="min-w-0 flex-1 text-[13px] font-semibold text-[var(--lg-fg)]">
          {appr.title}
        </strong>
      </div>

      {appr.reason && <p className="m-0 text-[12px] text-[var(--lg-muted-fg)]">{appr.reason}</p>}

      {appr.kind === "commandExecution" && appr.commandPayload && (
        <div className="flex flex-col gap-2">
          <pre className="m-0 max-h-56 overflow-auto rounded-xl bg-[var(--lg-code)] p-3 font-mono text-[11.5px] whitespace-pre-wrap break-words">
            {appr.commandPayload.command}
          </pre>
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-[var(--lg-muted-fg)]">
            <span className="rounded-md bg-[var(--lg-muted)] px-2 py-0.5">
              cwd: {shortPath(appr.commandPayload.cwd)}
            </span>
            <span className="rounded-md bg-[var(--lg-muted)] px-2 py-0.5">
              {formatSandboxLabel(appr.commandPayload.sandbox, tr)}
            </span>
          </div>
        </div>
      )}

      {appr.kind === "fileChange" && appr.fileChangePayload && (
        <div className="flex flex-col gap-2">
          {appr.fileChangePayload.files.map((f, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 font-mono text-[11.5px]">
                <span className="rounded bg-[var(--lg-muted)] px-1.5 py-0.5 text-[10.5px]">{f.kind}</span>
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
              className="cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)] hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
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
        <h3 className="m-0 px-1 text-[11.5px] font-semibold text-[var(--lg-muted-fg)]">
          {tr("inspectorContext")}
        </h3>
        <div className="rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-3">
          <dl className="m-0 grid grid-cols-[64px_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-[11.5px]">
            <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("inspectorDir")}</dt>
            <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">{thread.cwd}</dd>
            <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("inspectorSandbox")}</dt>
            <dd className="m-0 text-[var(--lg-fg)]" title={thread.sandbox}>
              {formatSandboxLabel(thread.sandbox, tr)}
            </dd>
            <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("inspectorApproval")}</dt>
            <dd className="m-0 text-[var(--lg-fg)]" title={thread.approvalPolicy}>
              {formatPolicyLabel(thread.approvalPolicy, tr)}
            </dd>
          </dl>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 px-1 text-[11.5px] font-semibold text-[var(--lg-muted-fg)]">
          {tr("inspectorTouchedFiles")} ({thread.touchedFiles?.length || 0})
        </h3>
        {thread.touchedFiles && thread.touchedFiles.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {thread.touchedFiles.map((f, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className="rounded bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10.5px]">
                  {f.status}
                </span>
                <button
                  type="button"
                  onClick={() => openFileInHost(thread.cwd, f.path)}
                  className="min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-[var(--lg-border)] bg-[var(--lg-surface)] px-2 py-1 text-left font-mono text-[11px] hover:border-[var(--lg-primary)]/50 hover:text-[var(--lg-primary)]"
                >
                  {f.path}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 px-1 text-[12px] text-[var(--lg-muted-fg)]">{tr("inspectorNoFiles")}</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 px-1 text-[11.5px] font-semibold text-[var(--lg-muted-fg)]">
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
                  className="flex items-center gap-2 rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-2.5 py-2 text-[11.5px]"
                >
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      h.decision === "deny"
                        ? "bg-rose-500/15 text-[var(--lg-kind-removed)]"
                        : "bg-emerald-500/15 text-[var(--lg-kind-new)]"
                    }`}
                  >
                    {h.decision === "deny"
                      ? tr("approvalDeny")
                      : h.decision === "allow_session"
                        ? tr("approvalAllowSession")
                        : h.decision === "allow"
                          ? tr("approvalAllow")
                          : h.decision}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{h.title}</span>
                </div>
              ))}
          </div>
        ) : (
          <p className="m-0 px-1 text-[12px] text-[var(--lg-muted-fg)]">{tr("inspectorNoAudit")}</p>
        )}
      </section>
    </aside>
  );
}
