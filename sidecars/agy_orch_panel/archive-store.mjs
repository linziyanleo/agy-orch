import fs from "node:fs";
import path from "node:path";

import { writeJsonAtomic } from "../../scripts/install.mjs";
import { ensureDir, getStateDir } from "../../skills/agy-orch/scripts/runtime/paths.ts";

function emptyState() {
  return { version: 1, runs: {}, threads: {} };
}

function normalizeMap(obj) {
  const out = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof k === "string" && k.length > 0 && k.length <= 160 && typeof v === "string" && v.length > 0) {
      out[k] = v;
    }
  }
  return out;
}

export class ArchiveStore {
  #cachedPath = "";
  #cachedMtime = -1;
  #state = emptyState();
  #rev = 0;

  #filePath() {
    return path.join(getStateDir(), "panel-archive.json");
  }

  #load() {
    const file = this.#filePath();
    if (file !== this.#cachedPath) {
      this.#cachedPath = file;
      this.#cachedMtime = -1;
      this.#state = emptyState();
    }
    try {
      const stat = fs.statSync(file);
      if (stat.mtimeMs === this.#cachedMtime) return this.#state;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      this.#state = {
        version: 1,
        runs: normalizeMap(parsed?.runs),
        threads: normalizeMap(parsed?.threads),
      };
      this.#cachedMtime = stat.mtimeMs;
    } catch {
      this.#state = emptyState();
      this.#cachedMtime = -1;
    }
    return this.#state;
  }

  #save(nextState) {
    const file = this.#filePath();
    ensureDir(path.dirname(file));
    writeJsonAtomic(file, nextState);
    try {
      this.#cachedMtime = fs.statSync(file).mtimeMs;
    } catch {
      this.#cachedMtime = -1;
    }
    this.#cachedPath = file;
    this.#state = nextState;
    this.#rev += 1;
  }

  getVersion() {
    this.#load();
    return `${this.#rev}:${this.#cachedMtime}`;
  }

  getRunArchivedAt(runId) {
    if (!runId) return null;
    return this.#load().runs[runId] ?? null;
  }

  isRunArchived(runId) {
    return Boolean(this.getRunArchivedAt(runId));
  }

  setRunArchived(runId, archived) {
    const state = this.#load();
    const runs = { ...state.runs };
    const now = new Date().toISOString();
    if (archived) {
      runs[runId] = runs[runId] || now;
    } else {
      delete runs[runId];
    }
    this.#save({ ...state, runs });
    return { archived: Boolean(archived), archivedAt: runs[runId] ?? null };
  }

  setRunsArchived(runIds, archived) {
    const list = Array.isArray(runIds) ? runIds.filter((id) => typeof id === "string" && id.length > 0) : [];
    if (list.length === 0) return { changed: 0, archivedAt: null };
    const state = this.#load();
    const runs = { ...state.runs };
    const now = new Date().toISOString();
    let changed = 0;
    for (const id of list) {
      if (archived) {
        if (!runs[id]) {
          runs[id] = now;
          changed += 1;
        }
      } else if (runs[id]) {
        delete runs[id];
        changed += 1;
      }
    }
    if (changed > 0) {
      this.#save({ ...state, runs });
    }
    return { changed, archivedAt: archived ? now : null };
  }

  getThreadArchivedAt(threadId) {
    if (!threadId) return null;
    return this.#load().threads[threadId] ?? null;
  }

  isThreadArchived(threadId) {
    return Boolean(this.getThreadArchivedAt(threadId));
  }

  setThreadArchived(threadId, archived) {
    const state = this.#load();
    const threads = { ...state.threads };
    const now = new Date().toISOString();
    if (archived) {
      threads[threadId] = threads[threadId] || now;
    } else {
      delete threads[threadId];
    }
    this.#save({ ...state, threads });
    return { archived: Boolean(archived), archivedAt: threads[threadId] ?? null };
  }
}
