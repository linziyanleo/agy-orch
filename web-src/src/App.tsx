import { HugeiconsIcon } from "@hugeicons/react";
import { FileSearchIcon, StopIcon } from "@hugeicons/core-free-icons";
import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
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
import { CodexInspector, CodexPane, CodexSidebar } from "@/components/CodexPane";
import { FindingsPanel, type DispositionDraft } from "@/components/FindingsPanel";
import { ModalsSection } from "@/components/ModalsSection";
import { ModelPickerDialog } from "@/components/ModelPickerDialog";
import { RunDetailPane, type DiffCacheEntry } from "@/components/RunDetailPane";
import { RunsSidebar } from "@/components/RunsSidebar";
import { SettingsPane } from "@/components/SettingsPane";
import { TopBar } from "@/components/TopBar";
import { apiJson, getSidecar, uriToFsPath } from "@/lib/api";
import { persistLang, resolveIndependentInitialLang, translate } from "@/lib/i18n";
import { useLiquidTheme } from "@/lib/theme";
import type {
  BackendCatalog,
  CapabilitiesData,
  ChatDraftConfig,
  CodexThreadDetail,
  CodexThreadSummary,
  DomainTab,
  FindingFilter,
  ModelPickerValue,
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
        <div className="flex h-dvh items-center justify-center bg-[var(--background)] p-6 text-[var(--foreground)]">
          <div className="max-w-lg rounded-2xl border border-[var(--kind-removed)]/40 bg-[var(--surface)] p-5 shadow-md">
            <strong className="text-[14px] text-[var(--kind-removed)]">Orch Console render error</strong>
            <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-[var(--code)] p-3 font-mono text-[11.5px]">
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
  const models = cap.models || [];
  const defs = cap.defaults || {};
  if (models.length > 0) {
    const validCurrent = models.find((m) => m.id === next.model);
    const defaultFromCfg = defs.model ? models.find((m) => m.id === defs.model) : null;
    const chosen = validCurrent || defaultFromCfg || models.find((m) => m.isDefault) || models[0];
    next.model = chosen.id;

    const efforts =
      Array.isArray(chosen.efforts) && chosen.efforts.length
        ? chosen.efforts
        : ["low", "medium", "high", "xhigh"];
    if (!efforts.includes(next.effort)) {
      if (defs.effort && efforts.includes(defs.effort)) next.effort = defs.effort;
      else if (chosen.defaultEffort && efforts.includes(chosen.defaultEffort)) next.effort = chosen.defaultEffort;
      else next.effort = efforts[0];
    }

    const tiers = Array.isArray(chosen.serviceTiers) ? chosen.serviceTiers : [];
    if (tiers.length > 0) {
      const tierIds = tiers.map((t) => t.id);
      if (!tierIds.includes(next.serviceTier)) {
        next.serviceTier = defs.serviceTier && tierIds.includes(defs.serviceTier) ? defs.serviceTier : tierIds[0];
      }
    } else {
      next.serviceTier = "default";
    }
  }
  if (!next.sandbox && defs.sandbox) next.sandbox = defs.sandbox;
  if (!next.approvalPolicy && defs.approvalPolicy) next.approvalPolicy = defs.approvalPolicy;
  return next;
}

export function App() {
  const sidecar = useMemo(() => getSidecar(), []);
  const { theme, toggleTheme } = useLiquidTheme();

  // Independent language state — NEVER overridden by theme messages or backend uiLang
  const [lang, setLangState] = useState<UiLang>(() => resolveIndependentInitialLang());
  const tr = useCallback((key: string, vars?: Record<string, unknown>) => translate(lang, key, vars), [lang]);

  const handleLangChange = useCallback((next: UiLang) => {
    setLangState(next);
    persistLang(next);
  }, []);

  // Responsive viewport dimensions
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024,
  );
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isWide = viewportWidth >= 900;
  const showInspector = viewportWidth >= 1240;
  const isWideHeader = viewportWidth >= 740;

  // Core app state
  const [conversationId] = useState(() => sidecar.conversationId || "");
  const [workspaceUris, setWorkspaceUris] = useState<string[]>([]);
  const [domain, setDomain] = useState<DomainTab>("runs");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("roles");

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
  const [runScope, setRunScope] = useState<RunScope>(() =>
    sidecar.conversationId ? "conversation" : "workspace",
  );
  const [runCommandFilter, setRunCommandFilter] = useState("all");
  const [runQuery, setRunQuery] = useState("");
  const [scopeRuns, setScopeRuns] = useState<RunSummary[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedRunDetail, setSelectedRunDetail] = useState<RunDetail | null>(null);
  const [runSubtab, setRunSubtab] = useState<RunSubtab>("stream");
  const [findingFilter, setFindingFilter] = useState<FindingFilter>("all");
  const [eventFilter, setEventFilter] = useState("all");
  const [expandedDiffFile, setExpandedDiffFile] = useState<string | null>(null);
  const [diffCache, setDiffCache] = useState<Map<string, DiffCacheEntry>>(() => new Map());
  const [disposeDrafts, setDisposeDrafts] = useState<Map<string, DispositionDraft>>(() => new Map());
  const [lastSync, setLastSync] = useState("");
  const [syncError, setSyncError] = useState("");

  // Phase 2: Codex Chat state
  const [threads, setThreads] = useState<CodexThreadSummary[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedThreadDetail, setSelectedThreadDetail] = useState<CodexThreadDetail | null>(null);
  const [draftConfig, setDraftConfig] = useState<ChatDraftConfig>({
    cwd: "",
    useWorktree: false,
    model: "",
    effort: "",
    sandbox: "",
    approvalPolicy: "",
    serviceTier: "",
  });
  const [loadingModels, setLoadingModels] = useState(false);
  const threadDraftsRef = useRef<Map<string, string>>(new Map());
  const [threadOverrides, setThreadOverrides] = useState<Map<string, Partial<ChatDraftConfig>>>(() => new Map());
  const [composerText, setComposerText] = useState("");
  const [submittingTurn, setSubmittingTurn] = useState(false);

  // Dialogs
  const [newThreadModalOpen, setNewThreadModalOpen] = useState(false);
  const [chatModelPickerOpen, setChatModelPickerOpen] = useState(false);
  const [shareModal, setShareModal] = useState<ShareModalState | null>(null);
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
    sidecar.ui?.setTabTitle?.(nextTitle);
  }, [lang, summary, domain, sidecar]);

  // Keep latest state in a ref for async polling closure
  const latestRef = useRef({
    lang,
    domain,
    conversationId,
    workspaceUris,
    runScope,
    runCommandFilter,
    selectedRunId,
    selectedRunDetail,
    selectedThreadId,
    selectedThreadDetail,
    isWide,
    hotUpdating,
  });
  latestRef.current = {
    lang,
    domain,
    conversationId,
    workspaceUris,
    runScope,
    runCommandFilter,
    selectedRunId,
    selectedRunDetail,
    selectedThreadId,
    selectedThreadDetail,
    isWide,
    hotUpdating,
  };

  const buildRunsQs = useCallback((scope: RunScope, command: string, convId: string, uris: string[]) => {
    return new URLSearchParams({
      scope,
      conversationId: convId,
      workspaceUris: uris.join(","),
      command,
      limit: "50",
    }).toString();
  }, []);

  const refreshRunsList = useCallback(
    async (overrideScope?: RunScope, overrideCmd?: string) => {
      const cur = latestRef.current;
      const sc = overrideScope ?? cur.runScope;
      const cmd = overrideCmd ?? cur.runCommandFilter;
      const queryQs = buildRunsQs(sc, cmd, cur.conversationId, cur.workspaceUris);
      const scopeQs = buildRunsQs(sc, "all", cur.conversationId, cur.workspaceUris);
      const scopedReq = apiJson<{ runs?: RunSummary[] }>(`/api/runs?${scopeQs}`);
      const [allRes, filteredRes] = await Promise.all([
        scopedReq,
        queryQs === scopeQs ? scopedReq : apiJson<{ runs?: RunSummary[] }>(`/api/runs?${queryQs}`),
      ]);
      const allList = allRes.runs || [];
      const filteredList = filteredRes.runs || [];
      setScopeRuns(allList);
      setRuns(filteredList);
      if (latestRef.current.isWide && !latestRef.current.selectedRunId && filteredList.length > 0) {
        setSelectedRunId(filteredList[0].runId);
      }
      return filteredList;
    },
    [buildRunsQs],
  );

  const refreshSelectedRunDetail = useCallback(async (runIdOverride?: string | null) => {
    const cur = latestRef.current;
    const id = runIdOverride !== undefined ? runIdOverride : cur.selectedRunId;
    if (!id) {
      setSelectedRunDetail(null);
      return;
    }
    const qs = new URLSearchParams({
      conversationId: cur.conversationId,
      workspaceUris: cur.workspaceUris.join(","),
      eventsLimit: "250",
    });
    const detail = await apiJson<RunDetail>(`/api/runs/${encodeURIComponent(id)}?${qs}`);
    if (latestRef.current.selectedRunId === id || runIdOverride === id) {
      setSelectedRunDetail(detail);
    }
  }, []);

  const activateThread = useCallback((id: string | null, detail: CodexThreadDetail | null = null) => {
    setSelectedThreadId((prevId) => {
      if (prevId !== id) {
        if (prevId) threadDraftsRef.current.set(prevId, composerText);
        setComposerText((id && threadDraftsRef.current.get(id)) || "");
        setSelectedThreadDetail(detail);
      } else if (detail) {
        setSelectedThreadDetail(detail);
      }
      return id;
    });
  }, [composerText]);

  const refreshThreadsList = useCallback(async ({ syncServer = false } = {}) => {
    const cur = latestRef.current;
    const qs = new URLSearchParams({
      workspaceUris: cur.workspaceUris.join(","),
      limit: "30",
      ...(syncServer ? { sync: "1" } : {}),
    });
    const data = await apiJson<{ threads?: CodexThreadSummary[] }>(`/api/codex/threads?${qs.toString()}`);
    const list = data.threads || [];
    setThreads(list);
    if (!latestRef.current.selectedThreadId && list.length > 0) {
      setSelectedThreadId(list[0].threadId);
    }
    return list;
  }, []);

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
        const out = await apiJson<{
          models?: CapabilitiesData["models"];
          modelsLoaded?: boolean;
          defaults?: CapabilitiesData["defaults"];
          options?: CapabilitiesData["options"];
          codexAppServer?: CapabilitiesData["codexAppServer"];
        }>(`/api/codex/models${forceRefresh ? "?refresh=1" : ""}`);
        setCapabilities((prev) => {
          const next: CapabilitiesData = {
            ...(prev || {}),
            models: out.models || [],
            modelsLoaded: Boolean(out.modelsLoaded),
            ...(out.defaults ? { defaults: out.defaults } : {}),
            ...(out.options ? { options: out.options } : {}),
            ...(out.codexAppServer ? { codexAppServer: out.codexAppServer } : {}),
          };
          setDraftConfig((d) => syncDraftFromCapabilities(d, next));
          return next;
        });
        if (forceRefresh) {
          toast.success(translate(latestRef.current.lang, "modelsRefreshed", { n: (out.models || []).length }));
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

  const loadUpdateStatus = useCallback(async ({ fetchRemote = false } = {}) => {
    setCheckingUpdate(true);
    try {
      const data = await apiJson<UpdateStatusData>(
        `/api/system/update-status${fetchRemote ? "?fetch=1" : ""}`,
      );
      setUpdateStatus(data);
      if (fetchRemote) {
        const g = data.git;
        if (g?.fetchError) {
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
      toast.error(translate(latestRef.current.lang, "checkFailed", { msg: (err as Error).message }));
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  // Adaptive Polling Loop
  const pollInFlightRef = useRef(false);
  const pollTimerRef = useRef<number | null>(null);

  const pollTick = useCallback(async () => {
    if (pollInFlightRef.current || latestRef.current.hotUpdating) return;
    pollInFlightRef.current = true;
    try {
      const cur = latestRef.current;
      const summaryQs = new URLSearchParams({
        conversationId: cur.conversationId,
        workspaceUris: cur.workspaceUris.join(","),
      });
      const sum = await apiJson<SummaryData>(`/api/summary?${summaryQs.toString()}`);
      setSummary(sum);

      if (initialBootIdRef.current && sum.bootId && sum.bootId !== initialBootIdRef.current) {
        window.location.reload();
        return;
      }
      if (
        initialAssetVersionRef.current &&
        sum.assetVersion &&
        sum.assetVersion !== initialAssetVersionRef.current
      ) {
        setAssetChanged(true);
      }

      await Promise.all([refreshRunsList(), refreshThreadsList()]);

      if (latestRef.current.domain === "runs" && latestRef.current.selectedRunId) {
        await refreshSelectedRunDetail();
      } else if (latestRef.current.domain === "codex" && latestRef.current.selectedThreadId) {
        await refreshSelectedThreadDetail();
      }

      setLastSync(
        new Date().toLocaleTimeString(latestRef.current.lang, { hour: "2-digit", minute: "2-digit" }),
      );
      setSyncError("");
    } catch (err) {
      setSyncError((err as Error).message);
    } finally {
      pollInFlightRef.current = false;
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
      const cur = latestRef.current;
      const active =
        cur.selectedRunDetail?.executionStatus === "running" ||
        cur.selectedThreadDetail?.status === "running" ||
        cur.selectedThreadDetail?.status === "waiting_approval";
      const delay = document.hidden ? 15_000 : active ? 650 : 2800;
      pollTimerRef.current = window.setTimeout(() => void pollTick(), delay);
    }
  }, [refreshRunsList, refreshThreadsList, refreshSelectedRunDetail, refreshSelectedThreadDetail]);

  // Boot effect
  useEffect(() => {
    const unsub = sidecar.onWorkspaceChange?.((uris) => {
      const next = Array.isArray(uris) ? uris : [];
      setWorkspaceUris(next);
      if (next[0]) {
        setDraftConfig((prev) => (prev.cwd ? prev : { ...prev, cwd: uriToFsPath(next[0]) }));
      }
      void pollTick();
    });

    (async () => {
      try {
        const uris = await sidecar.getWorkspaceUris?.();
        if (Array.isArray(uris)) {
          setWorkspaceUris(uris);
          if (uris[0]) {
            setDraftConfig((prev) => (prev.cwd ? prev : { ...prev, cwd: uriToFsPath(uris[0]) }));
          }
        }
      } catch {
        // ignore
      }
      await loadCapabilities();
      await pollTick();
    })();

    const onVis = () => {
      if (!document.hidden) void pollTick();
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      unsub?.();
      document.removeEventListener("visibilitychange", onVis);
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    };
  }, [sidecar, loadCapabilities, pollTick]);

  // Auto-load detail when selection changes
  useEffect(() => {
    if (domain === "runs" && selectedRunId) {
      void refreshSelectedRunDetail(selectedRunId);
    }
  }, [domain, selectedRunId, refreshSelectedRunDetail]);

  useEffect(() => {
    if (domain === "codex" && selectedThreadId) {
      void refreshSelectedThreadDetail(selectedThreadId);
    }
  }, [domain, selectedThreadId, refreshSelectedThreadDetail]);

  // Actions
  const handleSelectRun = useCallback(
    async (runId: string, review = false, sameRoundGroup = false) => {
      if (selectedRunId !== runId) setSelectedRunDetail(null);
      setSelectedRunId(runId);
      if (!sameRoundGroup) {
        setRunSubtab(review ? "findings" : "stream");
        setFindingFilter(review ? "unresolved" : "all");
        setEventFilter("all");
      }
      setDomain("runs");
      setExpandedDiffFile(null);
      try {
        await refreshSelectedRunDetail(runId);
      } catch (err) {
        const msg = (err as Error).message;
        setSyncError(msg);
        toast.error(msg);
      }
    },
    [selectedRunId, refreshSelectedRunDetail],
  );

  const handleChangeRunFilter = useCallback(
    async (scope: RunScope, command: string) => {
      const sameScope = scope === runScope;
      setRunScope(scope);
      setRunCommandFilter(command);
      setSelectedRunId(null);
      setSelectedRunDetail(null);
      setEventFilter("all");
      setRunSubtab("stream");
      setFindingFilter("all");
      if (!sameScope) setScopeRuns([]);
      try {
        const nextRuns = await refreshRunsList(scope, command);
        if (latestRef.current.isWide && nextRuns[0]) {
          await refreshSelectedRunDetail(nextRuns[0].runId);
        }
        setSyncError("");
      } catch (err) {
        setSyncError((err as Error).message);
      }
    },
    [runScope, refreshRunsList, refreshSelectedRunDetail],
  );

  const handleCancelRun = useCallback(
    async (runId: string) => {
      if (!(await askStopRun())) return;
      try {
        const out = await apiJson<{ run: RunDetail }>(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
          method: "POST",
          body: "{}",
        });
        if (latestRef.current.selectedRunId === runId) setSelectedRunDetail(out.run);
        toast.success(tr("runCancelled"));
        await pollTick();
      } catch (err) {
        toast.error(tr("cancelFailed", { msg: (err as Error).message }));
      }
    },
    [askStopRun, tr, pollTick],
  );

  const handleCheckFreshness = useCallback(
    async (runId: string) => {
      try {
        const out = await apiJson<{ run: RunDetail }>(
          `/api/runs/${encodeURIComponent(runId)}/check-freshness`,
          { method: "POST", body: "{}" },
        );
        if (latestRef.current.selectedRunId === runId) setSelectedRunDetail(out.run);
        toast.success(tr("freshnessUpdated", { status: out.run?.freshnessStatus }));
        await pollTick();
      } catch (err) {
        toast.error(tr("freshnessFailed", { msg: (err as Error).message }));
      }
    },
    [tr, pollTick],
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
        const out = await apiJson<{ run: RunDetail }>(`/api/runs/${encodeURIComponent(runId)}/dispose`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (latestRef.current.selectedRunId === runId) setSelectedRunDetail(out.run);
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
        await pollTick();
      } catch (err) {
        toast.error(tr("dispositionSaveFailed", { msg: (err as Error).message }));
      }
    },
    [selectedRunDetail, disposeDrafts, tr, pollTick],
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
        await pollTick();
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
    if (!capabilities?.modelsLoaded) {
      void refreshCodexModels({ forceRefresh: false });
    }
  }, [workspaceUris, capabilities?.modelsLoaded, refreshCodexModels]);

  const handleCreateThread = useCallback(async () => {
    const cwd = draftConfig.cwd.trim() || uriToFsPath(workspaceUris[0]) || "";
    if (!cwd) {
      toast.error(tr("cwdRequired"));
      throw new Error(tr("cwdRequired"));
    }
    try {
      const out = await apiJson<{ thread: CodexThreadDetail }>("/api/codex/threads", {
        method: "POST",
        body: JSON.stringify({
          cwd,
          useWorktree: Boolean(draftConfig.useWorktree),
          model: draftConfig.model,
          effort: draftConfig.effort,
          sandbox: draftConfig.sandbox,
          approvalPolicy: draftConfig.approvalPolicy,
          serviceTier: draftConfig.serviceTier || "default",
        }),
      });
      setNewThreadModalOpen(false);
      activateThread(out.thread.threadId, out.thread);
      setDomain("codex");
      toast.success(tr("threadCreated"));
      await pollTick();
    } catch (err) {
      toast.error(tr("threadCreateFailed", { msg: (err as Error).message }));
      throw err;
    }
  }, [draftConfig, workspaceUris, activateThread, tr, pollTick]);

  const handleSendOrSteer = useCallback(async () => {
    const text = composerText.trim();
    if (!text || submittingTurn) return;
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
          body: JSON.stringify({ text }),
        });
        toast.success(tr("steerSent"));
      } else {
        const out = await apiJson<{ thread: CodexThreadDetail }>(
          `/api/codex/threads/${encodeURIComponent(th.threadId)}/turns`,
          {
            method: "POST",
            body: JSON.stringify({
              text,
              model: overrides.model || th.model,
              effort: overrides.effort || th.effort,
              sandbox: overrides.sandbox || th.sandbox,
              approvalPolicy: overrides.approvalPolicy || th.approvalPolicy,
              serviceTier: overrides.serviceTier || th.serviceTier || "default",
            }),
          },
        );
        if (latestRef.current.selectedThreadId === th.threadId) setSelectedThreadDetail(out.thread);
      }
      setComposerText("");
      threadDraftsRef.current.delete(th.threadId);
      await pollTick();
      requestAnimationFrame(() => {
        const sc = document.getElementById("chat-scroll");
        if (sc) sc.scrollTop = sc.scrollHeight;
      });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmittingTurn(false);
    }
  }, [composerText, submittingTurn, selectedThreadDetail, threadOverrides, tr, pollTick]);

  const handleInterrupt = useCallback(async () => {
    const th = selectedThreadDetail;
    if (!th) return;
    try {
      await apiJson(`/api/codex/threads/${encodeURIComponent(th.threadId)}/interrupt`, {
        method: "POST",
        body: "{}",
      });
      toast.success(tr("interruptSent"));
      await pollTick();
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
        await pollTick();
      } catch (err) {
        toast.error(tr("approvalFailedToast", { msg: (err as Error).message }));
        await pollTick();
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
      const res = await sidecar.agent?.sendMessage(message, conversationId || undefined);
      setShareModal(null);
      toast.success(res?.copied ? tr("shareCopiedStandalone") : tr("shareSentMain"));
    } catch (err) {
      setShareModal((prev) => (prev ? { ...prev, sending: false } : null));
      toast.error(tr("shareFailed", { msg: (err as Error).message }));
      throw err;
    }
  }, [shareModal, sidecar, conversationId, tr]);

  const handleRetryCodex = useCallback(async () => {
    try {
      toast.info(tr("connectingCodex"));
      await apiJson("/api/codex/retry", { method: "POST", body: "{}" });
      await loadCapabilities();
      await pollTick();
      toast.success(tr("codexReady"));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [tr, loadCapabilities, pollTick]);

  const waitForRespawn = useCallback(
    async (previousBootId: string) => {
      setHotUpdateMsg(tr("msgWaitingRespawn"));
      const deadline = Date.now() + 18_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 450));
        try {
          const health = await fetch("/api/health", { cache: "no-store" }).then((r) => r.json());
          if (health?.ok && (!previousBootId || health.bootId !== previousBootId)) {
            setHotUpdateMsg(tr("msgReloadReady"));
            setTimeout(() => window.location.reload(), 200);
            return;
          }
        } catch {
          // expected while sidecar restarts
        }
      }
      setHotUpdating(false);
      setHotUpdateMsg("");
      toast.error(tr("msgReloadTimeout"));
    },
    [tr],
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
        window.location.reload();
      }
    } catch (err) {
      setHotUpdating(false);
      setHotUpdateMsg("");
      toast.error((err as Error).message);
    }
  }, [hotUpdating, tr, waitForRespawn]);

  const handleHotUpdate = useCallback(async () => {
    if (hotUpdating) return;
    setHotUpdating(true);
    setHotUpdateMsg(tr("msgPullingUpdate"));
    try {
      const out = await apiJson<{
        pulled?: boolean;
        restarting?: boolean;
        reloadDeferred?: boolean;
        previousBootId?: string;
      }>("/api/system/hot-update", {
        method: "POST",
        body: JSON.stringify({ force: false }),
      });
      toast.success(out.pulled ? tr("msgPulled") : tr("msgSynced"));
      if (out.restarting) {
        await waitForRespawn(out.previousBootId || initialBootIdRef.current);
      } else if (out.reloadDeferred) {
        setHotUpdating(false);
        setHotUpdateMsg("");
        toast.info(tr("msgReloadDeferred"));
        await loadUpdateStatus();
      } else {
        window.location.reload();
      }
    } catch (err) {
      setHotUpdating(false);
      setHotUpdateMsg("");
      toast.error((err as Error).message);
      throw err;
    }
  }, [hotUpdating, tr, waitForRespawn, loadUpdateStatus]);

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

  // Chat Model Picker value & catalog
  const chatCatalogs: BackendCatalog[] = useMemo(
    () => [{ name: "codex", label: "Codex", models: capabilities?.models || [] }],
    [capabilities?.models],
  );

  const chatPickerValue: ModelPickerValue = useMemo(() => {
    const overrides = selectedThreadId ? threadOverrides.get(selectedThreadId) : undefined;
    const th = selectedThreadDetail;
    const model = overrides?.model || th?.model || draftConfig.model || "";
    const choice = capabilities?.models?.find((m) => m.id === model);
    return {
      backend: "codex",
      model,
      effort: overrides?.effort || th?.effort || draftConfig.effort || choice?.defaultEffort || "",
      serviceTier: overrides?.serviceTier || th?.serviceTier || draftConfig.serviceTier || "default",
      sandbox: overrides?.sandbox || th?.sandbox || draftConfig.sandbox || "read-only",
      approvalPolicy: overrides?.approvalPolicy || th?.approvalPolicy || draftConfig.approvalPolicy || "on-request",
    };
  }, [selectedThreadId, threadOverrides, selectedThreadDetail, draftConfig, capabilities?.models]);

  const sandboxes = capabilities?.options?.sandboxes || DEFAULT_SANDBOXES;
  const policies = capabilities?.options?.approvalPolicies || DEFAULT_POLICIES;

  const hasRightInspector =
    isWide &&
    showInspector &&
    ((domain === "runs" && selectedRunDetail?.parsedOutput?.kind === "review") ||
      (domain === "codex" && Boolean(selectedThreadDetail)));

  const hasLeftSidebar = isWide && (domain === "runs" || domain === "codex");

  return (
    <div className="lg-optical-canvas relative isolate grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden text-[var(--foreground)]">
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
              onClick={() => window.location.reload()}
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
          onDomainChange={(next) => {
            setDomain(next);
            if (next === "runs" && !isWide) {
              setSelectedRunId(null);
              setSelectedRunDetail(null);
            }
            if (next === "codex") {
              if (!capabilities?.modelsLoaded) void refreshCodexModels({ forceRefresh: false });
              void refreshThreadsList({ syncServer: true });
            }
            void pollTick();
          }}
          onToggleSettings={() => {
            setDomain((prev) => {
              const next = prev === "settings" ? "runs" : "settings";
              if (next === "settings") void loadUpdateStatus({ fetchRemote: false });
              return next;
            });
          }}
          onRefresh={() => void pollTick()}
          unresolvedBlocking={unresolvedBlockingTotal}
          pendingApprovals={pendingApprovalsTotal}
          syncError={syncError}
          lastSync={lastSync}
          isWideHeader={isWideHeader}
          tr={tr}
        />
      </div>

      {/* Main Workspace Grid (Glass on controls, crisp plain panels per Liquid Glass layout guide) */}
      <div
        className={`grid min-h-0 overflow-hidden ${
          isWide ? "gap-3 p-3" : "gap-0 p-0"
        } ${
          hasLeftSidebar && hasRightInspector
            ? "grid-cols-[clamp(280px,24vw,336px)_minmax(0,1fr)_clamp(320px,27vw,396px)]"
            : hasLeftSidebar
              ? "grid-cols-[clamp(280px,27vw,340px)_minmax(0,1fr)]"
              : "grid-cols-1"
        }`}
      >
        {/* Left Sidebar (Wide mode only) */}
        {hasLeftSidebar && (
          <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-translucent)] shadow-xs">
            {domain === "runs" ? (
              <RunsSidebar
                lang={lang}
                runs={runs}
                scopeRuns={scopeRuns}
                threads={threads}
                selectedRunId={selectedRunId}
                runScope={runScope}
                runCommandFilter={runCommandFilter}
                runQuery={runQuery}
                syncError={syncError}
                onRunQueryChange={setRunQuery}
                onChangeFilter={(sc, cmd) => void handleChangeRunFilter(sc, cmd)}
                onSelectRun={(id, review) => void handleSelectRun(id, review)}
                onReviewThread={(tid) => void handleShowThread(tid, true)}
                tr={tr}
              />
            ) : (
              <CodexSidebar
                threads={threads}
                selectedThreadId={selectedThreadId}
                lang={lang}
                onSelectThread={(tid) => void handleShowThread(tid, false)}
                onOpenNewThread={handleOpenNewThread}
                tr={tr}
              />
            )}
          </aside>
        )}

        {/* Primary Stage */}
        <main
          className={`flex min-h-0 min-w-0 flex-col overflow-hidden ${
            isWide
              ? "rounded-2xl border border-[var(--border)] bg-[var(--surface-translucent)] shadow-xs"
              : "bg-[var(--background)]/92"
          }`}
        >
          {domain === "settings" ? (
            <SettingsPane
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
              tr={tr}
            />
          ) : domain === "codex" ? (
            <CodexPane
              capabilities={capabilities}
              threads={threads}
              selectedThreadId={selectedThreadId}
              selectedThreadDetail={selectedThreadDetail}
              threadOverride={selectedThreadId ? threadOverrides.get(selectedThreadId) : undefined}
              draftConfig={draftConfig}
              composerText={composerText}
              submittingTurn={submittingTurn}
              syncError={syncError}
              isNarrow={!isWide}
              onSelectThread={(tid) => void handleShowThread(tid, false)}
              onOpenNewThread={handleOpenNewThread}
              onOpenModelPicker={() => setChatModelPickerOpen(true)}
              onComposerChange={setComposerText}
              onSendOrSteer={() => void handleSendOrSteer()}
              onInterrupt={() => void handleInterrupt()}
              onApprovalDecision={handleApprovalDecision}
              onViewOriginRun={(rid) => void handleSelectRun(rid)}
              onShareThread={(tid, turnId) => void openShareModalForThread(tid, turnId)}
              onRetryCodex={() => void handleRetryCodex()}
              tr={tr}
            />
          ) : !isWide && !selectedRunId ? (
            <RunsSidebar
              lang={lang}
              runs={runs}
              scopeRuns={scopeRuns}
              threads={threads}
              selectedRunId={selectedRunId}
              runScope={runScope}
              runCommandFilter={runCommandFilter}
              runQuery={runQuery}
              syncError={syncError}
              onRunQueryChange={setRunQuery}
              onChangeFilter={(sc, cmd) => void handleChangeRunFilter(sc, cmd)}
              onSelectRun={(id, review) => void handleSelectRun(id, review)}
              onReviewThread={(tid) => void handleShowThread(tid, true)}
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
              subtab={runSubtab}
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
              onSwitchToCodex={() => {
                setDomain("codex");
                if (!capabilities?.modelsLoaded) void refreshCodexModels({ forceRefresh: false });
                void refreshThreadsList({ syncServer: true });
              }}
              tr={tr}
            />
          )}
        </main>

        {/* Right Inspector (Wide >= 1240px) */}
        {hasRightInspector && (
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-translucent)] shadow-xs">
            {domain === "runs" && selectedRunDetail?.parsedOutput?.kind === "review" ? (
              <aside className="inspector-pane flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
                <h3 className="m-0 flex items-center gap-1.5 px-0.5 text-[12.5px] font-semibold text-[var(--foreground)]">
                  <HugeiconsIcon icon={FileSearchIcon} className="size-4 text-[var(--primary)]" />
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
            ) : domain === "codex" && selectedThreadDetail ? (
              <CodexInspector thread={selectedThreadDetail} tr={tr} />
            ) : null}
          </div>
        )}
      </div>

      {/* Liquid Glass Dialogs */}
      <ModalsSection
        newThreadModalOpen={newThreadModalOpen}
        onNewThreadOpenChange={setNewThreadModalOpen}
        draftConfig={draftConfig}
        workspacePaths={workspaceUris.map(uriToFsPath).filter(Boolean)}
        capabilities={capabilities}
        sandboxes={sandboxes}
        policies={policies}
        loadingModels={loadingModels}
        onUpdateDraft={(patch) => setDraftConfig((prev) => ({ ...prev, ...patch }))}
        onRefreshModels={() => refreshCodexModels({ forceRefresh: true })}
        onCreateThread={handleCreateThread}
        shareModal={shareModal}
        isStandalone={Boolean(sidecar.isStandalone)}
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

      {/* Chat Model Config Dialog */}
      <ModelPickerDialog
        open={chatModelPickerOpen}
        onOpenChange={setChatModelPickerOpen}
        role={false}
        value={chatPickerValue}
        catalogs={chatCatalogs}
        sandboxes={sandboxes}
        policies={policies}
        onRefresh={() => refreshCodexModels({ forceRefresh: true })}
        onApply={({ backend: _b, ...config }) => {
          if (selectedThreadId) {
            setThreadOverrides((prev) => new Map(prev).set(selectedThreadId, config));
          } else {
            setDraftConfig((prev) => ({ ...prev, ...config }));
          }
        }}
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
