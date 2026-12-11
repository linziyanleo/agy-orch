import type { UiLang } from "@/types";

export type Translator = (key: string, vars?: Record<string, unknown>) => string;

const SANDBOX_KEYS: Record<string, string> = {
  "read-only": "ctxReadonly",
  "workspace-write": "ctxWrite",
  "danger-full-access": "fullAccess",
};

const POLICY_KEYS: Record<string, string> = {
  "on-request": "modelAsk",
  untrusted: "modelUntrusted",
  never: "modelNever",
};

const CATEGORY_KEYS: Record<string, string> = {
  real_defect: "catRealDefect",
  requirement_gap: "catRequirementGap",
  engineering_tradeoff: "catEngineeringTradeoff",
  optional_polish: "catOptionalPolish",
  clarity: "catClarity",
  security: "catSecurity",
  performance: "catPerformance",
  bug: "catRealDefect",
  maintainability: "catMaintainability",
  correctness: "catCorrectness",
  edge_case: "catEdgeCase",
  missing_test: "catMissingTest",
  style: "catOptionalPolish",
  concurrency: "catConcurrency",
  error_handling: "catErrorHandling",
};

const EXEC_STATUS_KEYS: Record<string, string> = {
  completed: "statusCompleted",
  succeeded: "statusCompleted",
  running: "statusRunning",
  failed: "statusFailed",
  error: "statusFailed",
  cancelled: "statusCancelled",
  canceled: "statusCancelled",
  timed_out: "statusTimedOut",
  idle: "statusIdle",
  waiting_approval: "statusWaitingApproval",
  streaming: "statusStreaming",
  interrupted: "statusInterrupted",
};

const ACCEPTANCE_KEYS: Record<string, string> = {
  approved: "acceptApproved",
  accepted: "acceptApproved",
  changes_requested: "acceptChangesRequested",
  blocked: "acceptBlocked",
  stale: "acceptStale",
  pending: "acceptPending",
};

const FRESHNESS_KEYS: Record<string, string> = {
  fresh: "freshnessFresh",
  stale_by_code_change: "freshnessStaleCode",
  invalid_boundary: "freshnessInvalidBoundary",
};

const EFFORT_KEYS: Record<string, string> = {
  off: "effortOff",
  none: "effortNone",
  minimal: "effortMinimal",
  low: "effortLow",
  medium: "effortMedium",
  high: "effortHigh",
  xhigh: "effortXhigh",
  max: "effortMax",
  ultra: "effortUltra",
};

const TIER_KEYS: Record<string, string> = {
  default: "modelStandard",
  standard: "modelStandard",
  priority: "tierFast",
  fast: "tierFast",
  ultrafast: "tierUltrafast",
};

/** Format round badge (`第 1/2 轮` or `第 1 轮` in zh-CN; `R1/2` or `R1` in en). */
export function formatRoundLabel(
  round: number | undefined | null,
  maxRounds: number | undefined | null,
  tr: Translator,
): string {
  const r = Number(round) || 0;
  if (r <= 0) return "";
  const m = Number(maxRounds) || 0;
  if (m > 0) {
    return tr("roundOf", { round: r, max: m });
  }
  return tr("roundOnly", { round: r });
}

export function formatSandboxLabel(sandbox: string | undefined | null, tr: Translator): string {
  const key = String(sandbox || "").trim();
  if (!key) return tr("optionDefault");
  return Object.prototype.hasOwnProperty.call(SANDBOX_KEYS, key) ? tr(SANDBOX_KEYS[key]) : key;
}

export function formatPolicyLabel(policy: string | undefined | null, tr: Translator): string {
  const key = String(policy || "").trim();
  if (!key) return tr("optionDefault");
  return Object.prototype.hasOwnProperty.call(POLICY_KEYS, key) ? tr(POLICY_KEYS[key]) : key;
}

export function formatCategoryLabel(category: string | undefined | null, tr: Translator): string {
  const key = String(category || "").trim();
  if (!key) return "";
  return Object.prototype.hasOwnProperty.call(CATEGORY_KEYS, key) ? tr(CATEGORY_KEYS[key]) : key;
}

/**
 * Displays a concise localized finding badge (`问题 1` in zh-CN when the LLM produced a long English slug
 * like `historical-run-channel-binding`, or short `#1`/`F1`), keeping raw `id` in tooltip.
 */
export function formatFindingBadge(findingId: string, index: number, lang: UiLang, tr: Translator): string {
  const raw = String(findingId || "").trim();
  if (lang === "zh-CN") {
    return tr("findingIndexBadge", { n: index + 1 });
  }
  if (!raw || raw.length > 10 || /[-_]/.test(raw)) {
    return `#${index + 1}`;
  }
  return raw;
}

export function formatEffortLabel(effort: string | undefined | null, tr: Translator): string {
  const key = String(effort || "").trim().toLowerCase();
  if (!key) return tr("roleEffortUnset");
  return Object.prototype.hasOwnProperty.call(EFFORT_KEYS, key) ? tr(EFFORT_KEYS[key]) : String(effort);
}

export function formatServiceTierLabel(
  tierId: string | undefined | null,
  fallbackLabel: string | undefined,
  tr: Translator,
): string {
  const id = String(tierId || "default").trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(TIER_KEYS, id)) return tr(TIER_KEYS[id]);
  const fb = String(fallbackLabel || "").trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(TIER_KEYS, fb)) return tr(TIER_KEYS[fb]);
  return fallbackLabel || tierId || tr("modelStandard");
}

export function formatExecStatus(status: string | undefined | null, tr: Translator): string {
  const key = String(status || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(EXEC_STATUS_KEYS, key) ? tr(EXEC_STATUS_KEYS[key]) : key || "—";
}

export function formatAcceptanceStatus(status: string | undefined | null, tr: Translator): string {
  const key = String(status || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ACCEPTANCE_KEYS, key) ? tr(ACCEPTANCE_KEYS[key]) : key || "—";
}

export function formatFreshnessStatus(status: string | undefined | null, tr: Translator): string {
  const key = String(status || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(FRESHNESS_KEYS, key) ? tr(FRESHNESS_KEYS[key]) : key || "—";
}

export function formatEventTitle(
  title: string | undefined | null,
  fallbackKey: string,
  tr: Translator,
): string {
  const raw = String(title || "").trim();
  if (!raw) return tr(fallbackKey);
  if (raw === "thread.started") return tr("evThreadStarted");
  if (raw === "turn.started") return tr("evTurnStarted");
  if (raw === "turn.completed") return tr("evTurnCompleted");
  if (raw === "Command execution") return tr("eventCmd");
  if (raw.startsWith("Agent message · ")) {
    return `${tr("eventMsg")} · ${raw.slice("Agent message · ".length)}`;
  }
  if (raw === "Agent message") return tr("eventMsg");
  return raw;
}
