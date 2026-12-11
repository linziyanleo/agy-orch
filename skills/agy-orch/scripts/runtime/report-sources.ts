import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReportSources, RunRecord } from "./types.ts";

// Preserve the original dispatch text. Attach repository coordinates to its local citations.
export function reportSources(run: RunRecord, captureRepository = false): ReportSources | undefined {
  if (run.report_sources) return run.report_sources;
  const output = run.parsed_output;
  const fp = run.post_fingerprint;
  if (run.command !== "dispatch" || !output || !("text" in output) || typeof output.text !== "string" ||
      !fp?.is_git || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(fp.head) || fp.status_error) return;
  const targets = [...output.text.matchAll(/\[[^\]\n]*\]\(((?:[^()\s\n]+|\([^()\s\n]*\))+)\)/g)];
  if (!targets.length) return;
  let prefix = "";
  let gitDir: string | undefined;
  if (captureRepository) {
    try {
      const result = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-prefix"], {
        cwd: run.effective_cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      });
      [gitDir, prefix = ""] = result.split("\n");
    } catch {
      return;
    }
  }
  const sources: ReportSources = { commit: fp.head, gitDir, links: [] };
  for (const target of new Set(targets.map((match) => match[1]))) {
    const [, raw, lineRaw, endRaw] =
      /^(.*?)(?:(?:#L|:)(\d+)(?:C\d+)?(?:-(?:L)?(\d+)(?:C\d+)?)?(?::\d+)?)?$/i.exec(target) ?? [];
    if (!raw) continue;
    let file = raw;
    if (file.startsWith("file://")) {
      try { file = fileURLToPath(file); } catch { continue; }
    } else if (/^\w+:\/\//.test(file) || file.startsWith("#")) continue;
    const relative = path.relative(run.effective_cwd, path.resolve(run.effective_cwd, file));
    if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) continue;
    const repoPath = path.join(prefix, relative).split(path.sep).join("/");
    if (Object.hasOwn(fp.entries, repoPath)) continue;
    const start = Number(lineRaw) || 1;
    const end = endRaw ? Number(endRaw) : 0;
    sources.links.push(end > start ? { target, path: repoPath, line: start, endLine: end } : { target, path: repoPath, line: start });
  }
  if (sources.links.length) return sources;
}
