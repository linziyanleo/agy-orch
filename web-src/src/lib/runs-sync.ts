import type { ArchiveFilter, RunScope, RunSummary, SidecarBridge } from "../types.ts";

export interface RunsListResponse {
  runs?: RunSummary[];
  archivedCount?: number;
  staleCount?: number;
}

export interface RefreshRunsResult {
  applied: boolean;
  stale: boolean;
  seq: number;
  allList: RunSummary[];
  filteredList: RunSummary[];
  archivedCount: number;
  staleCount: number;
}

export interface HostMessageContext {
  conversationId?: string;
  conversationExplicit?: boolean;
  workspaceUris?: string[];
}

export interface ConversationFetchSnapshot {
  eventSeq: number;
  fetchToken: number;
  sidecarConv: string;
  searchConv: string;
}

export interface WorkspaceFetchSnapshot {
  eventSeq: number;
  fetchToken: number;
}

export interface ConversationSyncResult {
  changed: boolean;
  scopeChanged: boolean;
  stale?: boolean;
  previousConversationId: string;
  conversationId: string;
  runScope: RunScope;
}

export interface WorkspaceSyncResult {
  changed: boolean;
  stale?: boolean;
  workspaceUris: string[];
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function parseConversationIdFromSearch(search = "", hash = ""): string {
  const candidates: string[] = [];
  if (typeof search === "string" && search.trim()) {
    candidates.push(search);
  }
  if (typeof hash === "string" && hash.includes("?")) {
    candidates.push(hash.slice(hash.indexOf("?")));
  }
  for (const raw of candidates) {
    try {
      const params = new URLSearchParams(raw.startsWith("?") ? raw : `?${raw}`);
      const conv = (params.get("conversationId") || params.get("conversation_id") || "").trim();
      if (conv) return conv;
    } catch {
      // ignore malformed query string
    }
  }
  return "";
}

export function normalizeWorkspaceUriList(raw: unknown): string[] {
  const source = Array.isArray(raw)
    ? raw
    : typeof raw === "string" && raw.trim()
      ? raw.split(",")
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of source) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function extractConversationIdFromEvent(payload: unknown): string | null {
  if (typeof payload === "string") return payload.trim();
  if (payload === null) return "";
  const obj = asPlainObject(payload);
  if (!obj) return null;
  const containers = [obj, asPlainObject(obj.payload), asPlainObject(obj.data)].filter(
    (c): c is Record<string, unknown> => c !== null,
  );
  for (const c of containers) {
    for (const key of ["conversationId", "conversation_id"]) {
      if (!(key in c)) continue;
      const val = c[key];
      if (typeof val === "string") return val.trim();
      if (val === null) return "";
    }
  }
  return null;
}

export function extractHostContextFromMessage(data: unknown): HostMessageContext | null {
  const msg = asPlainObject(data);
  if (!msg) return null;
  const rawType = typeof msg.type === "string" ? msg.type.trim().toLowerCase() : "";
  if (
    rawType === "theme-change" ||
    rawType === "ag-sidecar-theme" ||
    rawType === "ag-sidecar-theme-request"
  ) {
    return null;
  }

  const isExplicitConversationEvent =
    /(?:^|[:_.-])(conversation|session)(?:$|[:_.-]|s?change[d]?|update[d]?|set|switch(?:ed)?|active|sync)/.test(
      rawType,
    ) ||
    rawType === "conversationchange" ||
    rawType === "conversationchanged";

  const isContextOrWorkspaceEvent =
    isExplicitConversationEvent ||
    /(?:sidecar|workspace|context|bootstrap|host[-_:.]?init)/.test(rawType);

  if (!isContextOrWorkspaceEvent) return null;

  const containers = [msg, asPlainObject(msg.payload), asPlainObject(msg.data)].filter(
    (c): c is Record<string, unknown> => c !== null,
  );
  const out: HostMessageContext = {};

  for (const c of containers) {
    for (const key of ["conversationId", "conversation_id"]) {
      if (!(key in c)) continue;
      const val = c[key];
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed || isExplicitConversationEvent) {
          out.conversationId = trimmed;
          out.conversationExplicit = true;
        }
        break;
      }
      if (val === null && isExplicitConversationEvent) {
        out.conversationId = "";
        out.conversationExplicit = true;
        break;
      }
    }
    if (out.conversationId !== undefined) break;
  }

  if (
    rawType.includes("workspace") ||
    rawType.includes("context") ||
    rawType.includes("bootstrap") ||
    rawType.includes("sidecar")
  ) {
    for (const c of containers) {
      for (const key of ["workspaceUris", "workspace_uris", "uris"]) {
        if (Array.isArray(c[key])) {
          out.workspaceUris = normalizeWorkspaceUriList(c[key]);
          break;
        }
      }
      if (out.workspaceUris !== undefined) break;
    }
  }

  if (out.conversationId === undefined && out.workspaceUris === undefined) {
    return null;
  }
  return out;
}

export function buildSummaryQueryString({
  conversationId,
  workspaceUris,
  force = false,
}: {
  conversationId: string;
  workspaceUris: readonly string[];
  force?: boolean;
}): string {
  const params = new URLSearchParams({
    conversationId,
    workspaceUris: workspaceUris.join(","),
  });
  if (force) params.set("force", "1");
  return params.toString();
}

export function buildRunsQueryString({
  scope,
  command,
  conversationId,
  workspaceUris,
  archived,
  limit = 50,
  force = false,
}: {
  scope: RunScope;
  command: string;
  conversationId: string;
  workspaceUris: readonly string[];
  archived: ArchiveFilter;
  limit?: number;
  force?: boolean;
}): string {
  const params = new URLSearchParams({
    scope,
    conversationId,
    workspaceUris: workspaceUris.join(","),
    command,
    archived,
    limit: String(limit),
  });
  if (force) params.set("force", "1");
  return params.toString();
}

export function readLiveConversationId(
  sidecar?: Partial<SidecarBridge> | null,
  search = "",
  hash = "",
): string {
  const fromSidecar = typeof sidecar?.conversationId === "string" ? sidecar.conversationId.trim() : "";
  if (fromSidecar) return fromSidecar;
  return parseConversationIdFromSearch(search, hash);
}

/**
 * Synchronous single source of truth for conversationId, workspaceUris, runScope,
 * poll queuing (never dropping forced polls), and generation-guarded run list refreshes.
 */
export class RunsSyncController {
  conversationId: string;
  workspaceUris: string[];
  runScope: RunScope;
  runCommandFilter: string;
  runArchiveFilter: ArchiveFilter;
  userSelectedScope: boolean;
  lastRunsPollKey: string;
  runsReqSeq: number;
  pollInFlight: boolean;
  pendingForcePoll: boolean;
  disposed: boolean;

  #pushedConversationId: string | null;
  #sidecarConvAtPush: string;
  #convEventSeq: number;
  #nextConvFetchToken: number;
  #appliedConvFetchToken: number;
  #wsEventSeq: number;
  #nextWsFetchToken: number;
  #appliedWsFetchToken: number;
  #activePollPromise: Promise<void> | null;

  constructor({
    conversationId = "",
    workspaceUris = [],
    runScope,
    runCommandFilter = "all",
    runArchiveFilter = "active",
  }: {
    conversationId?: string;
    workspaceUris?: readonly string[];
    runScope?: RunScope;
    runCommandFilter?: string;
    runArchiveFilter?: ArchiveFilter;
  } = {}) {
    const initialConv = conversationId.trim();
    this.conversationId = initialConv;
    this.workspaceUris = normalizeWorkspaceUriList(workspaceUris);
    this.runScope = runScope ?? (initialConv ? "conversation" : "workspace");
    this.runCommandFilter = runCommandFilter;
    this.runArchiveFilter = runArchiveFilter;
    this.userSelectedScope = false;
    this.lastRunsPollKey = "";
    this.runsReqSeq = 0;
    this.pollInFlight = false;
    this.pendingForcePoll = false;
    this.disposed = false;
    this.#pushedConversationId = null;
    this.#sidecarConvAtPush = "";
    this.#convEventSeq = 0;
    this.#nextConvFetchToken = 0;
    this.#appliedConvFetchToken = 0;
    this.#wsEventSeq = 0;
    this.#nextWsFetchToken = 0;
    this.#appliedWsFetchToken = 0;
    this.#activePollPromise = null;
  }

  resetDisposed() {
    this.disposed = false;
  }

  dispose() {
    this.disposed = true;
    this.pendingForcePoll = false;
  }

  beginConversationFetch({
    sidecar,
    search = "",
    hash = "",
  }: {
    sidecar?: Partial<SidecarBridge> | null;
    search?: string;
    hash?: string;
  } = {}): ConversationFetchSnapshot {
    return {
      eventSeq: this.#convEventSeq,
      fetchToken: ++this.#nextConvFetchToken,
      sidecarConv: typeof sidecar?.conversationId === "string" ? sidecar.conversationId.trim() : "",
      searchConv: parseConversationIdFromSearch(search, hash),
    };
  }

  beginWorkspaceFetch(): WorkspaceFetchSnapshot {
    return {
      eventSeq: this.#wsEventSeq,
      fetchToken: ++this.#nextWsFetchToken,
    };
  }

  syncConversationId({
    sidecar,
    search = "",
    hash = "",
    pushed,
    fetchSnapshot,
  }: {
    sidecar?: Partial<SidecarBridge> | null;
    search?: string;
    hash?: string;
    pushed?: string | null;
    fetchSnapshot?: ConversationFetchSnapshot;
  } = {}): ConversationSyncResult {
    const sidecarConv = typeof sidecar?.conversationId === "string" ? sidecar.conversationId.trim() : "";
    const searchConv = parseConversationIdFromSearch(search, hash);

    let effectivePushed = pushed;
    let stale = false;
    if (fetchSnapshot !== undefined) {
      if (this.disposed) {
        return {
          changed: false,
          scopeChanged: false,
          stale: true,
          previousConversationId: this.conversationId,
          conversationId: this.conversationId,
          runScope: this.runScope,
        };
      }
      const hostMoved =
        (Boolean(sidecarConv) && sidecarConv !== fetchSnapshot.sidecarConv) ||
        (Boolean(searchConv) && searchConv !== fetchSnapshot.searchConv);
      if (
        fetchSnapshot.eventSeq !== this.#convEventSeq ||
        fetchSnapshot.fetchToken < this.#appliedConvFetchToken ||
        hostMoved
      ) {
        stale = true;
        if (!hostMoved) {
          return {
            changed: false,
            scopeChanged: false,
            stale: true,
            previousConversationId: this.conversationId,
            conversationId: this.conversationId,
            runScope: this.runScope,
          };
        }
        effectivePushed = undefined;
      } else {
        this.#appliedConvFetchToken = fetchSnapshot.fetchToken;
      }
    }

    if (effectivePushed !== undefined) {
      if (fetchSnapshot === undefined) {
        this.#convEventSeq += 1;
      }
      this.#pushedConversationId = typeof effectivePushed === "string" ? effectivePushed.trim() : "";
      this.#sidecarConvAtPush = sidecarConv;
    } else if (this.#pushedConversationId !== null) {
      if (sidecarConv && sidecarConv !== this.#sidecarConvAtPush) {
        this.#convEventSeq += 1;
        this.#pushedConversationId = null;
        this.#sidecarConvAtPush = "";
      }
    }

    const nextConv =
      this.#pushedConversationId !== null
        ? this.#pushedConversationId
        : sidecarConv || searchConv;

    const prevConv = this.conversationId;
    const prevScope = this.runScope;
    const changed = nextConv !== prevConv;
    if (changed) {
      if (effectivePushed === undefined) {
        this.#convEventSeq += 1;
      }
      this.conversationId = nextConv;
      this.lastRunsPollKey = "";
    }

    if (nextConv && !this.userSelectedScope && this.runScope !== "conversation") {
      this.runScope = "conversation";
      this.lastRunsPollKey = "";
    }

    return {
      changed,
      scopeChanged: prevScope !== this.runScope,
      ...(stale ? { stale: true } : {}),
      previousConversationId: prevConv,
      conversationId: this.conversationId,
      runScope: this.runScope,
    };
  }

  applyWorkspaceUris(
    raw: unknown,
    { fetchSnapshot }: { fetchSnapshot?: WorkspaceFetchSnapshot } = {},
  ): WorkspaceSyncResult {
    if (fetchSnapshot !== undefined) {
      if (
        this.disposed ||
        fetchSnapshot.eventSeq !== this.#wsEventSeq ||
        fetchSnapshot.fetchToken < this.#appliedWsFetchToken
      ) {
        return { changed: false, stale: true, workspaceUris: this.workspaceUris };
      }
      this.#appliedWsFetchToken = fetchSnapshot.fetchToken;
    } else {
      this.#wsEventSeq += 1;
    }
    const next = normalizeWorkspaceUriList(raw);
    const changed = !sameStringArray(this.workspaceUris, next);
    this.workspaceUris = next;
    if (changed) {
      this.lastRunsPollKey = "";
    }
    return { changed, workspaceUris: next };
  }

  setRunFilter(
    scope: RunScope,
    command: string,
    { markUserSelected = true }: { markUserSelected?: boolean } = {},
  ): { scopeChanged: boolean; scope: RunScope; command: string } {
    const scopeChanged = scope !== this.runScope;
    if (markUserSelected && scopeChanged) {
      this.userSelectedScope = true;
    }
    this.runScope = scope;
    this.runCommandFilter = command;
    this.lastRunsPollKey = "";
    return { scopeChanged, scope, command };
  }

  setRunArchiveFilter(archived: ArchiveFilter) {
    this.runArchiveFilter = archived;
    this.lastRunsPollKey = "";
  }

  invalidateRunsPollKey() {
    this.lastRunsPollKey = "";
  }

  makeRunsPollKey(runsStateCursor?: string): string {
    return `${runsStateCursor || ""}|${this.runScope}|${this.runCommandFilter}|${this.runArchiveFilter}|${this.conversationId}|${this.workspaceUris.join(",")}`;
  }

  shouldPollRuns(runsStateCursor: string | undefined, force: boolean): { shouldPoll: boolean; pollKey: string } {
    const pollKey = this.makeRunsPollKey(runsStateCursor);
    const shouldPoll = force || !runsStateCursor || pollKey !== this.lastRunsPollKey;
    return { shouldPoll, pollKey };
  }

  markRunsPolled(pollKey: string) {
    this.lastRunsPollKey = pollKey;
  }

  contextSignature(): string {
    return `${this.runScope}|${this.runCommandFilter}|${this.runArchiveFilter}|${this.conversationId}|${this.workspaceUris.join(",")}`;
  }

  async refreshRuns({
    fetchJson,
    overrideScope,
    overrideCmd,
    overrideArchived,
    overrideConversationId,
    overrideWorkspaceUris,
    force = false,
    onApply,
  }: {
    fetchJson: (url: string) => Promise<RunsListResponse>;
    overrideScope?: RunScope;
    overrideCmd?: string;
    overrideArchived?: ArchiveFilter;
    overrideConversationId?: string;
    overrideWorkspaceUris?: readonly string[];
    force?: boolean;
    onApply?: (result: {
      allList: RunSummary[];
      filteredList: RunSummary[];
      archivedCount: number;
      staleCount: number;
    }) => void;
  }): Promise<RefreshRunsResult> {
    const seq = ++this.runsReqSeq;
    const sc = overrideScope ?? this.runScope;
    const cmd = overrideCmd ?? this.runCommandFilter;
    const arch = overrideArchived ?? this.runArchiveFilter;
    const convId = overrideConversationId ?? this.conversationId;
    const uris = overrideWorkspaceUris ?? this.workspaceUris;

    const queryQs = buildRunsQueryString({
      scope: sc,
      command: cmd,
      conversationId: convId,
      workspaceUris: uris,
      archived: arch,
      force,
    });
    const scopeQs = buildRunsQueryString({
      scope: sc,
      command: "all",
      conversationId: convId,
      workspaceUris: uris,
      archived: arch,
      force,
    });

    try {
      const scopedReq = fetchJson(`/api/runs?${scopeQs}`);
      const [allRes, filteredRes] = await Promise.all([
        scopedReq,
        queryQs === scopeQs ? scopedReq : fetchJson(`/api/runs?${queryQs}`),
      ]);
      if (this.disposed || seq !== this.runsReqSeq) {
        return {
          applied: false,
          stale: true,
          seq,
          allList: [],
          filteredList: [],
          archivedCount: 0,
          staleCount: 0,
        };
      }
      const allList = allRes.runs || [];
      const filteredList = filteredRes.runs || [];
      const archivedCount = allRes.archivedCount ?? 0;
      const staleCount = allRes.staleCount ?? 0;
      onApply?.({ allList, filteredList, archivedCount, staleCount });
      return {
        applied: true,
        stale: false,
        seq,
        allList,
        filteredList,
        archivedCount,
        staleCount,
      };
    } catch (err) {
      if (this.disposed || seq !== this.runsReqSeq) {
        return {
          applied: false,
          stale: true,
          seq,
          allList: [],
          filteredList: [],
          archivedCount: 0,
          staleCount: 0,
        };
      }
      throw err;
    }
  }

  runPoll(
    force: boolean,
    task: (effectiveForce: boolean) => Promise<{ stop?: boolean } | void>,
    {
      isBlocked,
      onIdle,
    }: {
      isBlocked?: () => boolean;
      onIdle?: () => void;
    } = {},
  ): Promise<void> {
    if (this.disposed || isBlocked?.()) return Promise.resolve();
    if (this.pollInFlight) {
      if (force) {
        this.pendingForcePoll = true;
      }
      return this.#activePollPromise ?? Promise.resolve();
    }
    this.pollInFlight = true;
    const runPromise = (async () => {
      let currentForce = force;
      let stopped = false;
      try {
        while (!this.disposed && !isBlocked?.()) {
          const res = await task(currentForce);
          if (res?.stop || this.disposed || isBlocked?.()) {
            stopped = true;
            this.pendingForcePoll = false;
            break;
          }
          if (this.pendingForcePoll) {
            this.pendingForcePoll = false;
            currentForce = true;
            continue;
          }
          break;
        }
      } finally {
        this.pollInFlight = false;
        this.#activePollPromise = null;
        if (!stopped && !this.disposed && !isBlocked?.()) {
          onIdle?.();
        }
      }
    })();
    this.#activePollPromise = runPromise;
    return runPromise;
  }
}
