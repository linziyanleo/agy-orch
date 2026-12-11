import { useEffect, useState } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { apiJson } from "@/lib/api";
import { MarkdownView } from "@/lib/markdown";
import type { ParentActivity, RunSummary, UiLang } from "@/types";

export function ParentActivityPanel({ rows, lang, tr, onTitle }: {
  rows: RunSummary[];
  lang: UiLang;
  onTitle: (title: string) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [open, setOpen] = useState(() => rows.some(row => row.matchSource === "conversation"));
  const [activity, setActivity] = useState<ParentActivity | null>(null);
  const [failed, setFailed] = useState(false);
  const [reportName, setReportName] = useState("");
  const [reportText, setReportText] = useState<string | null>(null);
  const [reportFailed, setReportFailed] = useState(false);
  const url = `/api/runs/${encodeURIComponent(rows[0].runId)}/parent-activity`;

  // Refresh visible parent metadata with the existing run list poll. A report
  // body is a separate, on-demand read and needn't be polled.
  useEffect(() => {
    if (!open) return;
    let current = true;
    apiJson<ParentActivity>(url, { method: "POST", body: "{}" })
      .then(data => { if (current) { setActivity(data); setFailed(false); onTitle(data.title || ""); } })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [url, open, rows, onTitle]);

  useEffect(() => {
    if (!reportName) return;
    let current = true;
    setReportText(null);
    setReportFailed(false);
    apiJson<{ text: string }>(url, { method: "POST", body: JSON.stringify({ reportName }) })
      .then(data => { if (current) setReportText(data.text); })
      .catch(() => { if (current) setReportFailed(true); });
    return () => { current = false; };
  }, [url, reportName]);

  return (
    <div className="px-1 pb-1 text-[11.5px] text-[var(--lg-muted-fg)]">
      <button type="button" aria-expanded={open} className="cursor-pointer text-[var(--lg-primary)] hover:underline"
        onClick={() => setOpen(!open)}>{tr("parentTimelineReports")}</button>
      {open && (
        <div className="mt-1 space-y-1.5 border-l border-[var(--lg-border)] pl-2">
          {activity?.reports.length === 1 && activity.reports[0].summary && <p>{activity.reports[0].summary}</p>}
          {failed && <p role="alert">{tr("syncFailed")}</p>}
          {!failed && !activity && <p>{tr("runLoading")}</p>}
          {activity?.timeline.map((event, i) => (
            <p key={i}>
              {event.timestamp && <time dateTime={event.timestamp} title={new Date(event.timestamp).toLocaleString(lang)}
                className="mr-1.5 tabular-nums">{new Date(event.timestamp).toLocaleTimeString(lang)}</time>}
              {tr(event.kind)}
            </p>
          ))}
          {activity?.reports.map(report => (
            <button type="button" key={report.name} title={report.summary || report.name}
              className="block w-full cursor-pointer break-words text-left text-[var(--lg-primary)] hover:underline"
              onClick={() => {
                setReportText(null);
                setReportFailed(false);
                setReportName(report.name);
              }}>{tr("openParentReport", { name: report.name })}</button>
          ))}
          {activity && !activity.timeline.length && !activity.reports.length && <p>{tr("noParentActivity")}</p>}
        </div>
      )}
      <GlassDialog open={Boolean(reportName)} onOpenChange={next => { if (!next) setReportName(""); }}>
        <GlassDialogContent className="!max-h-[86dvh] !w-[min(48rem,calc(100%-2rem))] overflow-auto">
          <GlassDialogTitle className="break-all">{reportName}</GlassDialogTitle>
          {reportFailed ? <p role="alert">{tr("parentReportUnavailable")}</p>
            : reportText === null ? <p>{tr("runLoading")}</p>
            : <MarkdownView source={reportText} copyLabel={tr("copyCode")} copiedLabel={tr("copied")} />}
          <GlassDialogClose>{tr("closeModalAria")}</GlassDialogClose>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
