import { useEffect, useRef, useState } from "react";
import { apiJson } from "@/lib/api";
import { MarkdownView } from "@/lib/markdown";
import type { RunDetail } from "@/types";

type Props = { run: RunDetail; tr: (key: string) => string };
type Source = {
  commit: string;
  path: string;
  firstLine: number;
  highlightStart?: number;
  highlightEnd?: number;
  lines: string[];
};

export function RunReport({ run, text, tr }: Props & { text: string }) {
  const sources = run.parsedOutput?.sources;
  const [activeCite, setActiveCite] = useState<{ target: string; blockId: string } | null>(null);
  const [excerpt, setExcerpt] = useState<Source | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);

  async function toggleCitation(target: string, blockId: string) {
    if (activeCite?.target === target && activeCite?.blockId === blockId) {
      request.current++;
      setActiveCite(null);
      setExcerpt(null);
      setLoading(false);
      setError("");
      return;
    }
    const seq = ++request.current;
    setActiveCite({ target, blockId });
    setLoading(true);
    setError("");
    setExcerpt(null);
    try {
      const source = await apiJson<Source>(
        `/api/runs/${encodeURIComponent(run.runId)}/source?${new URLSearchParams({ target })}`,
      );
      if (seq === request.current) {
        setExcerpt(source);
        setLoading(false);
      }
    } catch (err) {
      if (seq === request.current) {
        setError((err as Error).message);
        setLoading(false);
      }
    }
  }

  function closeExcerpt() {
    request.current++;
    setActiveCite(null);
    setExcerpt(null);
    setLoading(false);
    setError("");
  }

  return (
    <MarkdownView
      source={text}
      copyLabel={tr("copyCode")}
      copiedLabel={tr("copied")}
      renderLink={(label, target, blockId) => {
        const link = sources?.links.find((entry) => entry.target === target);
        if (!sources || !link) return null;
        const lineSuffix =
          link.endLine && link.endLine > link.line ? `${link.line}-${link.endLine}` : String(link.line);
        const fullRef = `${sources.commit.slice(0, 9)}:${link.path}:${lineSuffix}`;
        const display = label.trim() || `${link.path.split("/").pop() || link.path}:${lineSuffix}`;
        const isActive = activeCite?.target === target && activeCite?.blockId === blockId;
        return (
          <button
            type="button"
            title={fullRef}
            onClick={() => void toggleCitation(target, blockId)}
            className={`inline cursor-pointer rounded px-1 py-0.5 font-mono text-[11.5px] text-[var(--lg-primary)] underline underline-offset-2 transition-colors ${
              isActive
                ? "bg-[var(--lg-primary)]/18 font-semibold"
                : "bg-[var(--lg-primary)]/10 hover:bg-[var(--lg-primary)]/16"
            }`}
          >
            {display}
          </button>
        );
      }}
      renderAfterBlock={(blockId) => {
        if (!activeCite || activeCite.blockId !== blockId) return null;
        const link = sources?.links.find((entry) => entry.target === activeCite.target);
        const headerPath = excerpt
          ? `${excerpt.commit.slice(0, 9)}:${excerpt.path}`
          : sources && link
            ? `${sources.commit.slice(0, 9)}:${link.path}`
            : activeCite.target;
        return (
          <section className="my-2 overflow-hidden rounded-xl border border-[var(--lg-border)] bg-[var(--lg-code)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--lg-border)] bg-[var(--lg-muted)] px-3 py-1.5 font-mono text-[11px] text-[var(--lg-muted-fg)]">
              <span className="min-w-0 truncate" title={headerPath}>
                {headerPath}
              </span>
              <button
                type="button"
                onClick={closeExcerpt}
                className="shrink-0 cursor-pointer rounded-md border border-[var(--lg-border)] bg-[var(--lg-surface)] px-2 py-0.5 font-sans text-[11px] font-medium text-[var(--lg-fg)] hover:bg-[var(--lg-hover)]"
              >
                {tr("collapseExcerpt")}
              </button>
            </div>
            {error ? (
              <p className="m-0 px-3 py-2 text-[12px] text-[var(--lg-kind-removed)]" role="alert">
                {error}
              </p>
            ) : loading || !excerpt ? (
              <p className="m-0 px-3 py-2 text-[12px] text-[var(--lg-muted-fg)]">{tr("loading")}</p>
            ) : (
              <pre className="m-0 overflow-x-auto px-2 py-2 font-mono text-[11.5px] leading-relaxed">
                {excerpt.lines.map((line, i) => {
                  const ln = excerpt.firstLine + i;
                  const hlStart = excerpt.highlightStart ?? ln;
                  const hlEnd = excerpt.highlightEnd ?? hlStart;
                  const highlighted = ln >= hlStart && ln <= hlEnd;
                  return (
                    <span
                      key={ln}
                      className={`block rounded px-1.5 ${highlighted ? "bg-[var(--lg-primary)]/14" : ""}`}
                    >
                      <span className="mr-3 inline-block w-8 select-none text-right text-[var(--lg-muted-fg)] tabular-nums">
                        {ln}
                      </span>
                      {line}
                    </span>
                  );
                })}
              </pre>
            )}
          </section>
        );
      }}
    />
  );
}

export function RunHistory({ run, tr }: Props) {
  const [entries, setEntries] = useState<{ role: string; text: string }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiJson<{ entries: { role: string; text: string }[] }>(
      `/api/runs/${encodeURIComponent(run.runId)}/history`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setEntries(data.entries);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [run.runId]);
  if (error) return <p role="alert">{error}</p>;
  if (!entries) return <p>{tr("runLoading")}</p>;
  return (
    <>
      {entries.map((entry, index) => (
        <section key={index} className="rounded-xl border border-[var(--lg-border)] p-3">
          <h3 className="mb-2 text-xs">{entry.role === "user" ? tr("historyUser") : "Codex"}</h3>
          <RunReport run={run} tr={tr} text={entry.text} />
        </section>
      ))}
    </>
  );
}
