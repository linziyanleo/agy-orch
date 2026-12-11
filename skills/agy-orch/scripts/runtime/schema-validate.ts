import type {
  AcceptanceStatus,
  DelegateOutput,
  DispositionAction,
  Finding,
  FindingCategory,
  FindingDispositionInput,
  FindingDispositionRecord,
  ReviewOutput,
  RunRecord,
} from "./types.ts";

const VALID_VERDICTS = new Set(["approve", "changes_requested", "blocked"]);
const VALID_CATEGORIES = new Set<FindingCategory>([
  "requirement_gap",
  "real_defect",
  "engineering_tradeoff",
  "optional_polish",
]);
const VALID_DISPOSITION_ACTIONS = new Set<DispositionAction>([
  "accept",
  "minimal_fix",
  "defer",
  "request_evidence",
  "reject_overdesign",
  "dispute_false_positive",
]);

const PLACEHOLDER_RE = /^(n\/a|na|none|null|undefined|-+|tbd|todo|\?+)$/i;

function isConcreteText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  return !PLACEHOLDER_RE.test(trimmed);
}

const VALID_SCHEMA_TYPES = new Set([
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateJsonSchemaDefinition(
  schema: unknown,
  pathLabel = "$",
  depth = 0
): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (depth > 24) {
    return { ok: false, errors: [`${pathLabel}: JSON Schema nesting exceeds maximum depth`] };
  }
  if (!isPlainObject(schema)) {
    return { ok: false, errors: [`${pathLabel}: must be a JSON object`] };
  }
  if (depth === 0) {
    const serialized = JSON.stringify(schema);
    if (serialized.length > 131_072) {
      return { ok: false, errors: ["JSON Schema exceeds 128 KiB limit"] };
    }
    const hasKeyword = ["type", "properties", "anyOf", "oneOf", "allOf", "enum", "const", "items", "$schema"].some(
      (k) => Object.hasOwn(schema, k)
    );
    if (!hasKeyword) {
      errors.push("$: must declare at least one JSON Schema keyword (e.g. type, properties)");
    }
  }
  if (Object.hasOwn(schema, "type")) {
    const t = schema.type;
    if (typeof t === "string") {
      if (!VALID_SCHEMA_TYPES.has(t)) errors.push(`${pathLabel}.type: unsupported type '${t}'`);
    } else if (Array.isArray(t) && t.length > 0 && t.every((item) => typeof item === "string" && VALID_SCHEMA_TYPES.has(item))) {
      // valid union type
    } else {
      errors.push(`${pathLabel}.type: must be a valid JSON Schema type string or array`);
    }
  }
  if (Object.hasOwn(schema, "required")) {
    if (!Array.isArray(schema.required) || !schema.required.every((item) => typeof item === "string" && item.length > 0)) {
      errors.push(`${pathLabel}.required: must be an array of non-empty strings`);
    }
  }
  if (Object.hasOwn(schema, "enum")) {
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
      errors.push(`${pathLabel}.enum: must be a non-empty array`);
    }
  }
  if (Object.hasOwn(schema, "properties")) {
    if (!isPlainObject(schema.properties)) {
      errors.push(`${pathLabel}.properties: must be an object`);
    } else {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        const sub = validateJsonSchemaDefinition(propSchema, `${pathLabel}.properties.${propKey}`, depth + 1);
        if (!sub.ok) errors.push(...sub.errors);
      }
    }
  }
  if (Object.hasOwn(schema, "items")) {
    const sub = validateJsonSchemaDefinition(schema.items, `${pathLabel}.items`, depth + 1);
    if (!sub.ok) errors.push(...sub.errors);
  }
  if (Object.hasOwn(schema, "additionalProperties")) {
    if (typeof schema.additionalProperties !== "boolean") {
      const sub = validateJsonSchemaDefinition(schema.additionalProperties, `${pathLabel}.additionalProperties`, depth + 1);
      if (!sub.ok) errors.push(...sub.errors);
    }
  }
  for (const combiner of ["anyOf", "oneOf", "allOf"] as const) {
    if (Object.hasOwn(schema, combiner)) {
      const list = schema[combiner];
      if (!Array.isArray(list) || list.length === 0) {
        errors.push(`${pathLabel}.${combiner}: must be a non-empty array`);
      } else {
        list.forEach((branch, idx) => {
          const sub = validateJsonSchemaDefinition(branch, `${pathLabel}.${combiner}[${idx}]`, depth + 1);
          if (!sub.ok) errors.push(...sub.errors);
        });
      }
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}

function matchesSchemaType(value: unknown, typeName: string): boolean {
  switch (typeName) {
    case "null": return value === null;
    case "boolean": return typeof value === "boolean";
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "array": return Array.isArray(value);
    case "object": return isPlainObject(value);
    default: return true;
  }
}

export function validateValueAgainstJsonSchema(
  value: unknown,
  schema: Record<string, unknown>,
  pathLabel = "$"
): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  if (Object.hasOwn(schema, "const")) {
    if (JSON.stringify(value) !== JSON.stringify(schema.const)) {
      errors.push(`${pathLabel}: must equal ${JSON.stringify(schema.const)}`);
    }
  }
  if (Array.isArray(schema.enum)) {
    const encoded = JSON.stringify(value);
    if (!schema.enum.some((item) => JSON.stringify(item) === encoded)) {
      errors.push(`${pathLabel}: must be one of ${JSON.stringify(schema.enum)}`);
    }
  }
  if (Object.hasOwn(schema, "type")) {
    const allowed = Array.isArray(schema.type) ? (schema.type as string[]) : [String(schema.type)];
    if (!allowed.some((t) => matchesSchemaType(value, t))) {
      errors.push(`${pathLabel}: expected type ${allowed.join(" | ")}`);
      return { ok: false, errors };
    }
  }
  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength) {
      errors.push(`${pathLabel}: string length must be >= ${schema.minLength}`);
    }
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
      errors.push(`${pathLabel}: string length must be <= ${schema.maxLength}`);
    }
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${pathLabel}: value must be >= ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${pathLabel}: value must be <= ${schema.maximum}`);
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      errors.push(`${pathLabel}: array length must be >= ${schema.minItems}`);
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      errors.push(`${pathLabel}: array length must be <= ${schema.maxItems}`);
    }
    if (isPlainObject(schema.items)) {
      for (let i = 0; i < value.length; i++) {
        const sub = validateValueAgainstJsonSchema(value[i], schema.items, `${pathLabel}[${i}]`);
        if (!sub.ok) errors.push(...sub.errors);
      }
    }
  }
  if (isPlainObject(value)) {
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey === "string" && !Object.hasOwn(value, reqKey)) {
          errors.push(`${pathLabel}: missing required property '${reqKey}'`);
        }
      }
    }
    const props = isPlainObject(schema.properties) ? schema.properties : {};
    for (const [key, propVal] of Object.entries(value)) {
      if (Object.hasOwn(props, key) && isPlainObject(props[key])) {
        const sub = validateValueAgainstJsonSchema(propVal, props[key] as Record<string, unknown>, `${pathLabel}.${key}`);
        if (!sub.ok) errors.push(...sub.errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${pathLabel}: unexpected property '${key}'`);
      } else if (isPlainObject(schema.additionalProperties)) {
        const sub = validateValueAgainstJsonSchema(propVal, schema.additionalProperties, `${pathLabel}.${key}`);
        if (!sub.ok) errors.push(...sub.errors);
      }
    }
  }
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) {
      if (!isPlainObject(branch)) continue;
      const sub = validateValueAgainstJsonSchema(value, branch, pathLabel);
      if (!sub.ok) errors.push(...sub.errors);
    }
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    const matched = schema.anyOf.some((branch) => isPlainObject(branch) && validateValueAgainstJsonSchema(value, branch, pathLabel).ok);
    if (!matched) errors.push(`${pathLabel}: value does not match any schema in anyOf`);
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    const count = schema.oneOf.filter((branch) => isPlainObject(branch) && validateValueAgainstJsonSchema(value, branch, pathLabel).ok).length;
    if (count !== 1) errors.push(`${pathLabel}: value must match exactly one schema in oneOf (matched ${count})`);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}

export function isReviewOutputShape(raw: unknown): raw is ReviewOutput {
  return isPlainObject(raw) && typeof raw.verdict === "string" && typeof raw.summary === "string" && Array.isArray(raw.findings);
}

export function isDelegateOutputShape(raw: unknown): raw is DelegateOutput {
  return (
    isPlainObject(raw) &&
    (raw.status === "completed" || raw.status === "blocked") &&
    typeof raw.summary === "string" &&
    Array.isArray(raw.modified_files) &&
    Array.isArray(raw.tests_run) &&
    Array.isArray(raw.open_issues)
  );
}

export function validateReviewOutput(
  raw: unknown
): { ok: true; output: ReviewOutput; insufficient_evidence_ids: string[] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ["review output must be a JSON object"] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.verdict !== "string" || !VALID_VERDICTS.has(obj.verdict)) {
    errors.push("verdict must be one of approve | changes_requested | blocked");
  }
  if (typeof obj.summary !== "string" || obj.summary.trim().length === 0) {
    errors.push("summary must be a non-empty string");
  }
  if (!Array.isArray(obj.findings)) {
    errors.push("findings must be an array");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const normalizedFindings: Finding[] = [];
  const insufficientIds: string[] = [];
  const rawFindings = obj.findings as unknown[];

  for (let i = 0; i < rawFindings.length; i++) {
    const f = rawFindings[i];
    if (typeof f !== "object" || f === null || Array.isArray(f)) {
      errors.push(`findings[${i}] must be an object`);
      continue;
    }
    const item = f as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id.trim()) {
      errors.push(`findings[${i}].id must be a non-empty string`);
    }
    if (
      typeof item.category !== "string" ||
      !VALID_CATEGORIES.has(item.category as FindingCategory)
    ) {
      errors.push(`findings[${i}].category invalid`);
    }
    if (typeof item.blocking !== "boolean") {
      errors.push(`findings[${i}].blocking must be boolean`);
    }
    if (typeof item.title !== "string" || !item.title.trim()) {
      errors.push(`findings[${i}].title must be a non-empty string`);
    }
    if (typeof item.evidence !== "string") {
      errors.push(`findings[${i}].evidence must be a string`);
    }
    if (typeof item.trigger !== "string") {
      errors.push(`findings[${i}].trigger must be a string`);
    }
    if (typeof item.impact !== "string") {
      errors.push(`findings[${i}].impact must be a string`);
    }
    if (typeof item.minimal_fix !== "string") {
      errors.push(`findings[${i}].minimal_fix must be a string`);
    }
    if (!Array.isArray(item.files) || !item.files.every((x) => typeof x === "string")) {
      errors.push(`findings[${i}].files must be a string[]`);
    }
    if (errors.length > 0) continue;

    const category = item.category as FindingCategory;
    // Runtime invariant: optional_polish can never block acceptance.
    const blocking = category === "optional_polish" ? false : (item.blocking as boolean);

    const finding: Finding = {
      id: (item.id as string).trim(),
      category,
      blocking,
      title: (item.title as string).trim(),
      evidence: (item.evidence as string).trim(),
      trigger: (item.trigger as string).trim(),
      impact: (item.impact as string).trim(),
      minimal_fix: (item.minimal_fix as string).trim(),
      files: item.files as string[],
    };

    if (category === "real_defect" || category === "requirement_gap") {
      const missing: string[] = [];
      if (!isConcreteText(finding.evidence)) missing.push("evidence");
      if (!isConcreteText(finding.trigger)) missing.push("trigger");
      if (!isConcreteText(finding.impact)) missing.push("impact");
      if (!isConcreteText(finding.minimal_fix)) missing.push("minimal_fix");
      if (missing.length > 0) {
        finding.insufficient_evidence = true;
        finding.missing_fields = missing;
        insufficientIds.push(finding.id);
      }
    }

    normalizedFindings.push(finding);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    output: {
      verdict: obj.verdict as ReviewOutput["verdict"],
      summary: (obj.summary as string).trim(),
      findings: normalizedFindings,
    },
    insufficient_evidence_ids: insufficientIds,
  };
}

export function validateDelegateOutput(
  raw: unknown
): { ok: true; output: DelegateOutput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ["delegate output must be a JSON object"] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.status !== "completed" && obj.status !== "blocked") {
    errors.push("status must be completed | blocked");
  }
  if (typeof obj.summary !== "string" || !obj.summary.trim()) {
    errors.push("summary must be a non-empty string");
  }
  if (!Array.isArray(obj.modified_files) || !obj.modified_files.every((x) => typeof x === "string")) {
    errors.push("modified_files must be string[]");
  }
  if (!Array.isArray(obj.tests_run) || !obj.tests_run.every((x) => typeof x === "string")) {
    errors.push("tests_run must be string[]");
  }
  if (!Array.isArray(obj.open_issues) || !obj.open_issues.every((x) => typeof x === "string")) {
    errors.push("open_issues must be string[]");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    output: {
      status: obj.status as DelegateOutput["status"],
      summary: (obj.summary as string).trim(),
      modified_files: obj.modified_files as string[],
      tests_run: obj.tests_run as string[],
      open_issues: obj.open_issues as string[],
    },
  };
}

export function getUnresolvedBlockingFindings(
  findings: Finding[],
  dispositions: FindingDispositionRecord[]
): Finding[] {
  const blockingByFinding = new Map<string, boolean[]>();
  for (const record of dispositions) {
    const key = `${record.category}:${record.finding_id}`;
    const occurrences = blockingByFinding.get(key) ?? [];
    occurrences.push(record.blocking_after);
    blockingByFinding.set(key, occurrences);
  }
  return findings.filter((finding) =>
    blockingByFinding.get(`${finding.category}:${finding.id}`)?.shift() ?? (
      finding.category === "real_defect" ||
      finding.category === "requirement_gap" ||
      finding.blocking === true
    )
  );
}

export function applyDispositions(
  run: RunRecord,
  decisions: FindingDispositionInput[]
):
  | {
      ok: true;
      dispositions: FindingDispositionRecord[];
      acceptance_status: AcceptanceStatus;
      unresolved_blocking_ids: string[];
    }
  | { ok: false; errors: string[] } {
  if (run.command === "delegate" || run.command === "dispatch") {
    return { ok: false, errors: ["dispose applies only to review-plan and review-changes runs"] };
  }
  if (!isReviewOutputShape(run.parsed_output)) {
    return { ok: false, errors: ["run has no parsed review findings to dispose"] };
  }

  const { findings, verdict } = run.parsed_output;
  const findingMap = new Map<string, Finding>(findings.map((f) => [f.id, f]));
  const decisionMap = new Map<string, FindingDispositionInput>();
  const errors: string[] = [];

  for (let i = 0; i < decisions.length; i++) {
    const d = decisions[i];
    if (!d || typeof d.finding_id !== "string" || !findingMap.has(d.finding_id)) {
      errors.push(`decisions[${i}]: unknown finding_id '${d?.finding_id ?? ""}'`);
      continue;
    }
    if (!VALID_DISPOSITION_ACTIONS.has(d.action)) {
      errors.push(`decisions[${i}]: invalid action '${d.action}'`);
      continue;
    }
    if (d.reason !== undefined && typeof d.reason !== "string") {
      errors.push(`decisions[${i}]: reason must be a string`);
      continue;
    }
    if (d.counter_evidence !== undefined && typeof d.counter_evidence !== "string") {
      errors.push(`decisions[${i}]: counter_evidence must be a string`);
      continue;
    }
    decisionMap.set(d.finding_id, d);
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const records: FindingDispositionRecord[] = [];

  for (const finding of findings) {
    const decision = decisionMap.get(finding.id);
    if (!decision) continue;

    const reason = decision.reason?.trim() ?? "";
    const counterEvidence = decision.counter_evidence?.trim() ?? "";
    let blockingAfter = false;
    let accepted = true;
    let note = "";

    if (decision.action === "dispute_false_positive") {
      if (!isConcreteText(reason) || !isConcreteText(counterEvidence)) {
        accepted = false;
        blockingAfter =
          finding.category === "optional_polish"
            ? false
            : finding.category === "real_defect" ||
              finding.category === "requirement_gap" ||
              finding.blocking;
        note =
          "dispute_false_positive requires concrete non-placeholder reason and counter_evidence (file:line or test)";
      } else {
        blockingAfter = false;
        note = `disputed false positive: ${reason} [counter_evidence: ${counterEvidence}]`;
      }
    } else if (finding.category === "optional_polish") {
      blockingAfter = false;
      note =
        decision.action === "reject_overdesign" || decision.action === "defer"
          ? "optional_polish dismissed without blocking"
          : `optional_polish handled via ${decision.action}`;
    } else if (finding.category === "engineering_tradeoff") {
      if (decision.action === "reject_overdesign" || decision.action === "defer") {
        if (!reason) {
          accepted = false;
          blockingAfter = finding.blocking;
          note = "reject_overdesign/defer on engineering_tradeoff requires a justification reason";
        } else {
          blockingAfter = false;
          note = `justified ${decision.action}: ${reason}`;
        }
      } else if (decision.action === "request_evidence") {
        blockingAfter = true;
        note = "evidence requested";
      } else {
        blockingAfter = false;
        note = `resolved via ${decision.action}`;
      }
    } else {
      // real_defect or requirement_gap
      if (decision.action === "accept" || decision.action === "minimal_fix") {
        blockingAfter = false;
        note = `resolved via ${decision.action}`;
      } else if (decision.action === "request_evidence") {
        blockingAfter = true;
        note = "evidence requested before resolution";
      } else if (
        finding.insufficient_evidence &&
        decision.action === "reject_overdesign" &&
        reason.length > 0
      ) {
        // Only if runtime flagged insufficient_evidence can an unsubstantiated defect claim be rejected with reason.
        blockingAfter = false;
        note = `rejected unsubstantiated claim (insufficient_evidence): ${reason}`;
      } else {
        accepted = false;
        blockingAfter = true;
        note = `cannot auto-dismiss substantiated ${finding.category} via ${decision.action}; must resolve via accept or minimal_fix`;
      }
    }

    records.push({
      finding_id: finding.id,
      action: decision.action,
      reason: decision.reason,
      ...(decision.counter_evidence !== undefined ? { counter_evidence: decision.counter_evidence } : {}),
      category: finding.category,
      accepted,
      blocking_after: blockingAfter,
      note,
    });
  }

  const unresolvedBlockingIds = getUnresolvedBlockingFindings(findings, records).map((finding) => finding.id);
  let acceptance_status: AcceptanceStatus;
  if (
    run.freshness_status === "invalid_boundary" ||
    run.boundary_violation ||
    run.execution_status !== "completed"
  ) {
    acceptance_status = "blocked";
  } else if (run.freshness_status === "stale_by_code_change") {
    acceptance_status = "stale";
  } else if (unresolvedBlockingIds.length > 0) {
    // Round cap NEVER auto-approves an unresolved real_defect or requirement_gap.
    // max_rounds <= 0 means unlimited rounds.
    const hasRoundCap = typeof run.max_rounds === "number" && run.max_rounds > 0;
    acceptance_status = hasRoundCap && run.round >= run.max_rounds ? "blocked" : "changes_requested";
  } else if (findings.length === 0 && verdict !== "approve") {
    acceptance_status = verdict;
  } else {
    acceptance_status = "approved";
  }

  return {
    ok: true,
    dispositions: records,
    acceptance_status,
    unresolved_blocking_ids: unresolvedBlockingIds,
  };
}
