import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, FileSearchIcon, StopIcon } from "@hugeicons/core-free-icons";
import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { followGlass } from "@/components/liquid-glass/glass-layer";
import {
  createConfirm,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { GlassToaster, toast } from "@/components/liquid-glass/glass-toast";
import { ArchiveSlideDialog } from "@/components/ArchiveSlideDialog";
import { CodexInspector, CodexPane, CodexSidebar } from "@/components/CodexPane";
import { FindingsPanel, type DispositionDraft } from "@/components/FindingsPanel";
import { ModalsSection } from "@/components/ModalsSection";
import { ModelPickerDialog } from "@/components/ModelPickerDialog";
import { NewTaskDialog } from "@/components/NewTaskDialog";
import { ParentReportPane } from "@/components/ParentActivityPanel";
import { RunDetailPane, type DiffCacheEntry } from "@/components/RunDetailPane";
import { RunsSidebar } from "@/components/RunsSidebar";
import { SettingsDialog } from "@/components/SettingsPane";
import { TopBar } from "@/components/TopBar";
import { apiJson, getSidecar, uriToFsPath } from "@/lib/api";
import { invalidateRolesCache, prefetchConfigCaches } from "@/lib/config-cache";
import { persistLang, resolveIndependentInitialLang, translate } from "@/lib/i18n";
import { defaultRunTab, shouldRefreshRun } from "@/lib/run-detail";
import {
  buildSummaryQueryString,
  extractConversationIdFromEvent,
  extractHostContextFromMessage,
  readLiveConversationId,
  RunsSyncController,
  type ConversationFetchSnapshot,
  type WorkspaceFetchSnapshot,
} from "@/lib/runs-sync";
import { useLiquidTheme } from "@/lib/theme";
import type {
  ArchiveDialogState,
  ArchiveFilter,
  AttachmentItem,
  BackendCatalog,
  CapabilitiesData,
  ChatDraftConfig,
  CodexThreadDetail,
  CodexThreadSummary,
  DomainTab,
  FindingFilter,
  ModelPickerValue,
  ParentReportSelection,
  RunDetail,
  RunScope,
  RunSubtab,
  RunSummary,
  SettingsTab,
  ShareModalState,
  SummaryData,
  UiLang,
  UpdateStatusData,
} from "@/types";

const DEFAULT_SANDBOXES = [
  { id: "read-only", label: "read-only" },
  { id: "workspace-write", label: "workspace-write" },
  { id: "danger-full-access", label: "danger-full-access" },
];

const DEFAULT_POLICIES = [
  { id: "on-request", label: "on-request" },
  { id: "untrusted", label: "untrusted" },
  { id: "never", label: "never" },
];

function hardReloadPanel(bustKey?: string, explicitConversationId?: string) {
  try {
    const url = new URL(window.location.href);
    const convId =
      (explicitConversationId || "").trim() ||
      readLiveConversationId(getSidecar(), window.location.search, window.location.hash);
    if (convId) {
      url.searchParams.set("conversationId", convId);
    }
    url.searchParams.set("_r", bustKey || String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Orch Console] render error:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-dvh items-center justify-center bg-[var(--lg-bg)] p-6 text-[var(--lg-fg)]">
          <div className="max-w-lg rounded-2xl border border-[var(--lg-kind-removed)]/40 bg-[var(--lg-surface)] p-5 shadow-md">
            <strong className="text-[14px] text-[var(--lg-kind-removed)]">Orch Console render error</strong>
            <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-[var(--lg-code)] p-3 font-mono text-[11.5px]">
              {this.state.error.stack || this.state.error.message}
            </pre>
            <div className="mt-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="cursor-pointer rounded-full bg-[#007AFF] px-4 py-1.5 text-[12.5px] font-semibold text-white"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function syncDraftFromCapabilities(prev: ChatDraftConfig, cap: CapabilitiesData | null): ChatDraftConfig {
  if (!cap) return prev;
  const next = { ...prev };
  const backend = next.backend || "codex";
  const cat = cap.catalogs?.[backend];
  const models = cat?.models?.length ? cat.models : backend === "codex" ? cap.models || [] : [];
  const defs = backend === "codex" ? cap.defaults || {} : cat?.defaults || {};
  if (models.length > 0) {
    const validCurrent = models.find((m) => m.id === next.model);
    const defaultFromCfg = defs.model ? models.find((m) => m.id === defs.model) : null;
    const chosen = validCurrent || defaultFromCfg || models.find((m) => m.isDefault) || models[0];
    next.model = chosen.id;

    const efforts = Array.isArray(chosen.efforts)
      ? chosen.efforts
      : cat?.efforts || (backend === "codex" ? ["low", "medium", "high", "xhigh"] : []);
    if (efforts.length === 0) {
      next.effort = "";
    } else if (!efforts.includes(next.effort)) {
      if (defs.effort && efforts.includes(defs.effort)) next.effort = defs.effort;
      else if (chosen.defaultEffort && efforts.includes(chosen.defaultEffort)) next.effort = chosen.defaultEffort;
      else next.effort = efforts[0];
    }

    const tiers = Array.isArray(chosen.serviceTiers) ? chosen.serviceTiers : [];
    if (tiers.length > 0) {
      const tierIds = tiers.map((t) => t.id);
      if (!tierIds.includes(next.serviceTier)) {
        next.serviceTier =
          cap.defaults?.serviceTier && tierIds.includes(cap.defaults.serviceTier)
            ? cap.defaults.serviceTier
            : tierIds[0];
      }
    } else {
      next.serviceTier = "default";
    }
  }
  if (!next.sandbox && cap.defaults?.sandbox) next.sandbox = cap.defaults.sandbox;
  if (!next.approvalPolicy && cap.defaults?.approvalPolicy) next.approvalPolicy = cap.defaults.approvalPolicy;
  return next;
}

export function App() {
  const { theme, toggleTheme } = useLiquidTheme();

  // Synchronous single source of truth for conversationId, workspaceUris, runScope, poll queue & req seq
  const syncRef = useRef<RunsSyncController | null>(null);
  if (!syncRef.current) {
    const initialConvId =
      typeof window !== "undefined"
        ? readLiveConversationId(getSidecar(), window.location.search, window.location.hash)
        : "";
    syncRef.current = new RunsSyncController({ conversationId: initialConvId });
  }
  const syncCtrl = syncRef.current;

  // Independent language state — NEVER overridden by theme messages or backend uiLang
  const [lang, setLangState] = useState<UiLang>(() => resolveIndependentInitialLang());
  const tr = useCallback((key: string, vars?: Record<string, unknown>) => translate(lang, key, vars), [lang]);

  const handleLangChange = useCallback((next: UiLang) => {
    setLangState(next);
    persistLang(next);
  }, []);

  // Responsive viewport dimensions
  const pollTickRef = useRef<((force?: boolean) => Promise<void>) | null>(null);
  const prevWidthRef = useRef(typeof window !== "undefined" ? window.innerWidth : 1024);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024,
  );
  useEffect(() => {
    const onResize = () => {
      const nextWidth = window.innerWidth;
      const wasCollapsed = prevWidthRef.current <= 0;
      prevWidthRef.current = nextWidth;
      setViewportWidth(nextWidth);
      if (wasCollapsed && nextWidth > 0) {
        void pollTickRef.current?.(true);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isWide = viewportWidth >= 900;
  const showInspector = viewportWidth >= 1240;
  const isWideHeader = viewportWidth >= 740;

  // Core app state
  const [conversationId, setConversationId] = useState<string>(() => syncCtrl.conversationId);
  const [workspaceUris, setWorkspaceUris] = useState<string[]>(() => syncCtrl.workspaceUris);
  const [domain, setDomain] = useState<DomainTab>("runs");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("roles");
  const slideTrackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (slideTrackRef.current) {
      followGlass(slideTrackRef.current);
    }
  }, [domain]);

  const [capabilities, setCapabilities] = useState<CapabilitiesData | null>(null);
  const initialBootIdRef = useRef("");
  const initialAssetVersionRef = useRef("");
  const [assetChanged, setAssetChanged] = useState(false);

  const [updateStatus, setUpdateStatus] = useState<UpdateStatusData | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [hotUpdating, setHotUpdating] = useState(false);
  const [hotUpdateMsg, setHotUpdateMsg] = useState("");

  const [summary, setSummary] = useState<SummaryData>({
    pendingApprovalsCount: 0,
    runningSkillRunsCount: 0,
    runningCodexTurnsCount: 0,
    unresolvedBlockingFindingsCount: 0,
    staleReviewsCount: 0,
    cursor: "",
  });

  // Phase 1: Skill Runs state
  const [runScope, setRunScope] = useState<RunScope>(() => syncCtrl.runScope);
  const [runCommandFilter, setRunCommandFilter] = useState(() => syncCtrl.runCommandFilter);
  const [runAgentFilter, setRunAgentFilter] = useState("all");
  const [runArchiveFilter, setRunArchiveFilter] = useState<ArchiveFilter>(() => syncCtrl.runArchiveFilter);
  const [archivedRunsCount, setArchivedRunsCount] = useState(0);
  const [staleRunsCount, setStaleRunsCount] = useState(0);
  const [runQuery, setRunQuery] = useState("");
  const [scopeRuns, setScopeRuns] = useState<RunSummary[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedRunDetail, setSelectedRunDetail] = useState<RunDetail | null>(null);
  const [selectedParentReport, setSelectedParentReport] = useState<ParentReportSelection | null>(null);
  const [runSubtab, setRunSubtab] = useState<RunSubtab | null>(null);
  const detailRequest = useRef<{ key: string } | null>(null);
  const [findingFilter, setFindingFilter] = useState<FindingFilter>("all");
  const [eventFilter, setEventFilter] = useState("all");
  const [expandedDiffFile, setExpandedDiffFile] = useState<string | null>(null);
  const [diffCache, setDiffCache] = useState<Map<string, DiffCacheEntry>>(() => new Map());
  const [disposeDrafts, setDisposeDrafts] = useState<Map<string, DispositionDraft>>(() => new Map());
  const [lastSync, setLastSync] = useState("");
  const [syncError, setSyncError] = useState("");

  // Phase 2: Chat state
  const [threads, setThreads] = useState<CodexThreadSummary[]>([]);
  const [chatAgentFilter, setChatAgentFilter] = useState("all");
  const [chatArchiveFilter, setChatArchiveFilter] = useState<ArchiveFilter>("active");
  const [archivedThreadsCount, setArchivedThreadsCount] = useState(0);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedThreadDetail, setSelectedThreadDetail] = useState<CodexThreadDetail | null>(null);
  const [draftConfig, setDraftConfig] = useState<ChatDraftConfig>({
    backend: "codex",
    protocol: "auto",
    cwd: "",
    useWorktree: false,
    computerUse: false,
    model: "",
    effort: "",
    sandbox: "",
    approvalPolicy: "",
    serviceTier: "",
  });
  const [loadingModels, setLoadingModels] = useState(false);
  const threadDraftsRef = useRef<Map<string, string>>(new Map());
  const threadAttachmentsRef = useRef<Map<string, AttachmentItem[]>>(new Map());
  const [threadOverrides, setThreadOverrides] = useState<Map<string, Partial<ChatDraftConfig>>>(() => new Map());
  const [composerText, setComposerText] = useState("");
  const [composerAttachments, setComposerAttachments] = useState<AttachmentItem[]>([]);
  const [submittingTurn, setSubmittingTurn] = useState(false);

  // Dialogs
  const [newThreadModalOpen, setNewThreadModalOpen] = useState(false);
  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [chatModelPickerOpen, setChatModelPickerOpen] = useState(false);
  const [shareModal, setShareModal] = useState<ShareModalState | null>(null);
  const [archiveModal, setArchiveModal] = useState<ArchiveDialogState | null>(null);
  const [askStopRun] = useState(() => createConfirm());

  // Sync <html lang>, document.title, and host tab title whenever lang/summary/domain changes
  useEffect(() => {
    document.documentElement.lang = lang;
    const brand = translate(lang, "appTitle");
    let nextTitle = brand;
    if (summary.pendingApprovalsCount > 0) {
      nextTitle = translate(lang, "tabApprovals", { brand, n: summary.pendingApprovalsCount });
    } else if (summary.runningSkillRunsCount + summary.runningCodexTurnsCount > 0) {
      nextTitle = translate(lang, "tabRunning", {
        brand,
        n: summary.runningSkillRunsCount + summary.runningCodexTurnsCount,
      });
    } else if (summary.unresolvedBlockingFindingsCount > 0) {
      nextTitle = translate(lang, "tabBlocking", { brand, n: summary.unresolvedBlockingFindingsCount });
    } else if (summary.staleReviewsCount > 0 && domain === "runs") {
      nextTitle = translate(lang, "tabStale", { brand });
    }
    document.title = nextTitle;
    getSidecar().ui?.setTabTitle?.(nextTitle);
  }, [lang, summary, domain]);

  // Keep latest UI state in a ref for async polling closure.
  // Authoritative conversationId / workspaceUris / runScope / runCommandFilter / runArchiveFilter live in `syncCtrl`.
  const latestRef = useRef({
    lang,
    domain,
    chatArchiveFilter,
    runs,
    selectedRunId,
    selectedRunDetail,
    selectedParentReport,
    selectedThreadId,
    selectedThreadDetail,
    isWide,
    hotUpdating,
  });
  latestRef.current = {
    lang,
    domain,
    chatArchiveFilter,
    runs,
    selectedRunId,
    selectedRunDetail,
    selectedParentReport,
    selectedThreadId,
    selectedThreadDetail,
    isWide,
    hotUpdating,
  };

  const syncHostConversationId = useCallback(
    (opts: { pushed?: string | null; fetchSnapshot?: ConversationFetchSnapshot; triggerPoll?: boolean } = {}) => {
      const res = syncCtrl.syncConversationId({
        sidecar: getSidecar(),
        search: typeof window !== "undefined" ? window.location.search : "",
        hash: typeof window !== "undefined" ? window.location.hash : "",
        ...(opts.pushed !== undefined ? { pushed: opts.pushed } : {}),
        ...(opts.fetchSnapshot !== undefined ? { fetchSnapshot: opts.fetchSnapshot } : {}),
      });
      if (res.changed) {
        setConversationId(res.conversationId);
      }
      if (res.scopeChanged) {
        setRunScope(res.runScope);
      }
      if ((res.changed || res.scopeChanged) && syncCtrl.runScope === "conversation") {
        latestRef.current.selectedParentReport = null;
        latestRef.current.selectedRunId = null;
        latestRef.current.selectedRunDetail = null;
        setSelectedParentReport(null);
        setSelectedRunId(null);
        setSelectedRunDetail(null);
        setRunSubtab(null);
      }
      if ((res.changed || res.scopeChanged) && opts.triggerPoll !== false) {
        void pollTickRef.current?.(true);
      }
      return res;
    },
    [syncCtrl],
  );

  const applyWorkspaceUris = useCallback(
    (
      rawUris: unknown,
      { fetchSnapshot, triggerPoll = false }: { fetchSnapshot?: WorkspaceFetchSnapshot; triggerPoll?: boolean } = {},
    ) => {
      const res = syncCtrl.applyWorkspaceUris(rawUris, fetchSnapshot ? { fetchSnapshot } : undefined);
      if (res.stale) {
        return res;
      }
      if (res.changed) {
        setWorkspaceUris(res.workspaceUris);
      }
      if (res.workspaceUris[0]) {
        setDraftConfig((prev) => (prev.cwd ? prev : { ...prev, cwd: uriToFsPath(res.workspaceUris[0]) }));
      }
      const convRes = syncHostConversationId({ triggerPoll: false });
      if (triggerPoll || convRes.changed || convRes.scopeChanged) {
        void pollTickRef.current?.(true);
      }
      return res;
    },
    [syncCtrl, syncHostConversationId],
  );

  const refreshRunsList = useCallback(
    async (
      overrideScope?: RunScope,
      overrideCmd?: string,
      overrideArchived?: ArchiveFilter,
      opts: { force?: boolean } = {},
    ) => {
      return syncCtrl.refreshRuns({
        fetchJson: (url) => apiJson(url),
        overrideScope,
        overrideCmd,
        overrideArchived,
        force: Boolean(opts.force),
        onApply: ({ allList, filteredList, archivedCount, staleCount }) => {
          latestRef.current.runs = filteredList;
          setScopeRuns(allList);
          setRuns(filteredList);
          setArchivedRunsCount(archivedCount);
          setStaleRunsCount(staleCount);
          if (
            latestRef.current.isWide &&
            !latestRef.current.selectedRunId &&
            !latestRef.current.selectedParentReport &&
            filteredList.length > 0
          ) {
            latestRef.current.selectedRunId = filteredList[0].runId;
            setRunSubtab(null);
            setSelectedRunId(filteredList[0].runId);
          }
        },
      });
    },
    [syncCtrl],
  );

  const refreshSelectedRunDetail = useCallback(async (ifRevision?: string) => {
    const cur = latestRef.current;
    const id = cur.selectedRunId;
    if (!id) return;
    const qs = new URLSearchParams({
      conversationId: syncCtrl.conversationId,
      workspaceUris: syncCtrl.workspaceUris.join(","),
      includeEvents: "0",
    });
    const key = `${id}?${qs}`;
    if (detailRequest.current?.key === key) return;
    const request = { key };
    detailRequest.current = request;
    if (ifRevision) qs.set("ifRevision", ifRevision);
    try {
      const detail = await apiJson<RunDetail | { unchanged: true }>(`/api/runs/${encodeURIComponent(id)}?${qs}`);
      if (detailRequest.current === request && latestRef.current.selectedRunId === id && !("unchanged" in detail)) {
        setSelectedRunDetail(detail);
        setRunSubtab((prev) => prev ?? defaultRunTab(detail.executionStatus));
      }
    } finally {
      if (detailRequest.current === request) detailRequest.current = null;
    }
  }, [syncCtrl]);

  const activateThread = useCallback((id: string | null, detail: CodexThreadDetail | null = null) => {
    setSelectedThreadId((prevId) => {
      if (prevId !== id) {
        if (prevId) {
          threadDraftsRef.current.set(prevId, composerText);
          threadAttachmentsRef.current.set(prevId, composerAttachments);
        }
        setComposerText((id && threadDraftsRef.current.get(id)) || "");
        setComposerAttachments((id && threadAttachmentsRef.current.get(id)) || []);
        setSelectedThreadDetail(detail);
      } else if (detail) {
        setSelectedThreadDetail(detail);
      }
      return id;
    });
  }, [composerText, composerAttachments]);

  const refreshThreadsList = useCallback(
    async ({
      syncServer = false,
      overrideArchived,
    }: { syncServer?: boolean; overrideArchived?: ArchiveFilter } = {}) => {
      const cur = latestRef.current;
      const arch = overrideArchived ?? cur.chatArchiveFilter;
      const qs = new URLSearchParams({
        workspaceUris: syncCtrl.workspaceUris.join(","),
        archived: arch,
        limit: "30",
        ...(syncServer ? { sync: "1" } : {}),
      });
      const data = await apiJson<{ threads?: CodexThreadSummary[]; archivedCount?: number }>(
        `/api/codex/threads?${qs.toString()}`,
      );
      const list = data.threads || [];
      setThreads(list);
      setArchivedThreadsCount(data.archivedCount ?? 0);
      if (!latestRef.current.selectedThreadId && list.length > 0) {
        setSelectedThreadId(list[0].threadId);
      }
      return list;
    },
    [syncCtrl],
  );

  const refreshSelectedThreadDetail = useCallback(async (threadIdOverride?: string | null) => {
    const cur = latestRef.current;
    const id = threadIdOverride !== undefined ? threadIdOverride : cur.selectedThreadId;
    if (!id) {
      setSelectedThreadDetail(null);
      return;
    }
    const cursor = cur.selectedThreadDetail?.cursor || 0;
    const qs = new URLSearchParams({ afterCursor: String(cursor), waitMs: "0" });
    const data = await apiJson<{ thread?: CodexThreadDetail }>(
      `/api/codex/threads/${encodeURIComponent(id)}?${qs.toString()}`,
    );
    if (latestRef.current.selectedThreadId === id || threadIdOverride === id) {
      setSelectedThreadDetail(data.thread || null);
    }
  }, []);

  const loadCapabilities = useCallback(async () => {
    try {
      const cap = await apiJson<CapabilitiesData>("/api/capabilities");
      setCapabilities(cap);
      if (!initialBootIdRef.current && cap.bootId) initialBootIdRef.current = cap.bootId;
      if (!initialAssetVersionRef.current && cap.assetVersion) initialAssetVersionRef.current = cap.assetVersion;
      setDraftConfig((prev) => syncDraftFromCapabilities(prev, cap));
    } catch (err) {
      console.error("loadCapabilities failed:", err);
    }
  }, []);

  const refreshCodexModels = useCallback(
    async ({ forceRefresh = false } = {}) => {
      setLoadingModels(true);
      try {
        const qs = forceRefresh ? "?backend=all&refresh=1" : "?backend=all";
        const out = await apiJson<{
          models?: CapabilitiesData["models"];
          modelsLoaded?: boolean;
          defaults?: CapabilitiesData["defaults"];
          options?: CapabilitiesData["options"];
          codexAppServer?: CapabilitiesData["codexAppServer"];
          catalogs?: CapabilitiesData["catalogs"];
        }>(`/api/codex/models${qs}`);
        setCapabilities((prev) => {
          const next: CapabilitiesData = {
            ...(prev || {}),
            models: out.models || prev?.models || [],
            modelsLoaded: Boolean(out.modelsLoaded),
            ...(out.defaults ? { defaults: out.defaults } : {}),
            ...(out.options ? { options: out.options } : {}),
            ...(out.codexAppServer ? { codexAppServer: out.codexAppServer } : {}),
            ...(out.catalogs ? { catalogs: { ...(prev?.catalogs || {}), ...out.catalogs } } : {}),
          };
          setDraftConfig((d) => syncDraftFromCapabilities(d, next));
          return next;
        });
        if (forceRefresh) {
          const totalModels = out.catalogs
            ? Object.values(out.catalogs).reduce((sum, c) => sum + (c.models?.length || 0), 0)
            : (out.models || []).length;
          toast.success(translate(latestRef.current.lang, "modelsRefreshed", { n: totalModels }));
        }
      } catch (err) {
        if (forceRefresh) {
          toast.error(
            translate(latestRef.current.lang, "modelsRefreshFailed", { msg: (err as Error).message }),
          );
        }
      } finally {
        setLoadingModels(false);
      }
    },
    [],
  );

  const UPSTREAM_UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
  const updateCheckInFlightRef = useRef(false);
  const lastUpstreamCheckAtRef = useRef(0);

  const loadUpdateStatus = useCallback(async ({ fetchRemote = false, silent = false } = {}) => {
    if (updateCheckInFlightRef.current) return;
    updateCheckInFlightRef.current = true;
    if (!silent) setCheckingUpdate(true);
    try {
      if (fetchRemote) lastUpstreamCheckAtRef.current = Date.now();
      const data = await apiJson<UpdateStatusData>(
        `/api/system/update-status${fetchRemote ? "?fetch=1" : ""}`,
      );
      setUpdateStatus(data);
      if (fetchRemote && !silent) {
        const r = data.release;
        const g = data.git;
        const releaseActive = r?.source === "latest-json" || r?.source === "github-api";
        if (releaseActive) {
          if (r && r.compatible === false) {
            toast.error(r.incompatReason || translate(latestRef.current.lang, "statusIncompatible"));
          } else if (r?.hasRemoteUpdate) {
            const ver = r.tag || (r.latestVersion ? `v${r.latestVersion}` : "");
            toast.success(
              ver
                ? translate(latestRef.current.lang, "msgReleaseUpdateAvailable", { version: ver })
                : translate(latestRef.current.lang, "msgUpdateAvailable"),
            );
          } else {
            toast.success(translate(latestRef.current.lang, "msgUpToDate"));
          }
        } else if (r?.fetchError) {
          toast.error(translate(latestRef.current.lang, "checkFailed", { msg: r.fetchError }));
        } else if (g?.fetchError) {
          toast.error(translate(latestRef.current.lang, "checkFailed", { msg: g.fetchError }));
        } else if (!g?.remoteName) {
          toast.info(translate(latestRef.current.lang, "msgNoUpstream"));
        } else if (g.hasRemoteUpdate) {
          toast.success(translate(latestRef.current.lang, "msgUpdateAvailable"));
        } else {
          toast.success(translate(latestRef.current.lang, "msgUpToDate"));
        }
      }
    } catch (err) {
      if (!silent) {
        toast.error(translate(latestRef.current.lang, "checkFailed", { msg: (err as Error).message }));
      }
    } finally {
      updateCheckInFlightRef.current = false;
      if (!silent) setCheckingUpdate(false);
    }
  }, []);

  // Adaptive Polling Loop (with queued forced polls so boot/workspace/conversation triggers are never dropped)
  const pollTimerRef = useRef<number | null>(null);
  const lastThreadsCursorRef = useRef("");

  const pollTick = useCallback(
    (force = false) => {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      let latestSum: SummaryData | null = null;
      return syncCtrl.runPoll(
        force,
        async (effectiveForce) => {
          try {
            const convSync = syncHostConversationId({ triggerPoll: false });
            const forceFetch = effectiveForce || convSync.changed || convSync.scopeChanged;
            const sigBeforeSummary = syncCtrl.contextSignature();
            const summaryQs = buildSummaryQueryString({
              conversationId: syncCtrl.conversationId,
              workspaceUris: syncCtrl.workspaceUris,
              force: forceFetch,
            });
            const sum = await apiJson<SummaryData>(`/api/summary?${summaryQs}`);
            latestSum = sum;
            setSummary(sum);

            if (initialBootIdRef.current && sum.bootId && sum.bootId !== initialBootIdRef.current) {
              hardReloadPanel(sum.bootId, syncCtrl.conversationId);
              return { stop: true };
            }
            if (
              initialAssetVersionRef.current &&
              sum.assetVersion &&
              sum.assetVersion !== initialAssetVersionRef.current
            ) {
              setAssetChanged(true);
            }

            syncHostConversationId({ triggerPoll: false });
            const contextChangedDuringSummary = syncCtrl.contextSignature() !== sigBeforeSummary;
            const { shouldPoll: shouldPollRuns, pollKey: runsPollKey } = syncCtrl.shouldPollRuns(
              sum.runsStateCursor,
              forceFetch || contextChangedDuringSummary,
            );
            const threadsCursorKey = `${sum.cursor}|${latestRef.current.chatArchiveFilter}|${syncCtrl.workspaceUris.join(",")}`;
            const shouldPollThreads =
              forceFetch || contextChangedDuringSummary || threadsCursorKey !== lastThreadsCursorRef.current;

            const [runsRes] = await Promise.all([
              shouldPollRuns
                ? refreshRunsList(undefined, undefined, undefined, {
                    force: forceFetch || contextChangedDuringSummary,
                  })
                : Promise.resolve(null),
              shouldPollThreads ? refreshThreadsList() : Promise.resolve(undefined),
            ]);

            if (runsRes && runsRes.applied && !contextChangedDuringSummary) {
              syncCtrl.markRunsPolled(runsPollKey);
            }
            if (contextChangedDuringSummary) {
              syncCtrl.pendingForcePoll = true;
            }
            if (shouldPollThreads) lastThreadsCursorRef.current = threadsCursorKey;

            const listedRuns = runsRes && runsRes.applied ? runsRes.filteredList : latestRef.current.runs;
            const { domain, selectedRunId, selectedRunDetail, selectedParentReport } = latestRef.current;
            if (domain === "runs" && selectedRunId && !selectedParentReport) {
              const listed = listedRuns.find((run) => run.runId === selectedRunId);
              const detail = selectedRunDetail?.runId === selectedRunId ? selectedRunDetail : null;
              if (shouldRefreshRun(detail, listed)) {
                await refreshSelectedRunDetail(
                  !listed && detail?.executionStatus !== "running" ? detail?.detailRevision : undefined,
                );
              }
            } else if (latestRef.current.domain === "codex" && latestRef.current.selectedThreadId) {
              await refreshSelectedThreadDetail();
            }

            setLastSync(
              new Date().toLocaleTimeString(latestRef.current.lang, { hour: "2-digit", minute: "2-digit" }),
            );
            setSyncError("");
          } catch (err) {
            setSyncError((err as Error).message);
          }
        },
        {
          isBlocked: () => latestRef.current.hotUpdating,
          onIdle: () => {
            if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
            const cur = latestRef.current;
            const active =
              cur.selectedRunDetail?.executionStatus === "running" ||
              cur.selectedThreadDetail?.status === "running" ||
              cur.selectedThreadDetail?.status === "waiting_approval" ||
              (latestSum?.runningSkillRunsCount || 0) > 0 ||
              (latestSum?.runningCodexTurnsCount || 0) > 0 ||
              cur.runs.some((r) => r.executionStatus === "running");
            const delay = document.hidden ? 15_000 : active ? 650 : 2800;
            pollTimerRef.current = window.setTimeout(() => void pollTickRef.current?.(), delay);
          },
        },
      );
    },
    [
      syncCtrl,
      syncHostConversationId,
      refreshRunsList,
      refreshThreadsList,
      refreshSelectedRunDetail,
      refreshSelectedThreadDetail,
    ],
  );
  pollTickRef.current = pollTick;

  // Boot effect
  useEffect(() => {
    syncCtrl.resetDisposed();
    const liveSidecar = getSidecar();

    const unsubWorkspace = liveSidecar.onWorkspaceChange?.((uris) => {
      applyWorkspaceUris(uris, { triggerPoll: true });
    });

    const unsubConversation = liveSidecar.onConversationChange?.((next) => {
      const conv = extractConversationIdFromEvent(next);
      if (conv !== null) {
        syncHostConversationId({ pushed: conv, triggerPoll: true });
      }
    });

    const onHostMessage = (ev: MessageEvent) => {
      const ctx = extractHostContextFromMessage(ev?.data);
      if (!ctx) return;
      let shouldForcePoll = false;
      if (ctx.workspaceUris !== undefined) {
        const wsRes = applyWorkspaceUris(ctx.workspaceUris, { triggerPoll: false });
        if (wsRes.changed || ctx.workspaceUris.length > 0) shouldForcePoll = true;
      }
      if (ctx.conversationId !== undefined) {
        const convRes = syncHostConversationId({ pushed: ctx.conversationId, triggerPoll: false });
        if (convRes.changed || convRes.scopeChanged) shouldForcePoll = true;
      }
      if (shouldForcePoll) {
        void pollTick(true);
      }
    };
    window.addEventListener("message", onHostMessage);

    (async () => {
      const bootSidecar = getSidecar();
      syncHostConversationId({ triggerPoll: false });
      try {
        if (typeof bootSidecar.getConversationId === "function") {
          const convSnap = syncCtrl.beginConversationFetch({
            sidecar: bootSidecar,
            search: typeof window !== "undefined" ? window.location.search : "",
            hash: typeof window !== "undefined" ? window.location.hash : "",
          });
          const conv = await bootSidecar.getConversationId();
          if (typeof conv === "string" && conv.trim()) {
            syncHostConversationId({ pushed: conv.trim(), fetchSnapshot: convSnap, triggerPoll: false });
          }
        }
      } catch {
        // ignore
      }
      try {
        if (typeof bootSidecar.getWorkspaceUris === "function") {
          const wsSnap = syncCtrl.beginWorkspaceFetch();
          const uris = await bootSidecar.getWorkspaceUris();
          if (Array.isArray(uris)) {
            applyWorkspaceUris(uris, { fetchSnapshot: wsSnap, triggerPoll: false });
          }
        }
      } catch {
        // ignore
      }
      await loadCapabilities();
      prefetchConfigCaches();
      await pollTick(true);
    })();

    const onForeground = () => {
      if (document.hidden) return;
      syncHostConversationId({ triggerPoll: false });
      void pollTick(true);
    };
    const onLocationChange = () => {
      syncHostConversationId({ triggerPoll: true });
    };
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onForeground);
    window.addEventListener("pageshow", onForeground);
    window.addEventListener("popstate", onLocationChange);
    window.addEventListener("hashchange", onLocationChange);

    return () => {
      syncCtrl.dispose();
      unsubWorkspace?.();
      unsubConversation?.();
      window.removeEventListener("message", onHostMessage);
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onForeground);
      window.removeEventListener("pageshow", onForeground);
      window.removeEventListener("popstate", onLocationChange);
      window.removeEventListener("hashchange", onLocationChange);
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [syncCtrl, applyWorkspaceUris, syncHostConversationId, loadCapabilities, pollTick]);

  // Check upstream updates at launch and every 30 minutes while Orch Console is in the foreground
  useEffect(() => {
    void loadUpdateStatus({ fetchRemote: true, silent: true });

    const checkForegroundUpdate = () => {
      if (document.hidden || latestRef.current.hotUpdating) return;
      if (Date.now() - lastUpstreamCheckAtRef.current < UPSTREAM_UPDATE_CHECK_INTERVAL_MS) return;
      void loadUpdateStatus({ fetchRemote: true, silent: true });
    };

    const timer = window.setInterval(checkForegroundUpdate, 60_000);
    document.addEventListener("visibilitychange", checkForegroundUpdate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkForegroundUpdate);
    };
  }, [loadUpdateStatus]);

  // Auto-load detail when selection changes
  useEffect(() => {
    if (domain === "runs" && selectedRunId) {
      void refreshSelectedRunDetail().catch(err => setSyncError(err.message));
    }
  }, [domain, selectedRunId, conversationId, workspaceUris, refreshSelectedRunDetail]);

  useEffect(() => {
    if (domain === "codex" && selectedThreadId) {
      void refreshSelectedThreadDetail(selectedThreadId);
    }
  }, [domain, selectedThreadId, refreshSelectedThreadDetail]);

  // Actions
  const handleSelectRun = useCallback(
    (runId: string, review = false, sameRoundGroup = false) => {
      setSelectedParentReport(null);
      if (selectedRunId !== runId) setSelectedRunDetail(null);
      setSelectedRunId(runId);
      if (!sameRoundGroup) {
        setRunSubtab(review ? "findings" : null);
        setFindingFilter(review ? "unresolved" : "all");
        setEventFilter("all");
      }
      setDomain("runs");
      setExpandedDiffFile(null);
    },
    [selectedRunId],
  );

  const handleSelectParentReport = useCallback((report: ParentReportSelection) => {
    setSelectedParentReport(report);
    setSelectedRunId(null);
    setSelectedRunDetail(null);
    setRunSubtab(null);
    setDomain("runs");
    setExpandedDiffFile(null);
  }, []);

  const handleChangeRunFilter = useCallback(
    async (scope: RunScope, command: string) => {
      const prevScope = syncCtrl.runScope;
      const scopeChanged = scope !== prevScope;
      syncCtrl.setRunFilter(scope, command, { markUserSelected: true });
      latestRef.current.selectedParentReport = null;
      latestRef.current.selectedRunId = null;
      latestRef.current.selectedRunDetail = null;
      setRunScope(scope);
      setRunCommandFilter(command);
      setSelectedParentReport(null);
      setSelectedRunId(null);
      setSelectedRunDetail(null);
      setEventFilter("all");
      setRunSubtab(null);
      setFindingFilter("all");
      if (scopeChanged) setScopeRuns([]);

      const liveSidecar = getSidecar();
      const convSync = syncHostConversationId({ triggerPoll: false });
      let convDetected = convSync.changed;
      if (scope === "conversation" && !syncCtrl.conversationId && typeof liveSidecar.getConversationId === "function") {
        const convSnap = syncCtrl.beginConversationFetch({
          sidecar: liveSidecar,
          search: typeof window !== "undefined" ? window.location.search : "",
          hash: typeof window !== "undefined" ? window.location.hash : "",
        });
        try {
          const fetchedConv = await liveSidecar.getConversationId();
          if (typeof fetchedConv === "string" && fetchedConv.trim()) {
            const pushedRes = syncHostConversationId({
              pushed: fetchedConv.trim(),
              fetchSnapshot: convSnap,
              triggerPoll: false,
            });
            if (pushedRes.changed) convDetected = true;
          }
        } catch {
          // ignore
        }
      }
      if (syncCtrl.workspaceUris.length === 0 && typeof liveSidecar.getWorkspaceUris === "function") {
        const wsSnap = syncCtrl.beginWorkspaceFetch();
        try {
          const uris = await liveSidecar.getWorkspaceUris();
          if (Array.isArray(uris) && uris.length > 0) {
            applyWorkspaceUris(uris, { fetchSnapshot: wsSnap, triggerPoll: false });
          }
        } catch {
          // ignore
        }
      }

      // If another filter change happened while awaiting host getters, let the newer call win.
      if (syncCtrl.runCommandFilter !== command || (scopeChanged && syncCtrl.runScope !== scope)) {
        return;
      }

      try {
        await refreshRunsList(syncCtrl.runScope, command, undefined, { force: true });
        setSyncError("");
        if (convDetected) {
          void pollTickRef.current?.(true);
        }
      } catch (err) {
        setSyncError((err as Error).message);
      }
    },
    [syncCtrl, syncHostConversationId, applyWorkspaceUris, refreshRunsList],
  );

  const handleChangeRunArchiveFilter = useCallback(
    async (next: ArchiveFilter) => {
      syncCtrl.setRunArchiveFilter(next);
      latestRef.current.selectedParentReport = null;
      latestRef.current.selectedRunId = null;
      latestRef.current.selectedRunDetail = null;
      setRunArchiveFilter(next);
      setSelectedParentReport(null);
      setSelectedRunId(null);
      setSelectedRunDetail(null);
      try {
        await refreshRunsList(undefined, undefined, next, { force: true });
      } catch (err) {
        setSyncError((err as Error).message);
      }
    },
    [syncCtrl, refreshRunsList],
  );

  const handleChangeChatArchiveFilter = useCallback(
    async (next: ArchiveFilter) => {
      lastThreadsCursorRef.current = "";
      setChatArchiveFilter(next);
      setSelectedThreadId(null);
      setSelectedThreadDetail(null);
      try {
        const nextThreads = await refreshThreadsList({ overrideArchived: next });
        if (nextThreads[0]) {
          activateThread(nextThreads[0].threadId);
          await refreshSelectedThreadDetail(nextThreads[0].threadId);
        }
      } catch (err) {
        setSyncError((err as Error).message);
      }
    },
    [refreshThreadsList, activateThread, refreshSelectedThreadDetail],
  );

  const handleArchiveRun = useCallback(
    async (runId: string) => {
      try {
        await apiJson(`/api/runs/${encodeURIComponent(runId)}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived: true }),
        });
        if (latestRef.current.selectedRunId === runId && syncCtrl.runArchiveFilter === "active") {
          setSelectedRunId(null);
          setSelectedRunDetail(null);
        }
        toast.success(tr("runArchivedToast"));
        await pollTick(true);
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [syncCtrl, tr, pollTick],
  );

  const handleRestoreRun = useCallback(
    async (runId: string) => {
      try {
        await apiJson(`/api/runs/${encodeURIComponent(runId)}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived: false }),
        });
        if (latestRef.current.selectedRunId === runId && syncCtrl.runArchiveFilter === "archived") {
          setSelectedRunId(null);
          setSelectedRunDetail(null);
        }
        toast.success(tr("runUnarchivedToast"));
        await pollTick(true);
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [syncCtrl, tr, pollTick],
  );

  const handleArchiveThread = useCallback(
    async (threadId: string) => {
      try {
        await apiJson(`/api/codex/threads/${encodeURIComponent(threadId)}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived: true }),
        });
        if (latestRef.current.selectedThreadId === threadId && latestRef.current.chatArchiveFilter === "active") {
          setSelectedThreadId(null);
          setSelectedThreadDetail(null);
        }
        toast.success(tr("threadArchivedToast"));
        await pollTick(true);
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [tr, pollTick],
  );

  const handleRestoreThread = useCallback(
    async (threadId: string) => {
      try {
        await apiJson(`/api/codex/threads/${encodeURIComponent(threadId)}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived: false }),
        });
        if (latestRef.current.selectedThreadId === threadId && latestRef.current.chatArchiveFilter === "archived") {
          setSelectedThreadId(null);
          setSelectedThreadDetail(null);
        }
        toast.success(tr("threadUnarchivedToast"));
        await pollTick(true);
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [tr, pollTick],
  );

  const handleConfirmArchiveModal = useCallback(
    async (modal: ArchiveDialogState) => {
      if (modal.kind === "clean-stale") {
        const cur = latestRef.current;
        const out = await apiJson<{ cleanedCount?: number; cleanedRunIds?: string[] }>("/api/runs/clean-stale", {
          method: "POST",
          body: JSON.stringify({
            scope: syncCtrl.runScope,
            conversationId: syncCtrl.conversationId,
            workspaceUris: syncCtrl.workspaceUris.join(","),
          }),
        });
        const n = out.cleanedCount || 0;
        if (
          cur.selectedRunId &&
          syncCtrl.runArchiveFilter === "active" &&
          out.cleanedRunIds?.includes(cur.selectedRunId)
        ) {
          setSelectedRunId(null);
          setSelectedRunDetail(null);
        }
        toast.success(n > 0 ? tr("staleCleanedToast", { n }) : tr("noStaleToClean"));
        await pollTick(true);
        return;
      }

      if (modal.kind === "archive-run" && modal.targetId) {
        await apiJson(`/api/runs/${encodeURIComponent(modal.targetId)}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived: true }),
        });
        if (latestRef.current.selectedRunId === modal.targetId && syncCtrl.runArchiveFilter === "active") {
          setSelectedRunId(null);
          setSelectedRunDetail(null);
        }
        toast.success(tr("runArchivedToast"));
        await pollTick(true);
        return;
      }

      if (modal.kind === "archive-thread" && modal.targetId) {
        await apiJson(`/api/codex/threads/${encodeURIComponent(modal.targetId)}/archive`, {
          method: "POST",
          body: JSON.stringify({ archived: true }),
        });
        if (
          latestRef.current.selectedThreadId === modal.targetId &&
          latestRef.current.chatArchiveFilter === "active"
        ) {
          setSelectedThreadId(null);
          setSelectedThreadDetail(null);
        }
        toast.success(tr("threadArchivedToast"));
        await pollTick(true);
      }
    },
    [syncCtrl, tr, pollTick],
  );

  const applyRunActionDetail = useCallback((detail: RunDetail) => {
    if (latestRef.current.selectedRunId !== detail.runId) return;
    detailRequest.current = null;
    setSelectedRunDetail(detail);
  }, []);

  const handleCancelRun = useCallback(
    async (runId: string) => {
      if (!(await askStopRun())) return;
      try {
        const out = await apiJson<{ run: RunDetail }>(`/api/runs/${encodeURIComponent(runId)}/cancel?includeEvents=0`, {
          method: "POST",
          body: "{}",
        });
        applyRunActionDetail(out.run);
        toast.success(tr("runCancelled"));
        await pollTick(true);
      } catch (err) {
        toast.error(tr("cancelFailed", { msg: (err as Error).message }));
      }
    },
    [applyRunActionDetail, askStopRun, tr, pollTick],
  );

  const handleCheckFreshness = useCallback(
    async (runId: string) => {
      try {
        const out = await apiJson<{ run: RunDetail }>(
          `/api/runs/${encodeURIComponent(runId)}/check-freshness?includeEvents=0`,
          { method: "POST", body: "{}" },
        );
        applyRunActionDetail(out.run);
        toast.success(tr("freshnessUpdated", { status: out.run?.freshnessStatus }));
        await pollTick(true);
      } catch (err) {
        toast.error(tr("freshnessFailed", { msg: (err as Error).message }));
      }
    },
    [applyRunActionDetail, tr, pollTick],
  );

  const handleSaveDisposition = useCallback(
    async (runId: string, findingId: string) => {
      const key = JSON.stringify([runId, findingId]);
      const review = selectedRunDetail;
      const finding = review?.parsedOutput?.findings?.find((f) => f.id === findingId);
      const draft: DispositionDraft | undefined = disposeDrafts.get(key) || (finding
        ? {
            action: finding.disposition?.action || "",
            reason: finding.disposition?.reason || "",
            counterEvidence: finding.disposition?.counterEvidence || "",
          }
        : undefined);

      if (!draft?.action || !review || !finding) {
        toast.error(tr("chooseDispositionFirst"));
        return;
      }

      try {
        const payload = {
          mode: "update",
          decisions: [
            ...(finding.history
              ? []
              : (review.parsedOutput?.findings || [])
                  .filter((f) => f.id !== findingId && f.disposition)
                  .map((f) => ({
                    finding_id: f.id,
                    action: f.disposition!.action,
                    reason: f.disposition!.reason,
                    counter_evidence: f.disposition!.counterEvidence,
                  }))),
            {
              finding_id: findingId,
              action: draft.action,
              ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}),
              ...(draft.counterEvidence.trim() ? { counter_evidence: draft.counterEvidence.trim() } : {}),
            },
          ],
        };
        const out = await apiJson<{ run: RunDetail }>(`/api/runs/${encodeURIComponent(runId)}/dispose?includeEvents=0`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        applyRunActionDetail(out.run);
        setDisposeDrafts((prev) => {
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
        const saved = out.run?.parsedOutput?.findings?.find((f) => f.id === findingId);
        const rejected = saved?.disposition?.accepted === false;
        const msg = rejected
          ? tr("notAccepted")
          : saved?.unresolvedBlocking
            ? tr("decisionPending")
            : tr("dispositionSaved", { id: findingId, action: draft.action });
        if (rejected || saved?.unresolvedBlocking) toast.info(msg);
        else toast.success(msg);
        await pollTick(true);
      } catch (err) {
        toast.error(tr("dispositionSaveFailed", { msg: (err as Error).message }));
      }
    },
    [applyRunActionDetail, selectedRunDetail, disposeDrafts, tr, pollTick],
  );

  const handleToggleDiff = useCallback(
    async (runId: string, file: string) => {
      const key = `${runId}:${file}`;
      if (expandedDiffFile === file) {
        setExpandedDiffFile(null);
        return;
      }
      setExpandedDiffFile(file);
      if (!diffCache.has(key)) {
        setDiffCache((prev) => new Map(prev).set(key, { loading: true, unifiedDiff: "" }));
        try {
          const data = await apiJson<{ unifiedDiff?: string }>(
            `/api/runs/${encodeURIComponent(runId)}/diff?file=${encodeURIComponent(file)}`,
          );
          setDiffCache((prev) => new Map(prev).set(key, { loading: false, unifiedDiff: data.unifiedDiff }));
        } catch (err) {
          setDiffCache((prev) => new Map(prev).set(key, { loading: false, error: (err as Error).message }));
        }
      }
    },
    [expandedDiffFile, diffCache],
  );

  const handleTakeoverRun = useCallback(
    async (runId: string) => {
      try {
        toast.info(tr("takingOver"));
        const out = await apiJson<{ thread: CodexThreadDetail }>("/api/codex/threads/resume-from-run", {
          method: "POST",
          body: JSON.stringify({ runId }),
        });
        activateThread(out.thread.threadId, out.thread);
        setDomain("codex");
        toast.success(tr("takeoverSuccess"));
        await pollTick(true);
      } catch (err) {
        toast.error(tr("takeoverFailed", { msg: (err as Error).message }));
      }
    },
    [activateThread, tr, pollTick],
  );

  const handleShowThread = useCallback(
    async (threadId: string, scrollToApproval = false) => {
      activateThread(threadId);
      setDomain("codex");
      try {
        await refreshSelectedThreadDetail(threadId);
        if (scrollToApproval) {
          requestAnimationFrame(() => {
            document.querySelector(".approval-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
          });
        }
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [activateThread, refreshSelectedThreadDetail],
  );

  const handleOpenNewThread = useCallback(() => {
    setDraftConfig((prev) =>
      prev.cwd || !workspaceUris[0] ? prev : { ...prev, cwd: uriToFsPath(workspaceUris[0]) },
    );
    setNewThreadModalOpen(true);
    void loadCapabilities();
  }, [workspaceUris, loadCapabilities]);

  const handleOpenNewTask = useCallback(() => {
    setNewTaskModalOpen(true);
    void loadCapabilities();
  }, [loadCapabilities]);

  const handleCreateThread = useCallback(async () => {
    const cwd = draftConfig.cwd.trim() || uriToFsPath(workspaceUris[0]) || "";
    if (!cwd) {
      toast.error(tr("cwdRequired"));
      throw new Error(tr("cwdRequired"));
    }
    const targetBackend = draftConfig.backend || "codex";
    try {
      const out = await apiJson<{ thread: CodexThreadDetail }>("/api/codex/threads", {
        method: "POST",
        body: JSON.stringify({
          backend: targetBackend,
          protocol: draftConfig.protocol === "acp" ? "acp" : undefined,
          cwd,
          useWorktree: Boolean(draftConfig.useWorktree),
          computerUse: Boolean(targetBackend === "codex" && draftConfig.computerUse),
          model: draftConfig.model,
          effort: draftConfig.effort,
          sandbox: targetBackend === "dsh" ? undefined : draftConfig.sandbox,
          approvalPolicy: draftConfig.approvalPolicy,
          serviceTier: draftConfig.serviceTier || "default",
        }),
      });
      setThreadOverrides((prev) => {
        if (!prev.has(out.thread.threadId)) return prev;
        const next = new Map(prev);
        next.delete(out.thread.threadId);
        return next;
      });
      setNewThreadModalOpen(false);
      activateThread(out.thread.threadId, out.thread);
      setDomain("codex");
      toast.success(tr("threadCreated"));
      await pollTick(true);
    } catch (err) {
      toast.error(tr("threadCreateFailed", { msg: (err as Error).message }));
      throw err;
    }
  }, [draftConfig, workspaceUris, activateThread, tr, pollTick]);

  const handleSendOrSteer = useCallback(async () => {
    const text = composerText.trim();
    if ((!text && composerAttachments.length === 0) || submittingTurn) return;
    const th = selectedThreadDetail;
    if (!th) {
      toast.error(tr("selectThreadFirst"));
      return;
    }
    const overrides = threadOverrides.get(th.threadId) || {};
    setSubmittingTurn(true);
    try {
      if (th.status === "running" || th.status === "waiting_approval") {
        await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/steer`, {
          method: "POST",
          body: JSON.stringify({ text, attachments: composerAttachments }),
        });
        toast.success(tr("steerSent"));
      } else {
        const out = await apiJson<{ thread: CodexThreadDetail }>(
          `/api/codex/threads/${encodeURIComponent(th.threadId)}/turns`,
          {
            method: "POST",
            body: JSON.stringify({
              text,
              attachments: composerAttachments,
              model: overrides.model || th.model,
              effort: overrides.effort !== undefined ? overrides.effort : th.effort,
              sandbox: th.backend === "dsh" ? undefined : overrides.sandbox || th.sandbox,
              approvalPolicy: overrides.approvalPolicy || th.approvalPolicy,
              serviceTier: overrides.serviceTier || th.serviceTier || "default",
              computerUse: overrides.computerUse !== undefined ? overrides.computerUse : th.computerUse,
            }),
          },
        );
        if (latestRef.current.selectedThreadId === th.threadId) setSelectedThreadDetail(out.thread);
      }
      setComposerText("");
      setComposerAttachments([]);
      threadDraftsRef.current.delete(th.threadId);
      threadAttachmentsRef.current.delete(th.threadId);
      await pollTick(true);
      requestAnimationFrame(() => {
        const sc = document.getElementById("chat-scroll");
        if (sc) sc.scrollTop = sc.scrollHeight;
      });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmittingTurn(false);
    }
  }, [composerText, composerAttachments, submittingTurn, selectedThreadDetail, threadOverrides, tr, pollTick]);

  const handleInterrupt = useCallback(async () => {
    const th = selectedThreadDetail;
    if (!th) return;
    try {
      await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/interrupt`, {
        method: "POST",
        body: "{}",
      });
      toast.success(tr("interruptSent"));
      await pollTick(true);
    } catch (err) {
      toast.error(tr("interruptFailed", { msg: (err as Error).message }));
    }
  }, [selectedThreadDetail, tr, pollTick]);

  const handleApprovalDecision = useCallback(
    async (threadId: string, approvalId: string, decision: string, extra: Record<string, unknown> = {}) => {
      try {
        await apiJson(
          `/api/codex/threads/${encodeURIComponent(threadId)}/approvals/${encodeURIComponent(approvalId)}`,
          {
            method: "POST",
            body: JSON.stringify({ decision, ...extra }),
          },
        );
        toast.success(decision === "deny" ? tr("approvalDeniedToast") : tr("approvalSubmittedToast"));
        await pollTick(true);
      } catch (err) {
        toast.error(tr("approvalFailedToast", { msg: (err as Error).message }));
        await pollTick(true);
      }
    },
    [tr, pollTick],
  );

  const openShareModalForRun = useCallback(
    async (runId: string) => {
      try {
        const out = await apiJson<{ markdown: string; sections?: Array<{ key: string; markdown: string }> }>(
          `/api/runs/${encodeURIComponent(runId)}/share-preview`,
        );
        const sections = out.sections || [{ key: "shareIntro", markdown: out.markdown }];
        setShareModal({
          title: tr("shareRunTitle"),
          sections: sections.map((s) => ({ ...s, enabled: true })),
          sending: false,
        });
      } catch (err) {
        toast.error(tr("sharePreviewFailed", { msg: (err as Error).message }));
      }
    },
    [tr],
  );

  const openShareModalForThread = useCallback(
    async (threadId: string, turnId: string) => {
      try {
        const out = await apiJson<{ markdown: string; sections?: Array<{ key: string; markdown: string }> }>(
          `/api/codex/threads/${encodeURIComponent(threadId)}/export-summary`,
          {
            method: "POST",
            body: JSON.stringify({ turnId, includeDiffStats: true }),
          },
        );
        const sections = out.sections || [{ key: "shareIntro", markdown: out.markdown }];
        setShareModal({
          title: tr("shareThreadTitle"),
          sections: sections.map((s) => ({ ...s, enabled: true })),
          sending: false,
        });
      } catch (err) {
        toast.error(tr("exportSummaryFailed", { msg: (err as Error).message }));
      }
    },
    [tr],
  );

  const handleConfirmShare = useCallback(async () => {
    if (!shareModal) return;
    const message = shareModal.sections
      .filter((s) => s.enabled && s.markdown.trim())
      .map((s) => s.markdown)
      .join("\n\n");
    if (!message || shareModal.sending) return;
    setShareModal((prev) => (prev ? { ...prev, sending: true } : null));
    try {
      const targetConv = syncCtrl.conversationId || conversationId || undefined;
      const res = await getSidecar().agent?.sendMessage(message, targetConv);
      setShareModal(null);
      toast.success(res?.copied ? tr("shareCopiedStandalone") : tr("shareSentMain"));
    } catch (err) {
      setShareModal((prev) => (prev ? { ...prev, sending: false } : null));
      toast.error(tr("shareFailed", { msg: (err as Error).message }));
      throw err;
    }
  }, [shareModal, syncCtrl, conversationId, tr]);

  const handleRetryCodex = useCallback(async () => {
    try {
      toast.info(tr("connectingCodex"));
      await apiJson("/api/codex/retry", { method: "POST", body: "{}" });
      await loadCapabilities();
      prefetchConfigCaches();
      await pollTick(true);
      toast.success(tr("codexReady"));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [tr, loadCapabilities, pollTick]);

  const waitForRespawn = useCallback(
    async (previousBootId: string) => {
      setHotUpdateMsg(tr("msgWaitingRespawn"));
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 350));
        try {
          const health = await fetch(`/api/health?_t=${Date.now()}`, { cache: "no-store" }).then((r) => r.json());
          const bootChanged = !previousBootId || (health?.bootId && health.bootId !== previousBootId);
          if (health?.ok && bootChanged) {
            setHotUpdateMsg(tr("msgReloadReady"));
            const bust = String(health.bootId || health.assetVersion || Date.now());
            setTimeout(() => hardReloadPanel(bust, syncCtrl.conversationId), 180);
            return;
          }
        } catch {
          // expected while sidecar worker swaps
        }
      }
      setHotUpdating(false);
      setHotUpdateMsg("");
      toast.error(tr("msgReloadTimeout"));
    },
    [syncCtrl, tr],
  );

  const handleHotReload = useCallback(async () => {
    if (hotUpdating) return;
    setHotUpdating(true);
    setHotUpdateMsg(tr("msgReloading"));
    try {
      const out = await apiJson<{ restarting?: boolean; previousBootId?: string }>("/api/system/hot-reload", {
        method: "POST",
        body: JSON.stringify({ force: false }),
      });
      if (out.restarting) {
        await waitForRespawn(out.previousBootId || initialBootIdRef.current);
      } else {
        hardReloadPanel(undefined, syncCtrl.conversationId);
      }
    } catch (err) {
      setHotUpdating(false);
      setHotUpdateMsg("");
      toast.error((err as Error).message);
    }
  }, [hotUpdating, syncCtrl, tr, waitForRespawn]);

  const handleHotUpdate = useCallback(async () => {
    if (hotUpdating) return;
    if (updateStatus?.release && updateStatus.release.compatible === false) {
      setSettingsTab("system");
      setSettingsOpen(true);
      toast.error(updateStatus.release.incompatReason || tr("statusIncompatible"));
      return;
    }
    setHotUpdating(true);
    setHotUpdateMsg(tr("msgPullingUpdate"));
    try {
      const out = await apiJson<{
        updated?: boolean;
        pulled?: boolean;
        previousVersion?: string;
        newVersion?: string;
        restarting?: boolean;
        reloadDeferred?: boolean;
        previousBootId?: string;
      }>("/api/system/hot-update", {
        method: "POST",
        body: JSON.stringify({ force: false }),
      });
      if (out.newVersion && out.previousVersion && out.newVersion !== out.previousVersion) {
        toast.success(tr("msgReleaseUpdated", { from: out.previousVersion, to: out.newVersion }));
      } else {
        toast.success(out.updated || out.pulled ? tr("msgPulled") : tr("msgSynced"));
      }
      if (out.restarting) {
        await waitForRespawn(out.previousBootId || initialBootIdRef.current);
      } else if (out.reloadDeferred) {
        setHotUpdating(false);
        setHotUpdateMsg("");
        toast.info(tr("msgReloadDeferred"));
        await loadUpdateStatus({ fetchRemote: true, silent: true });
      } else {
        hardReloadPanel(undefined, syncCtrl.conversationId);
      }
    } catch (err) {
      setHotUpdating(false);
      setHotUpdateMsg("");
      toast.error((err as Error).message);
    }
  }, [hotUpdating, syncCtrl, updateStatus, tr, waitForRespawn, loadUpdateStatus]);

  const openSettings = useCallback(
    (tab?: SettingsTab) => {
      if (tab) setSettingsTab(tab);
      setSettingsOpen(true);
      if ((tab || settingsTab) === "system" || !updateStatus) {
        void loadUpdateStatus({ fetchRemote: false });
      }
    },
    [settingsTab, updateStatus, loadUpdateStatus],
  );

  const openAgentSettings = useCallback(() => {
    openSettings("agents");
  }, [openSettings]);

  // Derived badge counters for TopBar
  const unresolvedBlockingTotal = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of [...scopeRuns, ...runs]) {
      map.set(r.runId, r.findingCounts?.unresolvedBlocking || 0);
    }
    let total = 0;
    for (const n of map.values()) total += n;
    return total;
  }, [scopeRuns, runs]);

  const pendingApprovalsTotal = useMemo(
    () => threads.reduce((sum, t) => sum + (t.pendingApprovalsCount || 0), 0),
    [threads],
  );

  const discoveredBackends = useMemo(() => capabilities?.backends || [], [capabilities?.backends]);

  // Chat & Task multi-Agent ACP catalogs
  const chatCatalogs: BackendCatalog[] = useMemo(() => {
    const rawCats = capabilities?.catalogs || {};
    const codexCat = rawCats.codex;
    const codexBackend = discoveredBackends.find((b) => b.name === "codex");
    const list: BackendCatalog[] = [
      {
        name: "codex",
        label: codexBackend?.display_name || codexBackend?.displayName || "Codex",
        available: codexCat?.available ?? capabilities?.codexAppServer?.available ?? true,
        protocol: codexCat?.protocol || "app-server",
        acpAvailable: Boolean(codexCat?.acpAvailable || codexBackend?.acpAvailable || codexBackend?.acp_available),
        models: codexCat?.models?.length ? codexCat.models : capabilities?.models || [],
        efforts: codexCat?.efforts,
        defaults: { ...capabilities?.defaults, ...codexCat?.defaults },
      },
    ];
    const seen = new Set<string>(["codex"]);
    for (const b of discoveredBackends) {
      if (!b.name || seen.has(b.name)) continue;
      seen.add(b.name);
      const cat = rawCats[b.name];
      list.push({
        name: b.name,
        label: b.display_name || b.displayName || b.name,
        available: cat?.available ?? b.available,
        protocol: cat?.protocol || (b.acpAvailable || b.acp_available ? "acp" : "cli"),
        acpAvailable: Boolean(cat?.acpAvailable || b.acpAvailable || b.acp_available),
        models: cat?.models || [],
        efforts: cat?.efforts || [],
        defaults: { ...b.defaults, ...cat?.defaults },
      });
    }
    for (const [name, cat] of Object.entries(rawCats)) {
      if (seen.has(name)) continue;
      seen.add(name);
      list.push({
        name,
        label: name,
        available: cat.available,
        protocol: cat.protocol,
        acpAvailable: cat.acpAvailable,
        models: cat.models || [],
        efforts: cat.efforts || [],
        defaults: cat.defaults,
      });
    }
    return list;
  }, [capabilities?.models, capabilities?.catalogs, capabilities?.defaults, capabilities?.codexAppServer?.available, discoveredBackends]);

  const chatPickerValue: ModelPickerValue = useMemo(() => {
    const overrides = selectedThreadId ? threadOverrides.get(selectedThreadId) : undefined;
    const th = selectedThreadDetail;
    const activeBackend = th?.backend || draftConfig.backend || "codex";
    const activeCat = chatCatalogs.find((c) => c.name === activeBackend);
    const model = overrides?.model || th?.model || draftConfig.model || "";
    const choice = activeCat?.models?.find((m) => m.id === model);
    return {
      backend: activeBackend,
      model,
      effort:
        overrides?.effort !== undefined
          ? overrides.effort
          : th?.effort !== undefined
            ? th.effort
            : draftConfig.effort || choice?.defaultEffort || "",
      serviceTier: overrides?.serviceTier || th?.serviceTier || draftConfig.serviceTier || "default",
      sandbox: overrides?.sandbox || th?.sandbox || draftConfig.sandbox || "read-only",
      approvalPolicy: overrides?.approvalPolicy || th?.approvalPolicy || draftConfig.approvalPolicy || "on-request",
    };
  }, [selectedThreadId, threadOverrides, selectedThreadDetail, draftConfig, chatCatalogs]);

  const sandboxes = capabilities?.options?.sandboxes || DEFAULT_SANDBOXES;
  const policies = capabilities?.options?.approvalPolicies || DEFAULT_POLICIES;

  const runsHasInspector =
    isWide &&
    showInspector &&
    !selectedParentReport &&
    selectedRunDetail?.parsedOutput?.kind === "review";
  const chatHasInspector = isWide && showInspector && Boolean(selectedThreadDetail);

  const runsGridCols = isWide
    ? runsHasInspector
      ? "grid-cols-[clamp(280px,24vw,336px)_minmax(0,1fr)_clamp(320px,27vw,396px)] gap-3 p-3"
      : "grid-cols-[clamp(280px,27vw,340px)_minmax(0,1fr)] gap-3 p-3"
    : "grid-cols-1 gap-0 p-0";

  const chatGridCols = isWide
    ? chatHasInspector
      ? "grid-cols-[clamp(280px,24vw,336px)_minmax(0,1fr)_clamp(320px,27vw,396px)] gap-3 p-3"
      : "grid-cols-[clamp(280px,27vw,340px)_minmax(0,1fr)] gap-3 p-3"
    : "grid-cols-1 gap-0 p-0";

  return (
    <div className="lg-optical-canvas relative isolate grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden text-[var(--lg-fg)]">
      {/* Subtle architectural grid painted in plain DOM/CSS for authentic WebGL2 refraction */}
      <div aria-hidden="true" className="lg-grid-overlay pointer-events-none absolute inset-0 -z-10 opacity-85" />

      {/* Top region: asset update banner + TopBar */}
      <div className="flex shrink-0 flex-col">
        {assetChanged && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/12 px-4 py-1.5 text-[12px]">
            <span>{tr("assetUpdatedBanner")}</span>
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              onClick={() => hardReloadPanel(undefined, syncCtrl.conversationId)}
            >
              {tr("clickHotRefresh")}
            </GlassButton>
          </div>
        )}

        <TopBar
          lang={lang}
          onLangChange={handleLangChange}
          theme={theme}
          onToggleTheme={toggleTheme}
          domain={domain}
          settingsOpen={settingsOpen}
          onDomainChange={(next) => {
            latestRef.current.domain = next;
            setDomain(next);
            if (next === "runs") {
              syncHostConversationId({ triggerPoll: false });
              if (!isWide) {
                latestRef.current.selectedParentReport = null;
                latestRef.current.selectedRunId = null;
                latestRef.current.selectedRunDetail = null;
                setSelectedParentReport(null);
                setSelectedRunId(null);
                setSelectedRunDetail(null);
              }
            }
            if (next === "codex") {
              if (!capabilities?.modelsLoaded) void refreshCodexModels({ forceRefresh: false });
              void refreshThreadsList({ syncServer: true });
            }
            void pollTick(true);
          }}
          onToggleSettings={() => {
            if (settingsOpen) {
              setSettingsOpen(false);
            } else {
              openSettings();
            }
          }}
          onRefresh={() => void pollTick(true)}
          unresolvedBlocking={unresolvedBlockingTotal}
          pendingApprovals={pendingApprovalsTotal}
          syncError={syncError}
          lastSync={lastSync}
          isWideHeader={isWideHeader}
          hasRemoteUpdate={Boolean(
            updateStatus?.hasRemoteUpdate ?? updateStatus?.release?.hasRemoteUpdate ?? updateStatus?.git?.hasRemoteUpdate,
          )}
          latestVersionLabel={
            updateStatus?.release?.hasRemoteUpdate
              ? updateStatus.release.tag ||
                (updateStatus.release.latestVersion ? `v${updateStatus.release.latestVersion}` : "")
              : ""
          }
          updateCompatible={updateStatus?.release?.compatible !== false}
          remoteCommitShort={updateStatus?.git?.remoteHead?.slice(0, 8) || ""}
          hotUpdating={hotUpdating}
          onHotUpdate={handleHotUpdate}
          tr={tr}
        />
      </div>

      {/* Horizontal Sliding Dual-Domain Workspace: Tasks (0%) ↔ Chat (-50%) */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={slideTrackRef}
          data-domain={domain}
          className="flex h-full w-[200%] transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none"
          style={{
            transform: domain === "codex" ? "translate3d(-50%, 0, 0)" : "translate3d(0%, 0, 0)",
          }}
        >
          {/* Slide 1: Tasks (Runs) */}
          <section
            aria-label={tr("tasksShort")}
            aria-hidden={domain !== "runs"}
            inert={domain !== "runs"}
            className={`relative grid h-full w-1/2 shrink-0 min-h-0 overflow-hidden ${runsGridCols}`}
          >
            {isWide && (
              <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-translucent)] shadow-xs">
                <RunsSidebar
                  lang={lang}
                  runs={runs}
                  scopeRuns={scopeRuns}
                  threads={threads}
                  backends={discoveredBackends}
                  selectedRunId={selectedRunId}
                  selectedReport={selectedParentReport}
                  runScope={runScope}
                  runCommandFilter={runCommandFilter}
                  runAgentFilter={runAgentFilter}
                  archiveFilter={runArchiveFilter}
                  archivedCount={archivedRunsCount}
                  staleCount={staleRunsCount}
                  runQuery={runQuery}
                  syncError={syncError}
                  onRunQueryChange={setRunQuery}
                  onChangeFilter={(sc, cmd) => void handleChangeRunFilter(sc, cmd)}
                  onAgentFilterChange={setRunAgentFilter}
                  onArchiveFilterChange={(next) => void handleChangeRunArchiveFilter(next)}
                  onRequestCleanStale={() =>
                    setArchiveModal({ kind: "clean-stale", count: staleRunsCount })
                  }
                  onRequestArchiveRun={(r) => void handleArchiveRun(r.runId)}
                  onRestoreRun={(id) => void handleRestoreRun(id)}
                  onSelectRun={(id, review) => void handleSelectRun(id, review)}
                  onSelectParentReport={handleSelectParentReport}
                  onReviewThread={(tid) => void handleShowThread(tid, true)}
                  tr={tr}
                />
              </aside>
            )}

            <main
              className={`flex min-h-0 min-w-0 flex-col overflow-hidden ${
                isWide
                  ? "rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-translucent)] shadow-xs"
                  : "bg-[var(--lg-bg)]/92"
              }`}
            >
              {!isWide && !selectedRunId && !selectedParentReport ? (
                <RunsSidebar
                  lang={lang}
                  runs={runs}
                  scopeRuns={scopeRuns}
                  threads={threads}
                  backends={discoveredBackends}
                  selectedRunId={selectedRunId}
                  selectedReport={selectedParentReport}
                  runScope={runScope}
                  runCommandFilter={runCommandFilter}
                  runAgentFilter={runAgentFilter}
                  archiveFilter={runArchiveFilter}
                  archivedCount={archivedRunsCount}
                  staleCount={staleRunsCount}
                  runQuery={runQuery}
                  syncError={syncError}
                  onRunQueryChange={setRunQuery}
                  onChangeFilter={(sc, cmd) => void handleChangeRunFilter(sc, cmd)}
                  onAgentFilterChange={setRunAgentFilter}
                  onArchiveFilterChange={(next) => void handleChangeRunArchiveFilter(next)}
                  onRequestCleanStale={() =>
                    setArchiveModal({ kind: "clean-stale", count: staleRunsCount })
                  }
                  onRequestArchiveRun={(r) => void handleArchiveRun(r.runId)}
                  onRestoreRun={(id) => void handleRestoreRun(id)}
                  onSelectRun={(id, review) => void handleSelectRun(id, review)}
                  onSelectParentReport={handleSelectParentReport}
                  onReviewThread={(tid) => void handleShowThread(tid, true)}
                  tr={tr}
                />
              ) : selectedParentReport ? (
                <ParentReportPane
                  selection={selectedParentReport}
                  isNarrow={!isWide}
                  onBackToList={() => setSelectedParentReport(null)}
                  tr={tr}
                />
              ) : (
                <RunDetailPane
                  run={selectedRunDetail}
                  selectedRunId={selectedRunId}
                  scopeRuns={scopeRuns}
                  lang={lang}
                  isNarrow={!isWide}
                  showInspector={showInspector && isWide}
                  key={selectedRunId}
                  subtab={runSubtab ?? defaultRunTab(selectedRunDetail?.executionStatus ?? "")}
                  findingFilter={findingFilter}
                  eventFilter={eventFilter}
                  expandedDiffFile={expandedDiffFile}
                  diffCache={diffCache}
                  disposeDrafts={disposeDrafts}
                  syncError={syncError}
                  onBackToList={() => {
                    setSelectedRunId(null);
                    setSelectedRunDetail(null);
                  }}
                  onSubtabChange={setRunSubtab}
                  onFindingFilterChange={setFindingFilter}
                  onEventFilterChange={setEventFilter}
                  onSelectRound={(rid) => void handleSelectRun(rid, false, true)}
                  onCancelRun={(rid) => void handleCancelRun(rid)}
                  onCheckFreshness={(rid) => void handleCheckFreshness(rid)}
                  onTakeoverRun={(rid) => void handleTakeoverRun(rid)}
                  onOpenLinkedThread={(tid) => void handleShowThread(tid, false)}
                  onShareRun={(rid) => void openShareModalForRun(rid)}
                  onToggleDiff={(rid, file) => void handleToggleDiff(rid, file)}
                  onDraftChange={(rid, fid, draft) =>
                    setDisposeDrafts((prev) => new Map(prev).set(JSON.stringify([rid, fid]), draft))
                  }
                  onSaveDisposition={handleSaveDisposition}
                  onRequestArchiveRun={(r) => void handleArchiveRun(r.runId)}
                  onRestoreRun={(id) => void handleRestoreRun(id)}
                  onRequestCleanStale={() =>
                    setArchiveModal({ kind: "clean-stale", count: staleRunsCount })
                  }
                  staleCount={staleRunsCount}
                  onSwitchToCodex={() => {
                    setDomain("codex");
                    if (!capabilities?.modelsLoaded) void refreshCodexModels({ forceRefresh: false });
                    void refreshThreadsList({ syncServer: true });
                  }}
                  tr={tr}
                />
              )}
            </main>

            {runsHasInspector && selectedRunDetail && (
              <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-translucent)] shadow-xs">
                <aside className="inspector-pane flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
                  <h3 className="m-0 flex items-center gap-1.5 px-0.5 text-[12.5px] font-semibold text-[var(--lg-fg)]">
                    <HugeiconsIcon icon={FileSearchIcon} className="size-4 text-[var(--lg-primary)]" />
                    <span>{tr("subtabFindings")}</span>
                  </h3>
                  <FindingsPanel
                    run={selectedRunDetail}
                    lang={lang}
                    filter={findingFilter}
                    onFilterChange={setFindingFilter}
                    drafts={disposeDrafts}
                    onDraftChange={(rid, fid, draft) =>
                      setDisposeDrafts((prev) => new Map(prev).set(JSON.stringify([rid, fid]), draft))
                    }
                    onSaveDisposition={handleSaveDisposition}
                    tr={tr}
                  />
                </aside>
              </div>
            )}

            {/* Floating Bottom-Right Liquid Glass `+` Button to Create a Task with Attachments & Codex Computer Use */}
            <div className="pointer-events-none absolute right-5 bottom-5 z-30">
              <div className="pointer-events-auto">
                <GlassButton
                  size="md"
                  material="tinted"
                  data-testid="tasks-fab-plus"
                  aria-label={tr("newTaskBtn")}
                  title={tr("newTaskBtn")}
                  className="size-10 !px-0 bg-[#007AFF] text-white shadow-lg dark:bg-[#0A84FF]"
                  onClick={handleOpenNewTask}
                >
                  <HugeiconsIcon icon={Add01Icon} />
                </GlassButton>
              </div>
            </div>
          </section>

          {/* Slide 2: Chat (Conversations) */}
          <section
            aria-label={tr("domainCodex")}
            aria-hidden={domain !== "codex"}
            inert={domain !== "codex"}
            className={`grid h-full w-1/2 shrink-0 min-h-0 overflow-hidden ${chatGridCols}`}
          >
            {isWide && (
              <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-translucent)] shadow-xs">
                <CodexSidebar
                  threads={threads}
                  backends={discoveredBackends}
                  agentFilter={chatAgentFilter}
                  archiveFilter={chatArchiveFilter}
                  archivedCount={archivedThreadsCount}
                  selectedThreadId={selectedThreadId}
                  lang={lang}
                  onAgentFilterChange={setChatAgentFilter}
                  onArchiveFilterChange={(next) => void handleChangeChatArchiveFilter(next)}
                  onSelectThread={(tid) => void handleShowThread(tid, false)}
                  onRequestArchiveThread={(t) => void handleArchiveThread(t.threadId)}
                  onRestoreThread={(tid) => void handleRestoreThread(tid)}
                  onOpenNewThread={handleOpenNewThread}
                  onOpenAgentSettings={openAgentSettings}
                  tr={tr}
                />
              </aside>
            )}

            <main
              className={`flex min-h-0 min-w-0 flex-col overflow-hidden ${
                isWide
                  ? "rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-translucent)] shadow-xs"
                  : "bg-[var(--lg-bg)]/92"
              }`}
            >
              <CodexPane
                capabilities={capabilities}
                catalogs={chatCatalogs}
                threads={threads}
                backends={discoveredBackends}
                agentFilter={chatAgentFilter}
                archiveFilter={chatArchiveFilter}
                archivedCount={archivedThreadsCount}
                selectedThreadId={selectedThreadId}
                selectedThreadDetail={selectedThreadDetail}
                threadOverride={selectedThreadId ? threadOverrides.get(selectedThreadId) : undefined}
                draftConfig={draftConfig}
                composerText={composerText}
                composerAttachments={composerAttachments}
                submittingTurn={submittingTurn}
                syncError={syncError}
                isNarrow={!isWide}
                onAgentFilterChange={setChatAgentFilter}
                onArchiveFilterChange={(next) => void handleChangeChatArchiveFilter(next)}
                onSelectThread={(tid) => void handleShowThread(tid, false)}
                onRequestArchiveThread={(t) => void handleArchiveThread(t.threadId)}
                onRestoreThread={(tid) => void handleRestoreThread(tid)}
                onOpenNewThread={handleOpenNewThread}
                onOpenModelPicker={() => setChatModelPickerOpen(true)}
                onOpenAgentSettings={openAgentSettings}
                onComposerChange={setComposerText}
                onAddAttachments={(items) => setComposerAttachments((prev) => [...prev, ...items])}
                onRemoveAttachment={(idx) =>
                  setComposerAttachments((prev) => prev.filter((_, i) => i !== idx))
                }
                onToggleComputerUse={(enabled) => {
                  if (selectedThreadId) {
                    setThreadOverrides((prev) => {
                      const next = new Map(prev);
                      next.set(selectedThreadId, { ...(next.get(selectedThreadId) || {}), computerUse: enabled });
                      return next;
                    });
                  } else {
                    setDraftConfig((prev) => ({ ...prev, computerUse: enabled }));
                  }
                }}
                onSendOrSteer={() => void handleSendOrSteer()}
                onInterrupt={() => void handleInterrupt()}
                onApprovalDecision={handleApprovalDecision}
                onViewOriginRun={(rid) => void handleSelectRun(rid)}
                onShareThread={(tid, turnId) => void openShareModalForThread(tid, turnId)}
                onRetryCodex={() => void handleRetryCodex()}
                tr={tr}
              />
            </main>

            {chatHasInspector && selectedThreadDetail && (
              <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-translucent)] shadow-xs">
                <CodexInspector thread={selectedThreadDetail} tr={tr} />
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Settings Modal Dialog (Roles / Agents / Updates & Runtime) */}
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        lang={lang}
        settingsTab={settingsTab}
        capabilities={capabilities}
        updateStatus={updateStatus}
        checkingUpdate={checkingUpdate}
        hotUpdating={hotUpdating}
        hotUpdateMsg={hotUpdateMsg}
        onSettingsTabChange={(tab) => {
          setSettingsTab(tab);
          if (tab === "system" && !updateStatus) void loadUpdateStatus({ fetchRemote: false });
        }}
        onCheckUpdate={() => void loadUpdateStatus({ fetchRemote: true })}
        onHotUpdate={handleHotUpdate}
        onHotReload={handleHotReload}
        onRetryCodex={() => void handleRetryCodex()}
        onAgentsChanged={() => {
          invalidateRolesCache();
          void loadCapabilities();
        }}
        tr={tr}
      />

      {/* Liquid Glass Dialogs */}
      <ModalsSection
        newThreadModalOpen={newThreadModalOpen}
        onNewThreadOpenChange={setNewThreadModalOpen}
        draftConfig={draftConfig}
        workspacePaths={workspaceUris.map(uriToFsPath).filter(Boolean)}
        capabilities={capabilities}
        catalogs={chatCatalogs}
        sandboxes={sandboxes}
        policies={policies}
        loadingModels={loadingModels}
        onUpdateDraft={(patch) => setDraftConfig((prev) => ({ ...prev, ...patch }))}
        onRefreshModels={() => refreshCodexModels({ forceRefresh: true })}
        onOpenAgentSettings={openAgentSettings}
        onCreateThread={handleCreateThread}
        shareModal={shareModal}
        isStandalone={Boolean(getSidecar().isStandalone)}
        conversationId={conversationId}
        onCloseShare={() => setShareModal(null)}
        onToggleShareSection={(idx, enabled) =>
          setShareModal((prev) =>
            prev
              ? {
                  ...prev,
                  sections: prev.sections.map((s, i) => (i === idx ? { ...s, enabled } : s)),
                }
              : null,
          )
        }
        onEditShareSection={(idx, markdown) =>
          setShareModal((prev) =>
            prev
              ? {
                  ...prev,
                  sections: prev.sections.map((s, i) => (i === idx ? { ...s, markdown } : s)),
                }
              : null,
          )
        }
        onConfirmShare={handleConfirmShare}
        tr={tr}
      />

      {/* New Task Dialog (with Drag-and-Drop, Bottom-Right `+` Attachments & Codex Computer Use) */}
      <NewTaskDialog
        open={newTaskModalOpen}
        onOpenChange={setNewTaskModalOpen}
        defaultCwd={draftConfig.cwd || uriToFsPath(workspaceUris[0]) || ""}
        workspacePaths={workspaceUris.map(uriToFsPath).filter(Boolean)}
        catalogs={chatCatalogs}
        conversationId={conversationId}
        loadingModels={loadingModels}
        onRefreshModels={() => refreshCodexModels({ forceRefresh: true })}
        onTaskStarted={(runId, detail) => {
          setSelectedParentReport(null);
          setRunSubtab(detail ? defaultRunTab(detail.executionStatus) : null);
          setSelectedRunId(runId);
          if (detail) setSelectedRunDetail(detail);
          setDomain("runs");
          void pollTick(true);
        }}
        tr={tr}
      />

      {/* Chat Model Config Dialog */}
      <ModelPickerDialog
        open={chatModelPickerOpen}
        onOpenChange={setChatModelPickerOpen}
        role={false}
        value={chatPickerValue}
        catalogs={
          selectedThreadDetail
            ? chatCatalogs.filter((c) => c.name === (selectedThreadDetail.backend || "codex"))
            : chatCatalogs
        }
        sandboxes={sandboxes}
        policies={policies}
        onRefresh={() => refreshCodexModels({ forceRefresh: true })}
        onOpenAgentSettings={openAgentSettings}
        onApply={({ backend, ...config }) => {
          if (selectedThreadId) {
            setThreadOverrides((prev) => {
              const next = new Map(prev);
              next.set(selectedThreadId, { ...(next.get(selectedThreadId) || {}), ...config });
              return next;
            });
          } else {
            setDraftConfig((prev) => ({ ...prev, backend, ...config }));
          }
        }}
        tr={tr}
      />

      {/* Slide-to-Confirm Archive & Clean Stale Reviews Dialog */}
      <ArchiveSlideDialog
        modal={archiveModal}
        onClose={() => setArchiveModal(null)}
        onConfirm={handleConfirmArchiveModal}
        tr={tr}
      />

      {/* Confirm Stop Run Alert Dialog */}
      <GlassDialog alert controller={askStopRun.controller}>
        <GlassDialogContent>
          <GlassDialogIcon>
            <HugeiconsIcon icon={StopIcon} />
          </GlassDialogIcon>
          <GlassDialogTitle>{tr("confirmStopTitle")}</GlassDialogTitle>
          <GlassDialogDescription>{tr("confirmCancelRun")}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>{tr("btnCancel")}</GlassDialogClose>
            <GlassDialogClose variant="destructive" value="confirm">
              {tr("confirmStopAction")}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Global Liquid Glass Toaster */}
      <GlassToaster
        side="bottom"
        align="end"
        title={tr("toastTitle")}
        aria-label={tr("toastTitle")}
        labels={{ less: tr("toastShowLess"), clear: tr("toastClear") }}
      />
    </div>
  );
}
