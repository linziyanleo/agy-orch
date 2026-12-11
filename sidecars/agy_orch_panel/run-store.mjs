/**
 * Phase 1: Cached reader & action adapter for agy-orch runs, JSONL events, diffs, and dispositions.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

import { discoverBackends } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { reportSources } from "../../skills/agy-orch/scripts/runtime/report-sources.ts";
import { resolveAcpLaunch } from "./acp-client.mjs";
import { ArchiveStore } from "./archive-store.mjs";
import { getParentActivityCursor, readLocalText, readParentActivity } from "./parent-activity.mjs";
import { MAX_EVENT_LINE_BYTES, readRunEventPage } from "./run-event-page.mjs";
import {
  computeFindingCounts,
  readStderrTail,
} from "../../skills/agy-orch/scripts/runtime/disclosure.ts";
import { canonicalizeCwd, getRunsDir } from "../../skills/agy-orch/scripts/runtime/paths.ts";
import { cancelRun, disposeRun } from "../../skills/agy-orch/scripts/runtime/runner.ts";
import { getUnresolvedBlockingFindings } from "../../skills/agy-orch/scripts/runtime/schema-validate.ts";
import {
  getRunFilePath,
  loadRun,
  loadRunPacket,
  loadTask,
  refreshRunFreshness,
  saveRun,
} from "../../skills/agy-orch/scripts/runtime/store.ts";
import {
  asObject,
  asText,
  compactText,
  formatSwarmPost,
  inspectRunActivity,
  summarizeEvent,
} from "../../skills/agy-orch/scripts/runtime/swarm.ts";

const execFileAsync = promisify(execFile);

const MAX_CACHED_EVENTS = 1500;
const MAX_DIFF_CHARS = 120_000;
const SCAN_THROTTLE_MS = 250;
const PARENT_CURSOR_THROTTLE_MS = 1000;

export function normalizeWorkspaceUris(raw) {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string" && raw.trim()
      ? raw.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
  const roots = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== "string" || !item.trim()) continue;
    let fsPath = item.trim();
    if (fsPath.startsWith("file://")) {
      try {
        fsPath = fileURLToPath(fsPath);
      } catch {
        continue;
      }
    }
    if (!path.isAbsolute(fsPath)) continue;
    const canon = canonicalizeCwd(fsPath);
    if (!seen.has(canon)) {
      seen.add(canon);
      roots.push(canon);
    }
  }
  return roots;
}

function isWithinDir(rootDir, targetDir) {
  if (!rootDir || !targetDir) return false;
  const rel = path.relative(rootDir, targetDir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function resolveMatchSource(run, conversationId, workspaceRoots, projectId) {
  if (conversationId && run.conversation_id === conversationId) return "conversation";
  if (projectId && run.project_id) {
    return run.project_id === projectId ? "project" : "global";
  }
  if (workspaceRoots.length > 0) {
    const runCwd = canonicalizeCwd(run.cwd);
    const effCwd = canonicalizeCwd(run.effective_cwd);
    for (const root of workspaceRoots) {
      if (isWithinDir(root, runCwd) || isWithinDir(root, effCwd)) {
        return "workspace";
      }
    }
  }
  return "global";
}

function takeoverState(run) {
  if (run?.backend !== "codex" || !run.backend_session_id || run.execution_status === "running") return "unavailable";
  return fs.statSync(run.effective_cwd, { throwIfNoEntry: false })?.isDirectory() ? "ready" : "missing_directory";
}

function normalizeJsonlEvent(event, seq) {
  const type = asText(event.type) ?? "event";
  const item = asObject(event.item);
  const rawItemType = asText(item?.type);
  const summary = compactText(summarizeEvent(event, item), 220);

  let itemType = "system";
  if (rawItemType === "reasoning") itemType = "reasoning";
  else if (rawItemType === "command_execution") itemType = "command_execution";
  else if (rawItemType === "file_change") itemType = "file_change";
  else if (rawItemType === "mcp_tool_call") itemType = "mcp_tool_call";
  else if (rawItemType === "agent_message") itemType = "agent_message";
  else if (rawItemType === "web_search") itemType = "web_search";
  else if (rawItemType === "error" || type === "error" || type === "turn.failed") itemType = "error";

  let status = "completed";
  if (type === "item.started" || type === "turn.started" || item?.status === "in_progress") {
    status = "running";
  } else if (
    itemType === "error" ||
    item?.status === "failed" ||
    (typeof item?.exit_code === "number" && item.exit_code !== 0)
  ) {
    status = "failed";
  }

  const normalized = {
    seq,
    timestamp: asText(event.timestamp) ?? asText(event.at) ?? null,
    eventType: type,
    itemType,
    status,
    title: summary,
    summary,
    durationMs: typeof item?.duration_ms === "number" ? item.duration_ms : null,
  };

  if (itemType === "command_execution" && item) {
    const output =
      typeof item.aggregated_output === "string"
        ? item.aggregated_output
        : typeof item.output === "string"
          ? item.output
          : "";
    const lines = output ? output.split("\n") : [];
    const tailLines = lines.slice(-60);
    normalized.command = {
      cmd: asText(item.command) ?? "",
      exitCode: typeof item.exit_code === "number" ? item.exit_code : null,
      outputTail: tailLines.join("\n").slice(-16_000),
      outputLineCount: lines.length,
    };
    normalized.title = normalized.command.cmd || "Command execution";
  } else if (itemType === "file_change" && item) {
    const changes = Array.isArray(item.changes) ? item.changes : [];
    normalized.fileChanges = changes
      .map((c) => asObject(c))
      .filter(Boolean)
      .map((c) => ({
        path: asText(c.path) ?? "unknown",
        kind:
          c.kind === "add" || c.kind === "added"
            ? "added"
            : c.kind === "delete" || c.kind === "deleted"
              ? "deleted"
              : "modified",
      }));
  } else if (itemType === "mcp_tool_call" && item) {
    normalized.mcpCall = {
      server: asText(item.server) ?? "",
      tool: asText(item.tool) ?? "",
      argsPreview: item.arguments !== undefined ? compactText(JSON.stringify(item.arguments), 400) : undefined,
      resultPreview: item.result !== undefined ? compactText(JSON.stringify(item.result), 400) : undefined,
    };
  } else if (itemType === "agent_message" && item) {
    normalized.text = typeof item.text === "string" ? item.text.slice(0, 24_000) : "";
  } else if (itemType === "reasoning") {
    return normalized;
  } else if (itemType === "error") {
    normalized.text =
      asText(item?.message) ??
      asText(event.message) ??
      asText(asObject(event.error)?.message) ??
      asText(event.error) ??
      summary;
  } else if (typeof event.text === "string" || typeof event.result === "string") {
    normalized.text = String(event.text ?? event.result).slice(0, 12_000);
  }

  return normalized;
}

function taskDescription(run) {
  if (run.command !== "dispatch") {
    const packet = loadRunPacket(run.run_id) || loadTask(run.task_id)?.latest_packet;
    return {
      goalTitle: compactText(packet?.goal || packet?.original_request || run.task_id, 120),
      taskScope: compactText(packet?.scope?.allowed_paths?.join(", ") || "", 160),
    };
  }
  const file = path.join(canonicalizeCwd(getRunsDir()), run.run_id + ".prompt.txt");
  const prompt = readLocalText(file, 16 * 1024, true)?.trim() || "";
  const firstLine = prompt.split("\n", 1)[0].trim();
  // Explicit task IDs remain stable when workers share the same preamble.
  const named = run.conversation_id && !/^task-\d{4}-\d\d-\d\dT/.test(run.task_id);
  const explicitTitle = prompt.match(/^\s*(?:title|task name|任务名(?:称)?|标题)\s*[:：]\s*(.+)$/im)?.[1];
  const goalTitle = compactText(explicitTitle || (named && run.task_id) || firstLine || run.task_id, 120);
  const scope = prompt.match(/^\s*(?:scope|coverage|范围|任务范围)\s*[:：]\s*(.+)$/im)?.[1]
    || prompt.match(/[（(]((?:覆盖|涵盖|covers?\b)[^，,；;）)\n]{2,140})/i)?.[1]
    || (named && firstLine.split(/[。，；]/u).map(part => part.trim()).filter(Boolean).at(-1));
  return { goalTitle, taskScope: scope && scope !== goalTitle ? compactText(scope, 160) : "" };
}

function buildReviewFindingsVM(run) {
  if (!run.parsed_output || !("findings" in run.parsed_output)) return [];
  const findings = run.parsed_output.findings || [];
  const dispById = new Map();
  for (const d of run.dispositions || []) {
    dispById.set(d.finding_id, d);
  }
  const unresolvedSet = new Set(getUnresolvedBlockingFindings(findings, run.dispositions || []));
  return findings.map((f) => {
    const disp = dispById.get(f.id) ?? null;
    return {
      id: f.id,
      category: f.category,
      blocking: Boolean(f.blocking),
      unresolvedBlocking: unresolvedSet.has(f),
      title: f.title,
      evidence: f.evidence,
      trigger: f.trigger,
      impact: f.impact,
      minimalFix: f.minimal_fix,
      files: Array.isArray(f.files) ? f.files : [],
      ...(f.insufficient_evidence ? { insufficientEvidence: true } : {}),
      ...(f.missing_fields?.length ? { missingFields: f.missing_fields } : {}),
      history: (run.disposition_history ?? (disp ? [disp] : [])).filter(d => d.finding_id === f.id).map(d => ({
        action: d.action, reason: d.reason, counterEvidence: d.counter_evidence, accepted: d.accepted,
        note: d.note, blockingAfter: d.blocking_after, recordedAt: d.recorded_at ?? null,
      })),
      disposition: disp
        ? {
            action: disp.action,
            reason: disp.reason,
            counterEvidence: disp.counter_evidence,
            accepted: disp.accepted,
            blockingAfter: disp.blocking_after,
            note: disp.note,
          }
        : null,
    };
  });
}

function parseNumstatMap(raw) {
  const map = new Map();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const add = parts[0] === "-" ? null : Number(parts[0]);
    const del = parts[1] === "-" ? null : Number(parts[1]);
    const file = parts.slice(2).join("\t").trim();
    map.set(file, {
      additions: Number.isFinite(add) ? add : null,
      deletions: Number.isFinite(del) ? del : null,
    });
  }
  return map;
}

async function getGitDiffStats(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return { statusMap: new Map(), numstatMap: new Map() };
  try {
    const [statusOut, diffOut] = await Promise.all([
      execFileAsync("git", ["status", "--porcelain=v1", "-uall"], {
        cwd,
        timeout: 4000,
        maxBuffer: 2 * 1024 * 1024,
      }).catch(() => ({ stdout: "" })),
      execFileAsync("git", ["diff", "--numstat", "HEAD"], {
        cwd,
        timeout: 4000,
        maxBuffer: 2 * 1024 * 1024,
      }).catch(() =>
        execFileAsync("git", ["diff", "--numstat"], {
          cwd,
          timeout: 4000,
          maxBuffer: 2 * 1024 * 1024,
        }).catch(() => ({ stdout: "" }))
      ),
    ]);
    const statusMap = new Map();
    for (const line of String(statusOut.stdout || "").split("\n")) {
      if (line.length < 4) continue;
      const xy = line.slice(0, 2).trim() || "M";
      const file = line.slice(3).trim();
      statusMap.set(file, xy);
    }
    const numstatMap = parseNumstatMap(String(diffOut.stdout || ""));
    return { statusMap, numstatMap };
  } catch {
    return { statusMap: new Map(), numstatMap: new Map() };
  }
}

export class RunStore {
  #runFileCache = new Map(); // filename -> { dev, ino, mtimeMs, size, record }
  #descriptionCache = new WeakMap(); // keyed by the cached run record
  #eventLogCache = new Map(); // runId -> { path, dev, ino, offset, remainder: Buffer, seq, items: [], truncated }
  #parentCursorCache = new Map(); // conversationId -> { at, cursor }
  #lastScanAt = 0;
  #cachedRuns = [];
  #changeListeners = new Set();
  #archiveStore;
  #lastProjectLookup;

  #getParentCursor(conversationId, force = false) {
    if (!conversationId) return "";
    const now = Date.now();
    const cached = this.#parentCursorCache.get(conversationId);
    if (!force && cached && now - cached.at < PARENT_CURSOR_THROTTLE_MS) {
      return cached.cursor;
    }
    const cursor = getParentActivityCursor(conversationId);
    this.#parentCursorCache.set(conversationId, { at: now, cursor });
    return cursor;
  }

  #lookupHostContext(conversationId, roots, force = false) {
    const dataDir = process.env.ANTIGRAVITY_APP_DATA_DIR;
    if (!dataDir || (!conversationId && !roots.length)) return null;
    const key = JSON.stringify([dataDir, conversationId, roots]);
    if (!force && this.#lastProjectLookup?.key === key && this.#lastProjectLookup.expires > Date.now()) {
      return this.#lastProjectLookup.context;
    }
    const context = { projectId: "", title: "", workspaceRoots: [], conversations: new Set() };
    let db;
    let failed = false;
    let matchedConversationRow = false;
    const dbPath = path.join(dataDir, "conversation_summaries.db");
    try {
      if (fs.existsSync(dbPath)) {
        db = new DatabaseSync(dbPath, { readOnly: true });
        if (conversationId) {
          const row = db.prepare("SELECT project_id, workspace_uris, title FROM conversation_summaries WHERE conversation_id = ?").get(conversationId);
          if (row) {
            matchedConversationRow = true;
            context.projectId = row.project_id || "";
            context.title = row.title || "";
            if (row.workspace_uris) {
              try {
                context.workspaceRoots = normalizeWorkspaceUris(JSON.parse(row.workspace_uris));
              } catch {
                // ignore malformed workspace_uris JSON
              }
            }
          }
        }
        const effectiveRoots = roots.length ? roots : context.workspaceRoots;
        if (effectiveRoots.length) {
          const rows = db.prepare(`
            SELECT conversation_id FROM conversation_summaries
            WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(workspace_uris) THEN workspace_uris ELSE '[]' END) AS ws
              WHERE ws.value IN (SELECT value FROM json_each(?)))
          `).all(JSON.stringify(effectiveRoots.map((root) => pathToFileURL(root).href)));
          for (const row of rows) {
            if (row?.conversation_id) context.conversations.add(row.conversation_id);
          }
        }
      }
    } catch {
      failed = true;
      // Older hosts can omit the local index. Path matches remain available.
    } finally {
      db?.close();
    }
    const hasMeaningfulContext = Boolean(
      context.projectId ||
      context.title ||
      context.workspaceRoots.length > 0 ||
      context.conversations.size > 0
    );
    if (!failed && hasMeaningfulContext && (!conversationId || matchedConversationRow)) {
      this.#lastProjectLookup = { key, context, expires: Date.now() + 30_000 };
    } else if (this.#lastProjectLookup?.key === key) {
      this.#lastProjectLookup = null;
    }
    return context;
  }

  constructor({ archiveStore } = {}) {
    this.#archiveStore = archiveStore || new ArchiveStore();
  }

  onChange(fn) {
    this.#changeListeners.add(fn);
    return () => this.#changeListeners.delete(fn);
  }

  #notifyChange() {
    for (const fn of this.#changeListeners) {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    }
  }

  #scanAllRuns(force = false) {
    const now = Date.now();
    if (!force && now - this.#lastScanAt < SCAN_THROTTLE_MS && this.#cachedRuns.length > 0) {
      return this.#cachedRuns;
    }
    this.#lastScanAt = now;
    const runsDir = getRunsDir();
    if (!fs.existsSync(runsDir)) {
      this.#cachedRuns = [];
      return [];
    }

    let entries;
    try {
      entries = fs.readdirSync(runsDir, { withFileTypes: true });
    } catch {
      return this.#cachedRuns;
    }

    const activeFiles = new Set();
    const records = [];

    for (const entry of entries) {
      if (
        !entry.isFile() ||
        !entry.name.endsWith(".json") ||
        entry.name.endsWith(".last.json") ||
        entry.name.endsWith(".worker.json") ||
        entry.name.endsWith(".packet.json")
      ) {
        continue;
      }
      const fullPath = path.join(runsDir, entry.name);
      let st;
      try {
        st = fs.lstatSync(fullPath);
        if (!st.isFile() || st.isSymbolicLink()) continue;
      } catch {
        continue;
      }
      activeFiles.add(entry.name);
      const cached = this.#runFileCache.get(entry.name);
      if (
        cached &&
        cached.dev === st.dev &&
        cached.ino === st.ino &&
        cached.mtimeMs === st.mtimeMs &&
        cached.size === st.size
      ) {
        records.push(cached.record);
        continue;
      }
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
        if (!parsed || typeof parsed.run_id !== "string" || parsed.run_id + ".json" !== entry.name || typeof parsed.started_at !== "string") {
          continue;
        }
        this.#runFileCache.set(entry.name, {
          dev: st.dev,
          ino: st.ino,
          mtimeMs: st.mtimeMs,
          size: st.size,
          record: parsed,
        });
        records.push(parsed);
      } catch {
        if (cached) records.push(cached.record);
      }
    }

    for (const key of this.#runFileCache.keys()) {
      if (!activeFiles.has(key)) this.#runFileCache.delete(key);
    }

    records.sort((a, b) => b.started_at.localeCompare(a.started_at));
    this.#cachedRuns = records;
    return records;
  }

  #readRunEventsIncremental(run) {
    const runsDir = getRunsDir();
    const expectedPath = path.join(runsDir, `${run.run_id}.events.jsonl`);
    const targetPath =
      run.raw_events_path && path.resolve(run.raw_events_path) === path.resolve(expectedPath)
        ? expectedPath
        : expectedPath;

    let st;
    try {
      st = fs.lstatSync(targetPath);
      if (!st.isFile() || st.isSymbolicLink()) {
        return { cursor: 0, truncated: false, totalCount: 0, items: [] };
      }
    } catch {
      return { cursor: 0, truncated: false, totalCount: 0, items: [] };
    }

    let state = this.#eventLogCache.get(run.run_id);
    const needReset =
      !state ||
      state.path !== targetPath ||
      state.dev !== st.dev ||
      state.ino !== st.ino ||
      st.size < state.offset;

    if (needReset) {
      state = {
        path: targetPath,
        dev: st.dev,
        ino: st.ino,
        offset: 0,
        remainder: Buffer.alloc(0),
        seq: 0,
        totalCount: 0,
        items: [],
        truncated: false,
      };
      // Cold start on huge log: start from last 512 KiB
      const COLD_TAIL_BYTES = 512 * 1024;
      if (st.size > COLD_TAIL_BYTES) {
        state.offset = st.size - COLD_TAIL_BYTES;
        state.truncated = true;
      }
      this.#eventLogCache.set(run.run_id, state);
      if (this.#eventLogCache.size > 64) {
        this.#eventLogCache.delete(this.#eventLogCache.keys().next().value);
      }
    }

    if (st.size > state.offset) {
      const toRead = Math.min(st.size - state.offset, 1024 * 1024);
      const buf = Buffer.alloc(toRead);
      let bytesRead = 0;
      const fd = fs.openSync(targetPath, "r");
      try {
        bytesRead = fs.readSync(fd, buf, 0, toRead, state.offset);
      } finally {
        fs.closeSync(fd);
      }
      const chunk = buf.subarray(0, bytesRead);
      let combined = state.remainder.length > 0 ? Buffer.concat([state.remainder, chunk]) : chunk;

      // If we cold-jumped into middle of file, discard first partial line
      if (needReset && state.truncated) {
        const nl = combined.indexOf(0x0a);
        if (nl >= 0) {
          combined = combined.subarray(nl + 1);
        } else {
          combined = Buffer.alloc(0);
        }
      }

      let startIdx = 0;
      while (true) {
        const nl = combined.indexOf(0x0a, startIdx);
        if (nl === -1) break;
        const lineBuf = combined.subarray(startIdx, nl);
        startIdx = nl + 1;
        this.#ingestLine(state, lineBuf);
      }

      const leftover = combined.subarray(startIdx);
      if (leftover.length > MAX_EVENT_LINE_BYTES) {
        state.remainder = Buffer.alloc(0);
        state.seq += 1;
        state.totalCount += 1;
        state.items.push({
          seq: state.seq,
          timestamp: null,
          eventType: "truncated",
          itemType: "system",
          status: "completed",
          title: "Oversized JSONL event line skipped",
          summary: "Oversized JSONL event line skipped",
        });
      } else {
        state.remainder = Buffer.from(leftover);
      }
      state.offset += bytesRead;

      // If terminal run has a final complete JSON line without trailing LF
      if (run.execution_status !== "running" && state.offset >= st.size && state.remainder.length > 0) {
        const trimmed = state.remainder.toString("utf8").trim();
        if (trimmed) {
          try {
            const parsed = JSON.parse(trimmed);
            if (asObject(parsed)) {
              state.seq += 1;
              state.totalCount += 1;
              state.items.push(normalizeJsonlEvent(parsed, state.seq));
              state.remainder = Buffer.alloc(0);
            }
          } catch {
            // keep as partial
          }
        }
      }

      if (state.items.length > MAX_CACHED_EVENTS) {
        state.items = state.items.slice(-MAX_CACHED_EVENTS);
        state.truncated = true;
      }
    }

    return {
      cursor: state.seq,
      truncated: state.truncated,
      totalCount: state.totalCount,
      items: state.items,
    };
  }

  #ingestLine(state, lineBuf) {
    if (lineBuf.length === 0) return;
    if (lineBuf.length > MAX_EVENT_LINE_BYTES) {
      state.seq += 1;
      state.totalCount += 1;
      state.items.push({
        seq: state.seq,
        timestamp: null,
        eventType: "truncated",
        itemType: "system",
        status: "completed",
        title: `Oversized event (${Math.round(lineBuf.length / 1024)} KiB) skipped`,
        summary: `Oversized event (${Math.round(lineBuf.length / 1024)} KiB) skipped`,
      });
      return;
    }
    const text = lineBuf.toString("utf8").trim();
    if (!text) return;
    try {
      const obj = JSON.parse(text);
      if (asObject(obj)) {
        state.seq += 1;
        state.totalCount += 1;
        state.items.push(normalizeJsonlEvent(obj, state.seq));
      }
    } catch {
      // ignore torn/non-JSON line
    }
  }

  getDetailRevision(runId, linkedThreadsByRunId, stat, takeover) {
    if (!/^[A-Za-z0-9._-]{3,128}$/.test(runId)) return null;
    stat ??= fs.statSync(getRunFilePath(runId), { throwIfNoEntry: false });
    if (!stat) return null;
    return [stat.dev, stat.ino, stat.size, stat.mtimeMs, this.#archiveStore.getRunArchivedAt(runId),
      linkedThreadsByRunId?.get(runId), takeover ?? takeoverState(loadRun(runId))].join(":");
  }

  #toListItem(run, matchSource, linkedThreadsByRunId, revision) {
    const findingCounts =
      run.parsed_output && "findings" in run.parsed_output
        ? computeFindingCounts(run.parsed_output, run.dispositions || [])
        : undefined;
    const liveActivity =
      run.execution_status === "running"
        ? inspectRunActivity(run.raw_events_path)
        : null;
    const takeover = takeoverState(run);
    const linkedThreadId = linkedThreadsByRunId?.get(run.run_id) ?? null;
    const archivedAt = this.#archiveStore.getRunArchivedAt(run.run_id);
    let description = this.#descriptionCache.get(run);
    if (!description) {
      description = taskDescription(run);
      this.#descriptionCache.set(run, description);
    }

    return {
      runId: run.run_id,
      detailRevision: revision ?? this.getDetailRevision(run.run_id, linkedThreadsByRunId, this.#runFileCache.get(`${run.run_id}.json`), takeover),
      taskId: run.task_id,
      conversationId: run.conversation_id ?? null,
      projectId: run.project_id ?? null,
      matchSource,
      archived: Boolean(archivedAt),
      archivedAt,
      command: run.command,
      role: run.role,
      backend: run.backend,
      model: run.model,
      effort: run.effort,
      sandbox: run.sandbox,
      round: run.round,
      maxRounds: run.max_rounds,
      ...description,
      cwd: run.cwd,
      effectiveCwd: run.effective_cwd,
      worktreePath: run.worktree_path,
      executionStatus: run.execution_status,
      acceptanceStatus: run.acceptance_status,
      freshnessStatus: run.freshness_status,
      boundaryViolation: run.boundary_violation,
      verdictValid: run.verdict_valid,
      backendSessionId: run.backend_session_id,
      canTakeover: takeover === "ready",
      takeoverBlockedReason: takeover === "missing_directory" ? takeover : null,
      linkedThreadId,
      changedFilesCount: Array.isArray(run.changed_files) ? run.changed_files.length : 0,
      ...(findingCounts
        ? {
            findingCounts: {
              total: findingCounts.total,
              blocking: findingCounts.blocking,
              unresolvedBlocking: findingCounts.unresolved_blocking,
            },
          }
        : {}),
      liveActivity: liveActivity
        ? {
            eventCount: liveActivity.event_count,
            lastItemType: liveActivity.last_item_type,
            summary: liveActivity.summary,
            updatedAt: liveActivity.updated_at,
          }
        : null,
      startedAt: run.started_at,
      endedAt: run.ended_at,
    };
  }

  listRuns({
    scope = "workspace",
    conversationId = "",
    projectId = "",
    workspaceUris = [],
    command = "",
    status = "",
    archived = "active",
    limit = 50,
    linkedThreadsByRunId = null,
    force = false,
  } = {}) {
    let all = this.#scanAllRuns(force);
    if (
      !force &&
      scope === "conversation" &&
      conversationId &&
      !all.some((run) => run.conversation_id === conversationId)
    ) {
      all = this.#scanAllRuns(true);
    }
    const roots = normalizeWorkspaceUris(workspaceUris);
    const { currentProject, effectiveRoots, hostContext } = this.#scopeContext(
      conversationId,
      roots,
      projectId,
      { force, allRuns: all },
    );
    const maxItems = Math.max(1, Math.min(200, Number(limit) || 50));
    const archiveMode = archived === "archived" || archived === "all" ? archived : "active";

    const matched = [];
    let archivedCount = 0;
    let staleCount = 0;
    for (const run of all) {
      let matchSource = resolveMatchSource(run, conversationId, effectiveRoots, currentProject);
      if (matchSource === "global" && !run.project_id && run.conversation_id && hostContext?.conversations.has(run.conversation_id)) {
        matchSource = "workspace";
      }
      if (scope === "conversation" && matchSource !== "conversation") continue;
      if (scope === "unassigned" && (run.conversation_id || matchSource === "global")) continue;
      if (scope === "workspace" && (effectiveRoots.length || currentProject) && matchSource === "global") continue;
      if (command && command !== "all" && run.command !== command) continue;
      if (status && status !== "all" && run.execution_status !== status) continue;

      const isArchived = this.#archiveStore.isRunArchived(run.run_id);
      if (isArchived) {
        archivedCount += 1;
      } else if (
        run.freshness_status === "stale_by_code_change" ||
        run.freshness_status === "invalid_boundary"
      ) {
        staleCount += 1;
      }

      if (archiveMode === "active" && isArchived) continue;
      if (archiveMode === "archived" && !isArchived) continue;

      if (matched.length < maxItems) {
        matched.push(this.#toListItem(run, matchSource, linkedThreadsByRunId));
      }
    }

    // Counts are per logical task, independent of the list limit, filters and
    // archive view. A newer attempt supersedes the previous attempt's status.
    const parentIds = new Set(matched.map(run => run.conversationId).filter(Boolean));
    const progress = new Map();
    for (const run of all) {
      if (!parentIds.has(run.conversation_id)) continue;
      let group = progress.get(run.conversation_id);
      if (!group) {
        group = { tasks: new Set(), completed: 0 };
        progress.set(run.conversation_id, group);
      }
      if (group.tasks.has(run.task_id)) continue;
      group.tasks.add(run.task_id);
      if (run.execution_status === "completed") group.completed++;
    }
    for (const item of matched) {
      const group = progress.get(item.conversationId);
      if (group) item.groupProgress = { completed: group.completed, total: group.tasks.size };
      if (item.conversationId) {
        item.parentReportCursor = this.#getParentCursor(item.conversationId, force);
      }
    }

    const digestInput = [
      this.#archiveStore.getVersion(),
      ...matched.map(
        (r) =>
          `${r.runId}:${r.archived ? 1 : 0}:${r.executionStatus}:${r.acceptanceStatus}:${r.freshnessStatus}:${r.findingCounts?.unresolvedBlocking ?? 0}:${r.liveActivity?.eventCount ?? 0}:${r.linkedThreadId ?? ""}:${r.groupProgress?.completed}/${r.groupProgress?.total}:${r.parentReportCursor ?? ""}`
      ),
    ].join("|");
    const cursor = crypto.createHash("sha256").update(digestInput).digest("hex").slice(0, 16);

    return { runs: matched, archivedCount, staleCount, cursor };
  }

  getParentActivity(runId, reportName = null) {
    const run = this.#scanAllRuns().find(record => record.run_id === runId);
    if (!run?.conversation_id) return null;
    const activity = readParentActivity(run.conversation_id, reportName);
    if (activity && !reportName) {
      const title = this.#lookupHostContext(run.conversation_id, [])?.title;
      if (title) activity.title = title;
    }
    return activity;
  }

  getStateCursor(linkedThreadsByRunId = null, options = {}) {
    const {
      conversationId = "",
      projectId = "",
      workspaceUris = [],
      force = false,
    } = options && typeof options === "object" ? options : {};
    const all = this.#scanAllRuns(force);
    const parts = [String(this.#archiveStore.getVersion())];
    const parentIds = [];
    const seenParents = new Set();
    for (let i = 0; i < all.length; i++) {
      const run = all[i];
      const cached = this.#runFileCache.get(`${run.run_id}.json`);
      const runningAt =
        run.execution_status === "running"
          ? (inspectRunActivity(run.raw_events_path)?.updated_at ?? "")
          : "";
      parts.push(
        `${run.run_id}:${cached?.mtimeMs ?? 0}:${cached?.size ?? 0}:${linkedThreadsByRunId?.get(run.run_id) ?? ""}:${runningAt}`,
      );
      if (i < 50 && run.conversation_id && parentIds.length < 15 && !seenParents.has(run.conversation_id)) {
        seenParents.add(run.conversation_id);
        parentIds.push(run.conversation_id);
      }
    }
    for (const convId of parentIds) {
      parts.push(`parent:${convId}:${this.#getParentCursor(convId, force)}`);
    }
    const roots = normalizeWorkspaceUris(workspaceUris);
    if (conversationId || roots.length > 0 || projectId) {
      const { currentProject, effectiveRoots, hostContext } = this.#scopeContext(
        conversationId,
        roots,
        projectId,
        { force, allRuns: all },
      );
      const convList = hostContext?.conversations ? [...hostContext.conversations].sort() : [];
      parts.push(
        `scope:${conversationId}:${currentProject || ""}:${effectiveRoots.join(",")}:${convList.join(",")}`,
      );
    }
    return crypto.createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);
  }

  #scopeContext(conversationId, roots, projectId, { force = false, allRuns = null } = {}) {
    const runs = allRuns ?? this.#scanAllRuns(force);
    const runProject = projectId || (conversationId && runs.find(
      (run) => run.conversation_id === conversationId && run.project_id
    )?.project_id);
    const hostContext = this.#lookupHostContext(conversationId, roots, force);
    return {
      currentProject: runProject || hostContext?.projectId || "",
      effectiveRoots: roots.length ? roots : (hostContext?.workspaceRoots || []),
      hostContext,
    };
  }

  setRunArchived(runId, archived) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) {
      return { ok: false, status: 400, error: "Invalid runId" };
    }
    const run = loadRun(runId);
    if (!run) {
      return { ok: false, status: 404, error: `Run '${runId}' not found` };
    }
    const res = this.#archiveStore.setRunArchived(runId, Boolean(archived));
    this.#notifyChange();
    return { ok: true, runId, ...res };
  }

  cleanStaleReviews({
    scope = "workspace",
    conversationId = "",
    projectId = "",
    workspaceUris = [],
    linkedThreadsByRunId = null,
  } = {}) {
    const { runs } = this.listRuns({
      scope,
      conversationId,
      projectId,
      workspaceUris,
      archived: "active",
      limit: 200,
      linkedThreadsByRunId,
      force: true,
    });
    const staleIds = runs
      .filter((r) => r.freshnessStatus === "stale_by_code_change" || r.freshnessStatus === "invalid_boundary")
      .map((r) => r.runId);
    const { changed } = this.#archiveStore.setRunsArchived(staleIds, true);
    if (changed > 0) this.#notifyChange();
    return { ok: true, cleanedCount: staleIds.length, cleanedRunIds: staleIds };
  }

  getSummaryCounts({ conversationId = "", projectId = "", workspaceUris = [], linkedThreadsByRunId = null, force = false } = {}) {
    const { runs, cursor } = this.listRuns({
      scope: conversationId ? "conversation" : "workspace",
      conversationId,
      projectId,
      workspaceUris,
      limit: 100,
      linkedThreadsByRunId,
      force,
    });
    let runningSkillRunsCount = 0;
    let unresolvedBlockingFindingsCount = 0;
    let staleReviewsCount = 0;
    for (const r of runs) {
      if (r.executionStatus === "running") runningSkillRunsCount += 1;
      if (r.findingCounts?.unresolvedBlocking) {
        unresolvedBlockingFindingsCount += r.findingCounts.unresolvedBlocking;
      }
      if (r.freshnessStatus === "stale_by_code_change" || r.freshnessStatus === "invalid_boundary") {
        staleReviewsCount += 1;
      }
    }
    return {
      runningSkillRunsCount,
      unresolvedBlockingFindingsCount,
      staleReviewsCount,
      runsCursor: cursor,
    };
  }

  async getRunDetail(
    runId,
    {
      afterEventSeq = 0,
      eventsLimit = 200,
      includeEvents = true,
      includeStderr = true,
      conversationId = "",
      projectId = "",
      workspaceUris = [],
      linkedThreadsByRunId = null,
    } = {}
  ) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) return null;
    const stat = fs.statSync(getRunFilePath(runId), { throwIfNoEntry: false });
    if (!stat) return null;
    const run = loadRun(runId);
    if (!run) return null;

    const roots = normalizeWorkspaceUris(workspaceUris);
    const { currentProject, effectiveRoots, hostContext } = this.#scopeContext(conversationId, roots, projectId);
    let matchSource = resolveMatchSource(run, conversationId, effectiveRoots, currentProject);
    if (matchSource === "global" && !run.project_id && run.conversation_id && hostContext?.conversations.has(run.conversation_id)) {
      matchSource = "workspace";
    }
    const listItem = this.#toListItem(run, matchSource, linkedThreadsByRunId,
      this.getDetailRevision(runId, linkedThreadsByRunId, stat, takeoverState(run)));

    let events;
    if (includeEvents) {
      const eventStream = this.#readRunEventsIncremental(run);
      const afterSeqNum = Math.max(0, Number(afterEventSeq) || 0);
      const limitNum = Math.max(1, Math.min(500, Number(eventsLimit) || 200));
      const items = afterSeqNum > 0
        ? eventStream.items.filter((e) => e.seq > afterSeqNum).slice(-limitNum)
        : eventStream.items.slice(-limitNum);
      events = { ...eventStream, items };
    }

    const { statusMap, numstatMap } = await getGitDiffStats(run.changed_files?.length ? run.effective_cwd : null);
    const violationsSet = new Set(run.boundary_violations || []);
    const changedFiles = (run.changed_files || []).map((filePath) => {
      const stat = numstatMap.get(filePath);
      return {
        path: filePath,
        status: statusMap.get(filePath) ?? "M",
        additions: stat?.additions ?? null,
        deletions: stat?.deletions ?? null,
        inScope: !violationsSet.has(filePath),
      };
    });

    let parsedOutput = null;
    if (run.parsed_output) {
      if ("findings" in run.parsed_output && Array.isArray(run.parsed_output.findings)) {
        parsedOutput = {
          kind: "review",
          verdict: run.parsed_output.verdict,
          summary: run.parsed_output.summary,
          findings: buildReviewFindingsVM(run),
        };
      } else if ("modified_files" in run.parsed_output && Array.isArray(run.parsed_output.modified_files)) {
        parsedOutput = {
          kind: "delegate",
          status: run.parsed_output.status,
          summary: run.parsed_output.summary,
          modifiedFiles: run.parsed_output.modified_files || [],
          testsRun: run.parsed_output.tests_run || [],
          openIssues: run.parsed_output.open_issues || [],
        };
      } else if ("text" in run.parsed_output && typeof run.parsed_output.text === "string") {
        const sources = reportSources(run);
        parsedOutput = {
          kind: "dispatch",
          text: run.parsed_output.text,
          ...(sources && { sources: { commit: sources.commit, links: sources.links } }),
        };
      } else {
        parsedOutput = {
          kind: "custom",
          data: run.parsed_output,
        };
      }
    }

    const stderrTail = includeStderr
      ? (() => {
          const tail = readStderrTail(run.stderr_path, 80);
          return {
            lineCount: tail.line_count,
            lines: tail.lines,
            truncated: tail.truncated,
          };
        })()
      : undefined;

    return {
      ...listItem,
      failureKind: run.failure_kind,
      failureMessage: run.failure_message,
      resumedFromSessionId: run.resumed_from_session_id,
      preFingerprint: {
        digest: run.pre_fingerprint?.digest ?? "",
        head: run.pre_fingerprint?.head ?? "",
        isGit: Boolean(run.pre_fingerprint?.is_git),
        computedAt: run.pre_fingerprint?.computed_at ?? "",
      },
      postFingerprint: run.post_fingerprint
        ? {
            digest: run.post_fingerprint.digest,
            head: run.post_fingerprint.head,
            isGit: Boolean(run.post_fingerprint.is_git),
            computedAt: run.post_fingerprint.computed_at,
          }
        : null,
      boundaryViolations: run.boundary_violations || [],
      changedFiles,
      parsedOutput,
      resultSources: {
        record: getRunFilePath(runId),
        lastMessage: run.last_message_path || null,
        events: path.join(getRunsDir(), `${runId}.events.jsonl`),
      },
      ...(events ? { events } : {}),
      ...(stderrTail ? { stderrTail } : {}),
    };
  }

  async getCitedSource(runId, target) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) return null;
    const run = loadRun(runId);
    if (!run) return null;
    const sources = reportSources(run);
    const link = sources?.links.find((s) => s.target === target);
    if (!link) return null;
    const repos = [run.effective_cwd, run.cwd];
    if (!sources.gitDir && run.conversation_id) {
      repos.push(...(this.#lookupHostContext(run.conversation_id, [])?.workspaceRoots || []));
    }
    const locations = sources.gitDir ? [["--git-dir", sources.gitDir]] : [];
    for (const repo of new Set(repos)) if (repo && fs.existsSync(repo)) locations.push(["-C", repo]);
    for (const location of locations) {
      try {
        const { stdout } = await execFileAsync("git", [...location, "cat-file", "blob", sources.commit + ":" + link.path], {
          maxBuffer: 8 * 1024 * 1024, timeout: 5000,
        });
        const allLines = stdout.split("\n");
        const endLine = Math.max(link.line, link.endLine || link.line);
        const firstLine = Math.max(1, link.line - 6);
        const lastLine = Math.min(allLines.length, Math.max(link.line + 6, Math.min(endLine + 4, link.line + 40)));
        const lines = allLines.slice(firstLine - 1, lastLine);
        return {
          commit: sources.commit,
          path: link.path,
          firstLine,
          highlightStart: link.line,
          highlightEnd: endLine,
          lines,
        };
      } catch {
        // Historical runs may point at a removed worktree. Try the host workspace.
      }
    }
    return null;
  }

  async getRunEventPage(runId, options = {}) {
    if (!/^[A-Za-z0-9._-]{3,128}$/.test(runId)) return null;
    const run = loadRun(runId);
    if (!run) return null;
    return readRunEventPage(path.join(getRunsDir(), `${runId}.events.jsonl`),
      run.execution_status === "running", options, normalizeJsonlEvent);
  }

  async getRunFileDiff(runId, relFile) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) {
      return { ok: false, status: 400, error: "Invalid runId" };
    }
    const run = loadRun(runId);
    if (!run) {
      return { ok: false, status: 404, error: `Run '${runId}' not found` };
    }
    if (!relFile || typeof relFile !== "string" || relFile.includes("\0")) {
      return { ok: false, status: 400, error: "Missing file parameter" };
    }
    const cwd = canonicalizeCwd(run.effective_cwd);
    const resolved = path.resolve(cwd, relFile);
    if (!isWithinDir(cwd, resolved)) {
      return { ok: false, status: 403, error: "File path escapes run workspace" };
    }

    let unifiedDiff = "";
    try {
      const { stdout } = await execFileAsync("git", ["diff", "HEAD", "--", relFile], {
        cwd,
        timeout: 6000,
        maxBuffer: 2 * 1024 * 1024,
      });
      unifiedDiff = String(stdout || "");
    } catch {
      try {
        const { stdout } = await execFileAsync("git", ["diff", "--", relFile], {
          cwd,
          timeout: 6000,
          maxBuffer: 2 * 1024 * 1024,
        });
        unifiedDiff = String(stdout || "");
      } catch {
        unifiedDiff = "";
      }
    }

    // Untracked file fallback: show as added lines
    if (!unifiedDiff.trim() && fs.existsSync(resolved)) {
      try {
        const st = fs.statSync(resolved);
        if (st.isFile() && st.size <= 256 * 1024) {
          const content = fs.readFileSync(resolved, "utf8");
          const lines = content.split("\n");
          unifiedDiff = [
            `--- /dev/null`,
            `+++ b/${relFile}`,
            `@@ -0,0 +1,${lines.length} @@`,
            ...lines.map((l) => `+${l}`),
          ].join("\n");
        }
      } catch {
        // ignore
      }
    }

    const truncated = unifiedDiff.length > MAX_DIFF_CHARS;
    return {
      ok: true,
      file: relFile,
      unifiedDiff: truncated ? `${unifiedDiff.slice(0, MAX_DIFF_CHARS)}\n... [diff truncated]` : unifiedDiff,
      truncated,
    };
  }

  async disposeRunById(runId, decisions, ctx = {}, mergeExisting = false) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) {
      return { ok: false, status: 400, error: "Invalid runId" };
    }
    if (!Array.isArray(decisions) || decisions.length === 0) {
      return { ok: false, status: 400, error: "decisions must be a non-empty array" };
    }
    const res = disposeRun({ run_id: runId, mergeExisting }, decisions);
    if (!res.ok) {
      return { ok: false, status: 400, error: res.error };
    }
    this.#scanAllRuns(true);
    this.#notifyChange();
    const detail = await this.getRunDetail(runId, ctx);
    return {
      ok: true,
      run: detail,
      unresolvedBlockingIds: res.unresolved_blocking_ids,
    };
  }

  async checkFreshnessById(runId, ctx = {}) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) {
      return { ok: false, status: 400, error: "Invalid runId" };
    }
    const run = loadRun(runId);
    if (!run) {
      return { ok: false, status: 404, error: `Run '${runId}' not found` };
    }
    refreshRunFreshness(run);
    saveRun(run);
    this.#scanAllRuns(true);
    this.#notifyChange();
    const detail = await this.getRunDetail(runId, ctx);
    return { ok: true, run: detail };
  }

  async cancelRunById(runId, ctx = {}) {
    if (!runId || !/^[A-Za-z0-9._-]{3,128}$/.test(runId)) {
      return { ok: false, status: 400, error: "Invalid runId" };
    }
    const res = await cancelRun(runId);
    if (!res.ok) {
      return { ok: false, status: 404, error: res.error };
    }
    this.#scanAllRuns(true);
    this.#notifyChange();
    const detail = await this.getRunDetail(runId, ctx);
    return {
      ok: true,
      run: detail,
      killResult: res.kill_result
        ? {
            dead: res.kill_result.dead,
            escalatedToSigkill: res.kill_result.escalated_to_sigkill,
          }
        : null,
    };
  }

  buildShareMarkdown(runId) {
    return this.buildSharePreview(runId)?.markdown ?? null;
  }

  buildSharePreview(runId) {
    const run = loadRun(runId);
    if (!run) return null;
    const payload = formatSwarmPost(run);
    const sections = [{key: "shareIntro", markdown: `[agy-orch · ${run.command}] ${payload.post}`}];
    const context = [
      `- **Run**: \`${run.run_id}\` (task \`${run.task_id}\`, backend \`${run.backend}\`${run.model ? ` · ${run.model}` : ""})`,
      `- **目录**: \`${run.effective_cwd}\``,
      `- **状态**: \`${run.execution_status}\` / 验收 \`${run.acceptance_status}\` / 新鲜度 \`${run.freshness_status}\``,
    ];
    sections.push({key: "shareContext", markdown: context.join("\n")});
    if (run.changed_files?.length) {
      sections.push({key: "shareFiles", markdown: `- **改动文件 (${run.changed_files.length})**: ${run.changed_files.slice(0, 12).map((f) => `\`${f}\``).join(", ")}`});
    }
    if (run.dispositions?.length) {
      const lines = ["**Findings 裁决记录**："];
      for (const d of run.dispositions) {
        lines.push(`- \`${d.finding_id}\` → **${d.action}**${d.reason ? `：${d.reason}` : ""}`);
      }
      sections.push({key: "shareDecisions", markdown: lines.join("\n")});
    }
    return {sections, markdown: sections.map(s=>s.markdown).join("\n\n")};
  }

  listBackends() {
    try {
      return discoverBackends().map((b) => {
        const acpLaunch = resolveAcpLaunch(b);
        return {
          name: b.name,
          displayName: b.display_name,
          available: b.available,
          canResume: Boolean(b.capabilities?.resume),
          acpAvailable: Boolean(acpLaunch),
          supportsComputerUse: Boolean(b.capabilities?.computer_use),
          supportsImage: Boolean(b.capabilities?.image),
        };
      });
    } catch {
      return [];
    }
  }
}
