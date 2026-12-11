import { HugeiconsIcon } from "@hugeicons/react";
import {
  ChevronDownIcon,
  HistoryIcon,
  LinkSquare02Icon,
  PencilEdit02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useState } from "react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { openFileInHost } from "@/lib/api";
import { formatCategoryLabel, formatFindingBadge } from "@/lib/formatters";
import type { FindingFilter, ReviewFinding, RunDetail, UiLang } from "@/types";

const DISPOSITION_ACTIONS = [
  { id: "accept", key: "actionAccept" },
  { id: "minimal_fix", key: "actionFix" },
  { id: "reject_overdesign", key: "actionReject" },
  { id: "defer", key: "actionDefer" },
  { id: "request_evidence", key: "actionEvidence" },
  { id: "dispute_false_positive", key: "actionDispute" },
] as const;

export interface DispositionDraft {
  action: string;
  reason: string;
  counterEvidence: string;
}

export interface FindingsPanelProps {
  run: RunDetail;
  lang: UiLang;
  filter: FindingFilter;
  onFilterChange: (next: FindingFilter) => void;
  drafts: Map<string, DispositionDraft>;
  onDraftChange: (runId: string, findingId: string, draft: DispositionDraft) => void;
  onSaveDisposition: (runId: string, findingId: string) => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function FindingsPanel({
  run,
  lang,
  filter,
  onFilterChange,
  drafts,
  onDraftChange,
  onSaveDisposition,
  tr,
}: FindingsPanelProps) {
  const findings = run.parsedOutput?.findings || [];
  if (findings.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center text-[12.5px] text-[var(--lg-muted-fg)]">
        {tr("noFindings")}
      </div>
    );
  }

  const unresolved = findings.filter((f) => f.unresolvedBlocking);
  const blocking = findings.filter((f) => f.blocking);
  const groups: Record<FindingFilter, ReviewFinding[]> = {
    unresolved,
    blocking,
    all: findings,
  };
  const visible = groups[filter] || findings;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div className="-mx-2 max-w-[calc(100%+1rem)] overflow-x-auto px-2 py-2">
          <GlassTabs
            aria-label={tr("subtabFindings")}
            size="sm"
            value={filter}
            onValueChange={(v) => onFilterChange(v)}
            className="[&>[role=radio]]:!px-2 [&>[role=radio]]:!text-[11px]"
            options={[
            {
              value: "unresolved" as const,
              label: (
                <span className="inline-flex items-center gap-1">
                  {tr("unresolved")}
                  <span className="font-mono text-[10.5px] opacity-65 tabular-nums">{unresolved.length}</span>
                </span>
              ),
            },
            {
              value: "blocking" as const,
              label: (
                <span className="inline-flex items-center gap-1">
                  {tr("originalBlocking")}
                  <span className="font-mono text-[10.5px] opacity-65 tabular-nums">{blocking.length}</span>
                </span>
              ),
            },
            {
              value: "all" as const,
              label: (
                <span className="inline-flex items-center gap-1">
                  {tr("allFindings")}
                  <span className="font-mono text-[10.5px] opacity-65 tabular-nums">{findings.length}</span>
                </span>
              ),
            },
          ]}
          />
        </div>
        <span className="text-[11.5px] text-[var(--lg-muted-fg)]">
          {tr("findingsSummary", {
            total: findings.length,
            blocking: blocking.length,
            unresolved: unresolved.length,
          })}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="py-4 text-center text-[12.5px] text-[var(--lg-muted-fg)]">
          {tr("noFilteredFindings")}
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {visible.map((finding, idx) => {
            const key = JSON.stringify([run.runId, finding.id]);
            const draft: DispositionDraft = drafts.get(key) || {
              action: finding.disposition?.action || "",
              reason: finding.disposition?.reason || "",
              counterEvidence: finding.disposition?.counterEvidence || "",
            };
            return (
              <FindingCard
                key={finding.id}
                index={idx}
                run={run}
                finding={finding}
                lang={lang}
                draft={draft}
                onDraftChange={(next) => onDraftChange(run.runId, finding.id, next)}
                onSave={() => onSaveDisposition(run.runId, finding.id)}
                tr={tr}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function FindingCard({
  index,
  run,
  finding,
  lang,
  draft,
  onDraftChange,
  onSave,
  tr,
}: {
  index: number;
  run: RunDetail;
  finding: ReviewFinding;
  lang: UiLang;
  draft: DispositionDraft;
  onDraftChange: (next: DispositionDraft) => void;
  onSave: () => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [saving, setSaving] = useState(false);

  const actionLabel = (id: string) => {
    const found = DISPOSITION_ACTIONS.find((a) => a.id === id);
    return found ? tr(found.key) : id;
  };

  const decision = finding.disposition;
  const statusKey = finding.unresolvedBlocking
    ? "unresolved"
    : decision?.accepted === false
      ? "notAccepted"
      : decision
        ? "recorded"
        : "pendingDisposition";
  const history = finding.history || (decision ? [decision] : []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };

  const editorBody = (
    <div className="mt-2.5 flex flex-col gap-2.5">
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1.5 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
          {tr("chooseDisposition")}
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {DISPOSITION_ACTIONS.map((a) => {
            const active = draft.action === a.id;
            return (
              <label
                key={a.id}
                title={a.id}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                  active
                    ? "border-[var(--lg-primary)] bg-[var(--lg-primary)]/12 text-[var(--lg-primary)]"
                    : "border-[var(--lg-border)] bg-[var(--lg-muted)]/70 text-[var(--lg-fg)] hover:border-[var(--lg-border-strong)]"
                }`}
              >
                <input
                  type="radio"
                  name={`action-${run.runId}-${finding.id}`}
                  value={a.id}
                  checked={active}
                  onChange={() => onDraftChange({ ...draft, action: a.id })}
                  className="sr-only"
                />
                <span>{tr(a.key)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
        <span>{tr("reviewReason")}</span>
        <textarea
          rows={2}
          value={draft.reason}
          onChange={(e) => onDraftChange({ ...draft, reason: e.target.value })}
          placeholder={tr("dispositionReasonPlaceholder")}
          className="w-full resize-y rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-bg)] px-2.5 py-2 text-[12px] text-[var(--lg-fg)] outline-none focus:border-[var(--lg-primary)] focus:ring-2 focus:ring-[var(--lg-ring)]/25"
        />
      </label>

      {draft.action === "dispute_false_positive" && (
        <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
          <span>{tr("reviewCounter")}</span>
          <textarea
            rows={2}
            value={draft.counterEvidence}
            onChange={(e) => onDraftChange({ ...draft, counterEvidence: e.target.value })}
            placeholder={tr("counterEvidencePlaceholder")}
            className="w-full resize-y rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-bg)] px-2.5 py-2 text-[12px] text-[var(--lg-fg)] outline-none focus:border-[var(--lg-primary)] focus:ring-2 focus:ring-[var(--lg-ring)]/25"
          />
        </label>
      )}

      <div className="px-1 pt-0.5 pb-1.5">
        <GlassButton
          size="sm"
          material="tinted"
          className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
          disabled={!draft.action || saving}
          icon={<HugeiconsIcon icon={Tick02Icon} />}
          iconPosition="start"
          onClick={handleSave}
        >
          {tr("saveDisposition")}
        </GlassButton>
      </div>
    </div>
  );

  return (
    <details
      open={finding.unresolvedBlocking}
      className={`disclose exec-block group rounded-2xl border bg-[var(--lg-surface)] p-3.5 transition-colors ${
        finding.unresolvedBlocking
          ? "border-amber-500/45 shadow-xs"
          : "border-[var(--lg-border)]"
      }`}
    >
      <summary className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_16px] items-baseline gap-x-2 gap-y-1 select-none">
        <span
          title={finding.id}
          className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--lg-fg)]"
        >
          {formatFindingBadge(finding.id, index, lang, tr)}
        </span>
        <strong className="min-w-0 text-[13px] font-semibold text-[var(--lg-fg)] break-words">
          {finding.title}
        </strong>
        <HugeiconsIcon
          icon={ChevronDownIcon}
          className="size-4 self-center text-[var(--lg-muted-fg)] transition-transform duration-200 group-open:rotate-180"
        />
        <span className="col-start-2 col-end-4 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--lg-muted-fg)]">
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
              finding.unresolvedBlocking
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-[var(--lg-muted)] text-[var(--lg-muted-fg)]"
            }`}
          >
            {tr(statusKey)}
          </span>
          <span title={finding.category}>{formatCategoryLabel(finding.category, tr)}</span>
          {finding.blocking && !finding.unresolvedBlocking && (
            <span>· {tr("originalBlocking")}</span>
          )}
        </span>
      </summary>

      <div className="mt-3 flex flex-col gap-3 border-t border-[var(--lg-border)] pt-3">
        <dl className="m-0 grid grid-cols-[68px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-[12px]">
          <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("labelEvidence")}</dt>
          <dd className="m-0 break-words text-[var(--lg-fg)]">{finding.evidence || "—"}</dd>
          <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("labelTrigger")}</dt>
          <dd className="m-0 break-words text-[var(--lg-fg)]">{finding.trigger || "—"}</dd>
          <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("labelImpact")}</dt>
          <dd className="m-0 break-words text-[var(--lg-fg)]">{finding.impact || "—"}</dd>
          <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("labelMinimalFix")}</dt>
          <dd className="m-0 break-words text-[var(--lg-fg)]">{finding.minimalFix || "—"}</dd>
        </dl>

        {finding.files && finding.files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {finding.files.map((file) => (
              <button
                key={file}
                type="button"
                onClick={() => openFileInHost(run.effectiveCwd, file)}
                className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-muted)]/80 px-2.5 py-0.5 font-mono text-[11px] text-[var(--lg-fg)] transition-colors hover:border-[var(--lg-primary)]/50 hover:text-[var(--lg-primary)]"
              >
                <HugeiconsIcon icon={LinkSquare02Icon} className="size-3 shrink-0" />
                <span className="truncate">{file}</span>
              </button>
            ))}
          </div>
        )}

        {decision && (
          <div className="rounded-xl border border-[var(--lg-border)] bg-[var(--lg-muted)]/70 px-3 py-2 text-[12px]">
            <div className="font-semibold text-[var(--lg-fg)]">
              {tr("latestDecision")} · {actionLabel(decision.action)}
            </div>
            {decision.note && (
              <div className="mt-0.5 break-words text-[var(--lg-muted-fg)]">{decision.note}</div>
            )}
          </div>
        )}

        {history.length > 0 && (
          <details className="disclose border-t border-[var(--lg-border)] pt-2 text-[12px]">
            <summary className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]">
              <HugeiconsIcon icon={HistoryIcon} className="size-3.5" />
              <span>
                {tr("decisionRecord")} ({history.length})
              </span>
            </summary>
            <div className="mt-2 flex flex-col gap-1.5 pl-2">
              {history.map((h, i) => (
                <div key={i} className="border-l-2 border-[var(--lg-border-strong)] pl-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="font-semibold text-[var(--lg-fg)]">{actionLabel(h.action)}</strong>
                    {h.recordedAt && (
                      <time className="font-mono text-[10.5px] text-[var(--lg-muted-fg)]">
                        {new Date(h.recordedAt).toLocaleString(lang)}
                      </time>
                    )}
                  </div>
                  <div className="break-words text-[var(--lg-muted-fg)]">
                    {[h.reason, h.counterEvidence, h.note].filter(Boolean).join(" · ")}
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}

        {decision && !finding.unresolvedBlocking ? (
          <details className="disclose border-t border-[var(--lg-border)] pt-2">
            <summary className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]">
              <HugeiconsIcon icon={PencilEdit02Icon} className="size-3.5" />
              <span>{tr("reviewEdits")}</span>
            </summary>
            {editorBody}
          </details>
        ) : (
          <div className="border-t border-[var(--lg-border)] pt-1">{editorBody}</div>
        )}
      </div>
    </details>
  );
}
