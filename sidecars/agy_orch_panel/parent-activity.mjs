import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const METADATA_LIMIT = 64 * 1024;
const REPORT_LIMIT = 1024 * 1024;

// Paths are constructed from a trusted, canonical root. Reject symlinks at
// every level, including the session and the .system_generated directories.
function localStat(file) {
  try {
    if (fs.realpathSync(file) === file) return fs.lstatSync(file);
  } catch { /* Optional host metadata can disappear between refreshes. */ }
  return null;
}

function filesIn(dir) {
  if (!localStat(dir)?.isDirectory()) return [];
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name);
  } catch {
    return [];
  }
}

export function readLocalText(file, limit, prefixOnly = false) {
  const st = localStat(file);
  if (!st?.isFile() || (!prefixOnly && st.size > limit)) return null;
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const opened = fs.fstatSync(fd);
    if (opened.dev !== st.dev || opened.ino !== st.ino || (!prefixOnly && opened.size > limit)) return null;
    const bytes = Buffer.alloc(Math.min(opened.size, limit));
    const n = fs.readSync(fd, bytes, 0, bytes.length, 0);
    return bytes.toString("utf8", 0, n);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function metadata(file) {
  try { return JSON.parse(readLocalText(file, METADATA_LIMIT)); } catch { return null; }
}

function findSession(conversationId, home, appDataDir) {
  if (!UUID.test(conversationId)) return null;
  const effectiveAppDataDir = appDataDir ?? (home === undefined ? process.env.ANTIGRAVITY_APP_DATA_DIR : "");
  if (effectiveAppDataDir) {
    try {
      const base = fs.realpathSync(effectiveAppDataDir);
      const dir = path.join(base, "brain", conversationId);
      if (localStat(dir)?.isDirectory()) return dir;
    } catch { /* Fall back to standard ~/.gemini product directories. */ }
  }
  let root;
  try {
    root = fs.realpathSync(home ?? os.homedir());
  } catch {
    return null;
  }
  for (const product of ["antigravity-insiders", "antigravity", "antigravity-ide", "antigravity-cli"]) {
    const dir = path.join(root, ".gemini", product, "brain", conversationId);
    if (localStat(dir)?.isDirectory()) return dir;
  }
  return null;
}

function watcherTimeline(dir, parentId) {
  const system = path.join(dir, ".system_generated");
  const subagents = path.join(system, "subagents");
  const watchers = new Set();
  const timeline = [];
  for (const name of filesIn(subagents)) {
    const id = path.basename(name, ".json");
    if (!UUID.test(id) || name !== id + ".json") continue;
    const file = path.join(subagents, name);
    const agent = metadata(file);
    const role = agent?.subagentDescriptor?.role;
    if (agent?.conversationId !== id || typeof role !== "string" || !/\b(?:watcher|monitor)\b|监[视控]/iu.test(role)) continue;
    watchers.add(id);
    const birthtime = localStat(file)?.birthtimeMs;
    timeline.push({ kind: "watcherWaiting", timestamp: birthtime > 0 ? new Date(birthtime).toISOString() : null });
  }
  if (!watchers.size) return timeline;
  const messages = path.join(system, "messages");
  for (const name of filesIn(messages)) {
    if (!name.endsWith(".json") || !UUID.test(name.slice(0, -5))) continue;
    const message = metadata(path.join(messages, name));
    if (message?.recipient !== parentId || !watchers.has(message.sender) ||
        message.sourceMetadata?.contentKind !== "CONTENT_KIND_CONVERSATION" ||
        message.sourceMetadata?.tool?.toolCall?.name !== "send_message") continue;
    // Only project the handback event. Message bodies, tool arguments and
    // transcripts can contain private material and are never returned.
    const at = Date.parse(message.timestamp);
    timeline.push({ kind: "watcherReported", timestamp: Number.isFinite(at) ? new Date(at).toISOString() : null });
  }
  return timeline.sort((a, b) => (a.timestamp || "").localeCompare(b.timestamp || ""));
}

function isCandidateReportName(name) {
  return (
    typeof name === "string" &&
    !/[/\\\x00-\x1f]/u.test(name) &&
    !name.startsWith(".") &&
    name.endsWith(".md") &&
    !/^(?:task|implementation_plan)\.md$/i.test(name)
  );
}

function reportMetadata(dir, name) {
  if (!isCandidateReportName(name)) return null;
  const file = path.join(dir, name);
  const st = localStat(file);
  if (!st?.isFile() || st.size > REPORT_LIMIT) return null;
  const meta = metadata(file + ".metadata.json");
  if (meta?.userFacing !== true) return null;
  return { name, summary: typeof meta.summary === "string" ? meta.summary.slice(0, 280) : "" };
}

export function getParentActivityCursor(conversationId, home, appDataDir) {
  const dir = findSession(conversationId, home, appDataDir);
  if (!dir) return "";
  const entries = [];
  for (const name of filesIn(dir).filter(isCandidateReportName).sort()) {
    const file = path.join(dir, name);
    const st = localStat(file);
    if (!st?.isFile() || st.size > REPORT_LIMIT) continue;
    const metaSt = localStat(file + ".metadata.json");
    const metaMtime = metaSt?.isFile() ? Math.floor(metaSt.mtimeMs) : 0;
    const metaSize = metaSt?.isFile() ? metaSt.size : 0;
    entries.push(`${name}:${Math.floor(st.mtimeMs)}:${st.size}:${metaMtime}:${metaSize}`);
  }
  return entries.join(",");
}

export function readParentActivity(conversationId, reportName = null, home, appDataDir) {
  const dir = findSession(conversationId, home, appDataDir);
  if (reportName !== null) {
    if (!dir || !reportMetadata(dir, reportName)) return null;
    const filePath = path.join(dir, reportName);
    const text = readLocalText(filePath, REPORT_LIMIT);
    return text === null ? null : { name: reportName, path: filePath, text };
  }
  if (!dir) return { reports: [], timeline: [] };
  const reports = filesIn(dir).filter(isCandidateReportName)
    .map(name => reportMetadata(dir, name)).filter(Boolean);
  return { reports, timeline: watcherTimeline(dir, conversationId) };
}
