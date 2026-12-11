import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon, ArrowUpRight01Icon, File02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { GlassLoading } from "@/components/GlassLoading";
import { GlassButton } from "@/components/liquid-glass";
import { apiJson, openFileInHost } from "@/lib/api";
import { MarkdownView } from "@/lib/markdown";
import type { ParentActivity, ParentReportSelection } from "@/types";

/**
 * Fetches parent conversation title and user-facing reports once per stable group state
 * without polling during idle intervals or relying on sidebar expansion.
 */
export function useParentGroupActivity(
  firstRunId: string,
  progressKey: string,
  hasRunning: boolean,
) {
  const [activity, setActivity] = useState<ParentActivity | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const lastStateRef = useRef<{ runId: string; hadRunning: boolean }>({
    runId: firstRunId,
    hadRunning: hasRunning,
  });

  useEffect(() => {
    if (!firstRunId) return;
    let cancelled = false;
    let settleTimer: number | null = null;
    const url = `/api/runs/${encodeURIComponent(firstRunId)}/parent-activity`;

    const sameGroup = lastStateRef.current.runId === firstRunId;
    const justFinished = sameGroup && lastStateRef.current.hadRunning && !hasRunning;
    lastStateRef.current = { runId: firstRunId, hadRunning: hasRunning };

    const fetchActivity = () => {
      apiJson<ParentActivity>(url, { method: "POST", body: "{}" })
        .then((data) => {
          if (!cancelled) {
            setActivity(data);
            setFailed(false);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFailed(true);
            setLoading(false);
          }
        });
    };

    setLoading(true);
    fetchActivity();

    if (justFinished) {
      // Allow a brief grace period for the parent agent to flush its final user-facing report.
      settleTimer = window.setTimeout(() => {
        if (!cancelled) fetchActivity();
      }, 3500);
    }

    return () => {
      cancelled = true;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, [firstRunId, progressKey, hasRunning]);

  return { activity, loading, failed };
}

/**
 * Pinned Liquid Glass pill entry at the top of a multi-task parent group for opening
 * the parent session's summary report directly inside the main detail pane.
 */
export function ParentReportRow({
  report,
  selected,
  onClick,
  tr,
}: {
  report: { name: string; summary: string };
  selected: boolean;
  onClick: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const label = report.summary
    ? `${tr("parentSummaryReport")} · ${report.summary}`
    : `${tr("parentSummaryReport")} · ${report.name}`;
  const tooltip = report.summary ? `${report.name}\n${report.summary}` : report.name;

  return (
    <button
      type="button"
      title={tooltip}
      aria-current={selected ? "true" : undefined}
      onClick={onClick}
      className={`group/report flex w-full cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[12px] backdrop-blur-md transition-[border-color,background-color,box-shadow] ${
        selected
          ? "border-[var(--lg-primary)]/50 bg-[var(--lg-selection)] font-semibold text-[var(--lg-fg)] shadow-xs"
          : "border-[var(--lg-primary)]/25 bg-[var(--lg-primary)]/[0.06] font-medium text-[var(--lg-fg)] hover:border-[var(--lg-primary)]/40 hover:bg-[var(--lg-primary)]/[0.11]"
      }`}
    >
      <HugeiconsIcon icon={File02Icon} className="size-3.5 shrink-0 text-[var(--lg-primary)]" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <HugeiconsIcon
        icon={ArrowUpRight01Icon}
        className="size-3.5 shrink-0 text-[var(--lg-primary)]/75 transition-transform duration-150 group-hover/report:translate-x-0.5 group-hover/report:-translate-y-0.5"
      />
    </button>
  );
}

/**
 * Main detail pane view for reading a parent session's user-facing markdown report
 * without cramming it into a nested sidebar dialog.
 */
export function ParentReportPane({
  selection,
  isNarrow,
  onBackToList,
  tr,
}: {
  selection: ParentReportSelection;
  isNarrow: boolean;
  onBackToList: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [reportText, setReportText] = useState<string | null>(null);
  const [reportPath, setReportPath] = useState<string>("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReportText(null);
    setReportPath("");
    setFailed(false);
    const url = `/api/runs/${encodeURIComponent(selection.runId)}/parent-activity`;
    apiJson<{ name: string; path?: string; text: string }>(url, {
      method: "POST",
      body: JSON.stringify({ reportName: selection.reportName }),
    })
      .then((data) => {
        if (!cancelled) {
          setReportText(data.text);
          setReportPath(data.path || "");
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [selection.runId, selection.reportName, selection.reportCursor]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--lg-border)] px-4 py-3">
        <div className="flex items-center gap-2">
          {isNarrow && (
            <GlassButton
              size="sm"
              aria-label={tr("backToList")}
              title={tr("backToList")}
              className="w-8 !px-0"
              onClick={onBackToList}
            >
              <HugeiconsIcon icon={ArrowLeft02Icon} />
            </GlassButton>
          )}
          <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--lg-primary)]/30 bg-[var(--lg-primary)]/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--lg-primary)]">
            {tr("parentSummaryReport")}
          </span>
          <h1
            className="m-0 min-w-0 flex-1 truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[var(--lg-fg)]"
            title={selection.parentTitle || selection.reportName}
          >
            {selection.parentTitle || selection.reportName}
          </h1>
          <GlassButton
            size="sm"
            material="tinted"
            disabled={!reportPath}
            className="shrink-0 bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
            icon={<HugeiconsIcon icon={ArrowUpRight01Icon} />}
            iconPosition="end"
            onClick={() => {
              if (reportPath) openFileInHost(selection.cwd, reportPath);
            }}
          >
            {tr("openInEditor")}
          </GlassButton>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[var(--lg-muted-fg)]">
          <code className="rounded-md border border-[var(--lg-border)] bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[11px] break-all">
            {selection.reportName}
          </code>
          {selection.totalCount ? (
            <span>
              ·{" "}
              {tr("groupDoneBadge", {
                completed: selection.completedCount ?? 0,
                total: selection.totalCount,
              })}
            </span>
          ) : null}
        </div>
      </div>

      <div className="scroll-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3.5">
        <div className="rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
          {failed ? (
            <p className="m-0 text-[12.5px] text-[var(--lg-kind-removed)]" role="alert">
              {tr("parentReportUnavailable")}
            </p>
          ) : reportText === null ? (
            <GlassLoading variant="inline" label={tr("runLoading")} />
          ) : (
            <MarkdownView
              source={reportText}
              copyLabel={tr("copyCode")}
              copiedLabel={tr("copied")}
            />
          )}
        </div>
      </div>
    </div>
  );
}
