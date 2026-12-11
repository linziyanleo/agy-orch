import { useEffect, useRef, useState } from "react";
import { apiJson } from "@/lib/api";
import { MarkdownView } from "@/lib/markdown";
import type { RunDetail } from "@/types";

type Props = { run: RunDetail; tr: (key: string) => string };
type Source = { commit: string; path: string; firstLine: number; lines: string[] };

export function RunReport({ run, text, tr }: Props & { text: string }) {
  const sources = run.parsedOutput?.sources;
  const [excerpt, setExcerpt] = useState<Source | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  async function open(target: string) {
    const seq = ++request.current;
    setError("");
    setExcerpt(null);
    try {
      const source = await apiJson<Source>(`/api/runs/${encodeURIComponent(run.runId)}/source?${new URLSearchParams({ target })}`);
      if (seq === request.current) setExcerpt(source);
    } catch (err) {
      if (seq === request.current) setError((err as Error).message);
    }
  }
  return <>
    <MarkdownView source={text} copyLabel={tr("copyCode")} copiedLabel={tr("copied")} renderLink={(_, target) => {
      const link = sources?.links.find((entry) => entry.target === target);
      if (!sources || !link) return null;
      const ref = sources.commit.slice(0, 9) + ":" + link.path + ":" + link.line;
      return <button type="button" className="cursor-pointer break-all text-[var(--lg-primary)] underline" onClick={() => void open(target)}>{ref}</button>;
    }} />
    {error && <p role="alert">{error}</p>}
    {excerpt && <section className="mt-2 rounded-xl bg-[var(--lg-code)] p-3">
      <p className="break-all font-mono text-xs">{excerpt.commit}:{excerpt.path}</p>
      <pre className="overflow-x-auto text-xs">{excerpt.lines.map((line, i) => (excerpt.firstLine + i) + "  " + line).join("\n")}</pre>
    </section>}
  </>;
}

export function RunHistory({ run, tr }: Props) {
  const [entries, setEntries] = useState<{ role: string; text: string }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiJson<{ entries: { role: string; text: string }[] }>(`/api/runs/${encodeURIComponent(run.runId)}/history`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setEntries(data.entries); })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [run.runId]);
  if (error) return <p role="alert">{error}</p>;
  if (!entries) return <p>{tr("runLoading")}</p>;
  return <>{entries.map((entry, index) =>
    <section key={index} className="rounded-xl border border-[var(--lg-border)] p-3">
      <h3 className="mb-2 text-xs">{entry.role === "user" ? tr("historyUser") : "Codex"}</h3>
      <RunReport run={run} tr={tr} text={entry.text} />
    </section>
  )}</>;
}
