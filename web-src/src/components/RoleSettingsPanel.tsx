import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowLeft02Icon,
  Cancel01Icon,
  ChevronDownIcon,
  Delete02Icon,
  Edit02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GlassFilterDropdown } from "@/components/GlassFilterDropdown";
import { GlassLoading } from "@/components/GlassLoading";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import {
  createConfirm,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { ModelPickerDialog } from "@/components/ModelPickerDialog";
import { apiJson } from "@/lib/api";
import { BackendLogo } from "@/lib/brand-icons";
import { fetchRolesConfig, getCachedRoles, setCachedRoles } from "@/lib/config-cache";
import { formatEffortLabel } from "@/lib/formatters";
import type { BackendCatalog, ModelPickerValue, RoleServerRecord, RolesApiResponse } from "@/types";

const BUILTIN_ROLE_META: Record<string, { nameKey: string; hintKey: string; order: number; emoji: string }> = {
  reviewer: { nameKey: "roleReviewerName", hintKey: "roleReviewerHint", order: 0, emoji: "🔍" },
  implementer: { nameKey: "roleImplementerName", hintKey: "roleImplementerHint", order: 1, emoji: "🛠️" },
  dispatcher: { nameKey: "roleDispatcherName", hintKey: "roleDispatcherHint", order: 2, emoji: "⚡" },
};

const ROLE_EMOJI_PRESETS = ["🔍", "🛠️", "⚡", "🤖", "🧪", "📐", "🛡️", "🚀", "📝", "✨"];

const ROLE_NAME_RE = /^[a-z][a-z0-9_-]{0,47}$/i;
const VALID_SCHEMA_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);

interface RoleDraft {
  icon: string;
  backend: string;
  model: string;
  effort: string;
  max_rounds: string;
  timeout_sec: string;
  description: string;
  promptMode: "inherit" | "custom" | "disabled";
  promptText: string;
  schemaText: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function validateSchemaText(rawText: string) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return { ok: true as const, empty: true as const, parsed: null, requiredCount: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false as const,
      kind: "json" as const,
      message: (err as Error)?.message || "Invalid JSON",
    };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false as const, kind: "shape" as const, message: "Root must be a JSON object" };
  }
  const hasKeyword = ["type", "properties", "anyOf", "oneOf", "allOf", "enum", "const", "items", "$schema"].some(
    (k) => Object.prototype.hasOwnProperty.call(parsed, k),
  );
  if (!hasKeyword) {
    return { ok: false as const, kind: "shape" as const, message: "Missing JSON Schema keyword (e.g. type, properties)" };
  }
  if (Object.prototype.hasOwnProperty.call(parsed, "type")) {
    const t = parsed.type;
    const validType =
      (typeof t === "string" && VALID_SCHEMA_TYPES.has(t)) ||
      (Array.isArray(t) && t.length > 0 && t.every((item) => typeof item === "string" && VALID_SCHEMA_TYPES.has(item)));
    if (!validType) {
      return { ok: false as const, kind: "shape" as const, message: `Unsupported type '${String(t)}'` };
    }
  }
  if (Object.prototype.hasOwnProperty.call(parsed, "required")) {
    if (!Array.isArray(parsed.required) || !parsed.required.every((r) => typeof r === "string" && r.length > 0)) {
      return { ok: false as const, kind: "shape" as const, message: "'required' must be an array of non-empty strings" };
    }
  }
  if (Object.prototype.hasOwnProperty.call(parsed, "properties") && !isPlainObject(parsed.properties)) {
    return { ok: false as const, kind: "shape" as const, message: "'properties' must be an object" };
  }
  const requiredCount = Array.isArray(parsed.required) ? parsed.required.length : 0;
  return { ok: true as const, empty: false as const, parsed, requiredCount };
}

function sortedRoleIds(rolesObj?: Record<string, RoleServerRecord>): string[] {
  const entries = Object.keys(rolesObj || {});
  return entries.sort((a, b) => {
    const aMeta = BUILTIN_ROLE_META[a];
    const bMeta = BUILTIN_ROLE_META[b];
    const aBuiltin = rolesObj?.[a]?.builtin ?? Boolean(aMeta);
    const bBuiltin = rolesObj?.[b]?.builtin ?? Boolean(bMeta);
    if (aBuiltin && bBuiltin) {
      const ao = aMeta ? aMeta.order : 50;
      const bo = bMeta ? bMeta.order : 50;
      return ao !== bo ? ao - bo : a.localeCompare(b);
    }
    if (aBuiltin !== bBuiltin) return aBuiltin ? -1 : 1;
    return a.localeCompare(b);
  });
}

function buildDraftFromServer(roleData: RoleServerRecord): RoleDraft {
  const hasCustomPrompt = Boolean(roleData.has_custom_prompt);
  const promptMode: RoleDraft["promptMode"] = !hasCustomPrompt
    ? "inherit"
    : roleData.prompt_text === null
      ? "disabled"
      : "custom";
  const promptText = promptMode === "disabled" ? "" : String(roleData.prompt_text ?? roleData.default_prompt_text ?? "");
  const schemaText =
    roleData.has_custom_output_schema && roleData.output_schema
      ? JSON.stringify(roleData.output_schema, null, 2)
      : "";
  return {
    icon: roleData.icon ? String(roleData.icon) : "",
    backend: roleData.backend || "codex",
    model: roleData.model ? String(roleData.model) : "",
    effort: roleData.effort ? String(roleData.effort) : "",
    max_rounds:
      roleData.max_rounds !== undefined && roleData.max_rounds !== null && Number(roleData.max_rounds) > 0
        ? String(roleData.max_rounds)
        : "",
    timeout_sec: roleData.timeout_sec !== undefined && roleData.timeout_sec !== null ? String(roleData.timeout_sec) : "",
    description: roleData.description ? String(roleData.description) : "",
    promptMode,
    promptText,
    schemaText,
  };
}

const ROLE_CARD_OPTICS = {
  borderColor: "#000000",
  borderAlpha: 0.06,
  borderWidth: 1,
} as const;

function buildDraftMap(res: RolesApiResponse | null): Record<string, RoleDraft> {
  if (!res) return {};
  const map: Record<string, RoleDraft> = {};
  for (const id of sortedRoleIds(res.roles)) {
    map[id] = buildDraftFromServer(res.roles[id]);
  }
  return map;
}

export function RoleSettingsPanel({
  onOpenAgentSettings,
  tr,
}: {
  onOpenAgentSettings?: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const initialCached = getCachedRoles();
  const [data, setData] = useState<RolesApiResponse | null>(() => initialCached);
  const [loading, setLoading] = useState(() => !initialCached);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  const [baseline, setBaseline] = useState<Record<string, RoleDraft>>(() => buildDraftMap(initialCached));
  const [drafts, setDrafts] = useState<Record<string, RoleDraft>>(() => buildDraftMap(initialCached));
  const [selectedRoleId, setSelectedRoleId] = useState(() => {
    const ids = sortedRoleIds(initialCached?.roles);
    return ids.includes("reviewer") ? "reviewer" : ids[0] || "reviewer";
  });
  const [editingRole, setEditingRole] = useState(false);

  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newRoleId, setNewRoleId] = useState("");
  const [newRoleBackend, setNewRoleBackend] = useState("codex");
  const [newRolePreset, setNewRolePreset] = useState<"blank" | "reviewer" | "implementer">("blank");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [addError, setAddError] = useState("");

  const [pickerOpen, setPickerOpen] = useState(false);
  const [askDelete] = useState(() => createConfirm());

  const resetDraftsFromData = useCallback((res: RolesApiResponse) => {
    const nextBase: Record<string, RoleDraft> = {};
    const nextDrafts: Record<string, RoleDraft> = {};
    const ids = sortedRoleIds(res.roles);
    for (const id of ids) {
      const d = buildDraftFromServer(res.roles[id]);
      nextBase[id] = { ...d };
      nextDrafts[id] = { ...d };
    }
    setBaseline(nextBase);
    setDrafts(nextDrafts);
    setSelectedRoleId((prev) => (ids.includes(prev) ? prev : ids[0] || "reviewer"));
  }, []);

  const load = useCallback(
    async ({ forceRefresh = false } = {}) => {
      if (!forceRefresh) {
        const cached = getCachedRoles();
        if (cached) {
          setData(cached);
          resetDraftsFromData(cached);
          setLoading(false);
          return;
        }
      }
      if (!data) setLoading(true);
      setLoadError("");
      try {
        const res = await fetchRolesConfig({ forceRefresh, fast: !forceRefresh });
        setData(res);
        resetDraftsFromData(res);
      } catch (err) {
        setLoadError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [data, resetDraftsFromData],
  );

  useEffect(() => {
    if (!getCachedRoles()) {
      void load();
    }
  }, [load]);

  const roleIds = useMemo(() => sortedRoleIds(data?.roles), [data?.roles]);

  const changesSummary = useMemo(() => {
    const roles: Record<string, Record<string, unknown>> = {};
    const errors: string[] = [];
    const dirtyRoles = new Set<string>();
    let count = 0;

    for (const roleId of Object.keys(drafts)) {
      const base = baseline[roleId];
      const draft = drafts[roleId];
      if (!base || !draft) continue;
      const diff: Record<string, unknown> = {};
      let roleCount = 0;

      for (const key of ["icon", "backend", "model", "effort", "description"] as const) {
        if (draft[key].trim() !== base[key].trim()) {
          diff[key] = draft[key].trim() || null;
          roleCount++;
        }
      }
      if (draft.max_rounds.trim() !== base.max_rounds.trim()) {
        const val = draft.max_rounds.trim();
        if (!val) {
          diff.max_rounds = null;
        } else {
          const num = Number(val);
          if (!Number.isInteger(num) || num < 1) {
            errors.push(tr("roleInvalidNumber"));
          } else {
            diff.max_rounds = num;
          }
        }
        roleCount++;
      }
      if (draft.timeout_sec.trim() !== base.timeout_sec.trim()) {
        const val = draft.timeout_sec.trim();
        const num = Number(val);
        if (!val || !Number.isInteger(num) || num < 1) {
          errors.push(tr("roleInvalidNumber"));
        } else {
          diff.timeout_sec = num;
        }
        roleCount++;
      }
      const promptChanged =
        draft.promptMode !== base.promptMode ||
        (draft.promptMode === "custom" && draft.promptText !== base.promptText);
      if (promptChanged) {
        roleCount++;
        if (draft.promptMode === "inherit") diff.prompt_text = "";
        else if (draft.promptMode === "disabled") diff.prompt_text = null;
        else diff.prompt_text = draft.promptText.trim() ? draft.promptText : "";
      }
      if (draft.schemaText.trim() !== base.schemaText.trim()) {
        roleCount++;
        const check = validateSchemaText(draft.schemaText);
        if (!check.ok) {
          errors.push(
            check.kind === "json"
              ? tr("schemaInvalidJson", { msg: check.message })
              : tr("schemaInvalidShape", { msg: check.message }),
          );
        } else if (check.empty) {
          diff.output_schema = null;
        } else {
          diff.output_schema = check.parsed;
        }
      }

      if (roleCount > 0) {
        dirtyRoles.add(roleId);
        count += roleCount;
        roles[roleId] = diff;
      }
    }

    return { roles, count, dirtyRoles, errors };
  }, [baseline, drafts, tr]);

  const roleLabel = (id: string) => {
    const meta = BUILTIN_ROLE_META[id];
    return meta ? tr(meta.nameKey) : id;
  };

  const roleHint = (id: string, record: RoleServerRecord) => {
    if (record.description) return record.description;
    const meta = BUILTIN_ROLE_META[id];
    if (meta) return tr(meta.hintKey);
    return tr("roleCustomHint", { id });
  };

  const updateDraft = (roleId: string, patch: Partial<RoleDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [roleId]: { ...prev[roleId], ...patch },
    }));
  };

  const catalogs: BackendCatalog[] = useMemo(() => {
    if (!data) return [];
    const currentDraft = drafts[selectedRoleId];
    const profiles = [...(data.backends || [])];
    if (currentDraft?.backend && !profiles.some((b) => b.name === currentDraft.backend)) {
      profiles.push({ name: currentDraft.backend });
    }
    return profiles.map((p) => {
      const cat = data.catalogs?.[p.name] || (p.name === "codex" ? data : {});
      const catExt = cat as { efforts?: string[]; protocol?: string; acpAvailable?: boolean; available?: boolean };
      return {
        name: p.name,
        label: p.display_name || p.name,
        available: catExt.available ?? p.available,
        protocol: catExt.protocol,
        acpAvailable: Boolean(catExt.acpAvailable || p.acp_available),
        models: cat.models || [],
        efforts: catExt.efforts || [],
        defaults: { ...p.defaults, ...cat.defaults },
      };
    });
  }, [data, drafts, selectedRoleId]);

  const handleSave = async () => {
    if (changesSummary.count === 0) {
      toast.info(tr("roleNoChanges"));
      return;
    }
    if (changesSummary.errors.length > 0) {
      toast.error(changesSummary.errors[0]);
      return;
    }
    setSaving(true);
    try {
      const updated = await apiJson<RolesApiResponse>("/api/config/roles", {
        method: "POST",
        body: JSON.stringify({ roles: changesSummary.roles }),
      });
      setCachedRoles(updated);
      setData(updated);
      resetDraftsFromData(updated);
      toast.success(tr("roleSaved"));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async () => {
    const name = newRoleId.trim();
    if (!ROLE_NAME_RE.test(name)) {
      setAddError(tr("roleIdInvalid"));
      return;
    }
    if (data?.roles && Object.prototype.hasOwnProperty.call(data.roles, name)) {
      setAddError(tr("roleIdExists", { name }));
      return;
    }
    const createRole: Record<string, unknown> = {
      name,
      backend: newRoleBackend || "codex",
    };
    if (newRoleDesc.trim()) createRole.description = newRoleDesc.trim();
    if (newRolePreset === "reviewer") {
      if (data?.roles?.reviewer?.prompt_text) createRole.prompt_text = data.roles.reviewer.prompt_text;
      if (data?.schemaTemplates?.review) createRole.output_schema = data.schemaTemplates.review;
    } else if (newRolePreset === "implementer") {
      if (data?.roles?.implementer?.prompt_text) createRole.prompt_text = data.roles.implementer.prompt_text;
      if (data?.schemaTemplates?.delegate) createRole.output_schema = data.schemaTemplates.delegate;
    }

    setSaving(true);
    setAddError("");
    try {
      const updated = await apiJson<RolesApiResponse>("/api/config/roles", {
        method: "POST",
        body: JSON.stringify({ createRole }),
      });
      setCachedRoles(updated);
      setData(updated);
      resetDraftsFromData(updated);
      setSelectedRoleId(name);
      setEditingRole(true);
      setAddFormOpen(false);
      setNewRoleId("");
      setNewRoleDesc("");
      setNewRolePreset("blank");
      toast.success(tr("roleCreated", { name }));
    } catch (err) {
      setAddError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!(await askDelete())) return;
    setSaving(true);
    try {
      const updated = await apiJson<RolesApiResponse>("/api/config/roles", {
        method: "POST",
        body: JSON.stringify({ deleteRole: roleId }),
      });
      setCachedRoles(updated);
      setData(updated);
      resetDraftsFromData(updated);
      setEditingRole(false);
      toast.success(tr("roleDeleted", { name: roleId }));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return <GlassLoading variant="cards" cardCount={3} label={tr("roleLoading")} />;
  }

  if (loadError && !data) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--lg-kind-removed)]/40 bg-[var(--lg-kind-removed)]/10 p-4 text-[12.5px]">
        <span className="text-[var(--lg-kind-removed)]">{loadError}</span>
        <GlassButton size="sm" onClick={() => void load()}>
          {tr("roleRetry")}
        </GlassButton>
      </div>
    );
  }

  if (!data) return null;

  const roleData = data.roles[selectedRoleId];
  const draft = drafts[selectedRoleId];
  const schemaCheck = draft ? validateSchemaText(draft.schemaText) : { ok: true as const, empty: true as const, parsed: null, requiredCount: 0 };

  const selectedPickerValue: ModelPickerValue | null = draft
    ? { backend: draft.backend, model: draft.model, effort: draft.effort }
    : null;

  const currentModelDisplay = (() => {
    if (!draft) return tr("optionDefault");
    const cat = catalogs.find((c) => c.name === draft.backend);
    const hit = cat?.models.find((m) => m.id === draft.model);
    return hit?.label || hit?.displayName || draft.model || tr("optionDefault");
  })();

  return (
    <div className="flex flex-col gap-3.5" title={data.userConfigPath || undefined}>
      {/* Minimalist Top Bar */}
      <div className="flex items-center justify-between gap-2">
        {editingRole ? (
          <GlassButton
            size="sm"
            aria-label={tr("backRoles")}
            title={tr("backRoles")}
            className="w-8 !px-0"
            onClick={() => setEditingRole(false)}
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} />
          </GlassButton>
        ) : (
          <span />
        )}
        <GlassButton
          size="sm"
          material="tinted"
          aria-label={tr("btnAddRole")}
          title={tr("btnAddRole")}
          disabled={saving}
          className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
          icon={<HugeiconsIcon icon={Add01Icon} />}
          iconPosition="start"
          onClick={() => {
            setAddFormOpen((v) => !v);
            setAddError("");
          }}
        >
          {tr("btnAddRole")}
        </GlassButton>
      </div>

      {/* Add Role Inline Card */}
      {addFormOpen && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-primary)]/40 bg-[var(--lg-primary)]/[0.04] p-4">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-[13.5px] font-semibold">{tr("newRoleTitle")}</strong>
            <button
              type="button"
              aria-label={tr("btnCancel")}
              title={tr("btnCancel")}
              onClick={() => setAddFormOpen(false)}
              className="grid size-7 cursor-pointer place-items-center rounded-full text-[var(--lg-muted-fg)] transition-colors hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("fieldRoleId")}</span>
              <GlassInput
                size="sm"
                value={newRoleId}
                onValueChange={setNewRoleId}
                placeholder={tr("roleIdPlaceholder")}
                maxLength={48}
                className="!w-full font-mono"
              />
            </label>

            <div className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("fieldBackend")}</span>
              <GlassFilterDropdown
                fullWidth
                align="start"
                disabled={saving}
                value={newRoleBackend}
                onValueChange={setNewRoleBackend}
                triggerIcon={<BackendLogo backend={newRoleBackend} className="size-3.5" />}
                triggerLabel={
                  data.backends?.find((b) => b.name === newRoleBackend)?.display_name || newRoleBackend
                }
                ariaLabel={tr("fieldBackend")}
                options={(data.backends || []).map((b) => ({
                  value: b.name,
                  label: b.display_name || b.name,
                  icon: <BackendLogo backend={b.name} className="size-3.5" />,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("fieldRolePreset")}</span>
              <GlassFilterDropdown
                fullWidth
                align="start"
                disabled={saving}
                value={newRolePreset}
                onValueChange={(v) => setNewRolePreset(v as "blank" | "reviewer" | "implementer")}
                triggerLabel={
                  newRolePreset === "blank"
                    ? tr("presetBlank")
                    : newRolePreset === "reviewer"
                      ? tr("presetCopyReviewer")
                      : tr("presetCopyImplementer")
                }
                ariaLabel={tr("fieldRolePreset")}
                options={[
                  { value: "blank", label: tr("presetBlank") },
                  { value: "reviewer", label: tr("presetCopyReviewer") },
                  { value: "implementer", label: tr("presetCopyImplementer") },
                ]}
              />
            </div>
          </div>

          <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
            <span>{tr("fieldRoleDesc")}</span>
            <GlassInput
              size="sm"
              value={newRoleDesc}
              onValueChange={setNewRoleDesc}
              placeholder={tr("roleDescPlaceholder")}
              maxLength={200}
              className="!w-full"
            />
          </label>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--lg-kind-removed)]">{addError}</span>
            <GlassButton
              size="sm"
              material="tinted"
              disabled={saving}
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              onClick={() => void handleCreateRole()}
            >
              {saving ? tr("roleCreating") : tr("btnCreateRole")}
            </GlassButton>
          </div>
        </div>
      )}

      {/* Minimalist Official Liquid Glass Role Cards vs Selected Role Editor */}
      {!editingRole ? (
        <div className="grid grid-cols-1 gap-4 py-1 sm:grid-cols-2">
          {roleIds.map((id) => {
            const info = data.roles[id];
            const d = drafts[id];
            const isDirty = changesSummary.dirtyRoles.has(id);
            const emoji = d?.icon || BUILTIN_ROLE_META[id]?.emoji || "🤖";
            const backendName = d?.backend || "codex";
            const backendDisplay =
              data.backends?.find((b) => b.name === backendName)?.display_name || backendName;
            const cat = catalogs.find((c) => c.name === backendName);
            const modelHit = cat?.models.find((m) => m.id === d?.model);
            const modelText =
              modelHit?.label || modelHit?.displayName || d?.model || tr("roleModelUnset");
            const effortText = formatEffortLabel(d?.effort, tr);
            const roundsText = d?.max_rounds
              ? `${tr("fieldMaxRounds")} ${d.max_rounds}`
              : tr("unlimitedPlaceholder");

            return (
              <GlassCard
                key={id}
                role="group"
                aria-label={roleLabel(id)}
                optics={ROLE_CARD_OPTICS}
                onClick={() => {
                  setSelectedRoleId(id);
                  setEditingRole(true);
                }}
                className="group flex cursor-pointer flex-col justify-between gap-4 rounded-[26px] p-5 transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-10 shrink-0 place-items-center rounded-2xl bg-current/[0.05] text-[20px] leading-none"
                    >
                      {emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isDirty && <span className="size-1.5 shrink-0 rounded-full bg-[var(--lg-primary)]" />}
                        <strong
                          className={`truncate text-[14.5px] font-semibold tracking-[-0.015em] ${
                            info?.builtin ? "" : "font-mono text-[13.5px]"
                          }`}
                        >
                          {roleLabel(id)}
                        </strong>
                      </div>
                      <span className="mt-0.5 inline-flex items-center gap-1.5 text-[12px] opacity-65">
                        <BackendLogo backend={backendName} className="size-3.5 shrink-0" />
                        <span className="truncate font-medium">{backendDisplay}</span>
                      </span>
                    </div>
                  </div>

                  <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                      icon={<HugeiconsIcon icon={Edit02Icon} />}
                      iconPosition="start"
                      onClick={() => {
                        setSelectedRoleId(id);
                        setEditingRole(true);
                      }}
                    >
                      {tr("btnEditRole")}
                    </GlassButton>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-current/[0.08] pt-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className="max-w-[180px] truncate rounded-full bg-current/[0.06] px-2.5 py-0.5 font-mono text-[11px] font-medium"
                      title={d?.model || tr("roleModelUnset")}
                    >
                      {modelText}
                    </span>
                    <span className="rounded-full bg-[var(--lg-primary)]/12 px-2.5 py-0.5 text-[11px] font-medium text-[var(--lg-primary)]">
                      {effortText}
                    </span>
                  </div>
                  <span className="text-[11px] opacity-50" title={tr("fieldMaxRounds")}>
                    {roundsText}
                  </span>
                </div>
              </GlassCard>
            );
          })}
        </div>
      ) : roleData && draft ? (
        <div className="flex flex-col gap-3">
          {/* Card 1: Identity & Model Routing */}
          <section className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid size-8 place-items-center rounded-xl border border-[var(--lg-border)] bg-[var(--lg-muted)] text-[16px] leading-none">
                  {draft.icon || BUILTIN_ROLE_META[selectedRoleId]?.emoji || "🤖"}
                </span>
                <strong className={`text-[14px] font-semibold ${roleData.builtin ? "" : "font-mono"}`}>
                  {roleLabel(selectedRoleId)}
                </strong>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    roleData.builtin
                      ? "bg-[var(--lg-muted)] text-[var(--lg-muted-fg)]"
                      : "bg-[var(--lg-primary)]/14 text-[var(--lg-primary)]"
                  }`}
                >
                  {roleData.builtin ? tr("badgeBuiltin") : tr("badgeCustom")}
                </span>
                {roleData.has_custom_prompt && (
                  <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--lg-kind-new)]">
                    {tr("badgeCustomPrompt")}
                  </span>
                )}
                {roleData.has_custom_output_schema && (
                  <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--lg-kind-new)]">
                    {tr("badgeCustomSchema")}
                  </span>
                )}
              </div>

              {!roleData.builtin && (
                <GlassButton
                  size="sm"
                  material="tinted"
                  aria-label={tr("btnDeleteRole")}
                  title={tr("btnDeleteRole")}
                  disabled={saving}
                  className="w-8 bg-rose-600 !px-0 text-white"
                  onClick={() => void handleDeleteRole(selectedRoleId)}
                >
                  <HugeiconsIcon icon={Delete02Icon} />
                </GlassButton>
              )}
            </div>

            {roleData.builtin ? (
              <p className="m-0 text-[12px] text-[var(--lg-muted-fg)]">
                {roleHint(selectedRoleId, roleData)}
              </p>
            ) : (
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
                <span>{tr("fieldRoleDesc")}</span>
                <GlassInput
                  size="sm"
                  disabled={saving}
                  value={draft.description}
                  onValueChange={(v) => updateDraft(selectedRoleId, { description: v })}
                  placeholder={tr("roleDescPlaceholder")}
                  className="!w-full"
                />
              </label>
            )}

            {/* Emoji Icon Picker */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
                {tr("roleEmojiLabel")}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {ROLE_EMOJI_PRESETS.map((em) => {
                  const active = (draft.icon || BUILTIN_ROLE_META[selectedRoleId]?.emoji || "🤖") === em;
                  return (
                    <button
                      key={em}
                      type="button"
                      disabled={saving}
                      onClick={() => updateDraft(selectedRoleId, { icon: em })}
                      className={`grid size-8 cursor-pointer place-items-center rounded-xl border text-[16px] transition-colors ${
                        active
                          ? "border-[var(--lg-primary)] bg-[var(--lg-primary)]/14"
                          : "border-[var(--lg-border)] bg-[var(--lg-muted)] hover:border-[var(--lg-border-strong)]"
                      }`}
                    >
                      {em}
                    </button>
                  );
                })}
                <input
                  type="text"
                  maxLength={16}
                  disabled={saving}
                  value={draft.icon}
                  onChange={(e) => updateDraft(selectedRoleId, { icon: e.target.value })}
                  placeholder={BUILTIN_ROLE_META[selectedRoleId]?.emoji || "🤖"}
                  aria-label={tr("roleEmojiLabel")}
                  className="h-8 w-16 rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-bg)] px-2 text-center text-[15px] text-[var(--lg-fg)] outline-none focus:border-[var(--lg-primary)]"
                />
              </div>
            </div>

            {selectedRoleId === "dispatcher" && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
                {tr("promptDispatcherNote")}
              </div>
            )}

            <div className="flex flex-col gap-2.5 border-t border-[var(--lg-border)] pt-3">
              <span className="text-[11.5px] font-semibold text-[var(--lg-muted-fg)]">
                {tr("roleSectionTitle")}
              </span>

              <div className="flex flex-wrap items-center gap-2.5">
                <GlassButton
                  size="sm"
                  material="tinted"
                  disabled={saving}
                  onClick={() => setPickerOpen(true)}
                  icon={<HugeiconsIcon icon={ChevronDownIcon} />}
                  className="max-w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <BackendLogo backend={draft.backend} className="size-3.5 shrink-0" />
                    <span className="truncate font-semibold">{currentModelDisplay}</span>
                    <span className="border-l border-current/20 pl-1.5 text-[11.5px] font-normal opacity-75">
                      {formatEffortLabel(draft.effort, tr)}
                    </span>
                  </span>
                </GlassButton>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
                  <span>{tr("fieldMaxRounds")}</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    disabled={saving}
                    value={draft.max_rounds}
                    placeholder={tr("unlimitedPlaceholder")}
                    onChange={(e) => updateDraft(selectedRoleId, { max_rounds: e.target.value.trim() })}
                    className="h-8 rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-bg)] px-3 font-mono text-[12px] text-[var(--lg-fg)] outline-none placeholder:font-sans placeholder:text-[var(--lg-muted-fg)] focus:border-[var(--lg-primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
                  <span>{tr("fieldTimeoutSec")}</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    disabled={saving}
                    value={draft.timeout_sec}
                    onChange={(e) => updateDraft(selectedRoleId, { timeout_sec: e.target.value.trim() })}
                    className="h-8 rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-bg)] px-3 font-mono text-[12px] text-[var(--lg-fg)] outline-none focus:border-[var(--lg-primary)]"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Card 2: Role Prompt Markdown */}
          <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <strong className="text-[13px] font-semibold">{tr("promptSectionTitle")}</strong>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    draft.promptMode === "disabled"
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : draft.promptMode === "custom"
                        ? "bg-emerald-500/15 text-[var(--lg-kind-new)]"
                        : "bg-[var(--lg-muted)] text-[var(--lg-muted-fg)]"
                  }`}
                >
                  {draft.promptMode === "disabled"
                    ? tr("badgePromptDisabled")
                    : draft.promptMode === "custom"
                      ? tr("badgePromptCustom")
                      : roleData.default_prompt_text !== null
                        ? tr("badgePromptInherited")
                        : tr("badgePromptDisabled")}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {roleData.builtin && draft.promptMode !== "inherit" && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      updateDraft(selectedRoleId, {
                        promptMode: "inherit",
                        promptText: String(roleData.default_prompt_text ?? ""),
                      })
                    }
                    className="cursor-pointer rounded-lg px-2 py-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)] hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
                  >
                    {tr("btnResetPrompt")}
                  </button>
                )}
                <Switch
                  size="sm"
                  label={draft.promptMode === "disabled" ? tr("badgePromptDisabled") : tr("enabled")}
                  labelSide="left"
                  disabled={saving}
                  checked={draft.promptMode !== "disabled"}
                  onChange={(checked) => {
                    if (checked) {
                      updateDraft(selectedRoleId, {
                        promptMode: "custom",
                        promptText: String(roleData.default_prompt_text ?? ""),
                      });
                    } else {
                      updateDraft(selectedRoleId, {
                        promptMode: "disabled",
                        promptText: "",
                      });
                    }
                  }}
                />
              </div>
            </div>

            <p className="m-0 text-[12px] text-[var(--lg-muted-fg)]">{tr("promptSectionDesc")}</p>

            <textarea
              spellCheck={false}
              disabled={saving || draft.promptMode === "disabled"}
              value={draft.promptMode === "disabled" ? "" : draft.promptText}
              placeholder={
                draft.promptMode === "disabled" ? tr("promptDisabledPlaceholder") : tr("promptPlaceholder")
              }
              onChange={(e) => {
                const text = e.target.value;
                let mode: RoleDraft["promptMode"] = "custom";
                if (!text.trim() && roleData.builtin && roleData.default_prompt_text === null) {
                  mode = "inherit";
                } else if (text === String(roleData.default_prompt_text ?? "") && roleData.builtin) {
                  mode = "inherit";
                } else if (!roleData.builtin && !text.trim()) {
                  mode = "inherit";
                }
                updateDraft(selectedRoleId, { promptText: text, promptMode: mode });
              }}
              className="min-h-[140px] w-full resize-y rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-code)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--lg-fg)] outline-none focus:border-[var(--lg-primary)] disabled:opacity-50"
            />
          </section>

          {/* Card 3: Output Schema (JSON Schema) */}
          <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <strong className="text-[13px] font-semibold">{tr("schemaSectionTitle")}</strong>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    schemaCheck.ok && schemaCheck.empty
                      ? "bg-[var(--lg-muted)] text-[var(--lg-muted-fg)]"
                      : schemaCheck.ok
                        ? "bg-emerald-500/15 text-[var(--lg-kind-new)]"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  {schemaCheck.ok && schemaCheck.empty
                    ? roleData.default_output_schema
                      ? tr("badgeSchemaDefault")
                      : tr("badgeSchemaNone")
                    : tr("badgeSchemaCustom")}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <GlassFilterDropdown
                  align="end"
                  disabled={saving}
                  value=""
                  onValueChange={(tplKey) => {
                    const tpl =
                      tplKey === "review"
                        ? data.schemaTemplates?.review
                        : tplKey === "delegate"
                          ? data.schemaTemplates?.delegate
                          : data.schemaTemplates?.basic;
                    if (tpl) {
                      updateDraft(selectedRoleId, {
                        schemaText: JSON.stringify(tpl, null, 2),
                      });
                    }
                  }}
                  triggerLabel={tr("schemaTemplateLabel")}
                  ariaLabel={tr("schemaTemplateLabel")}
                  options={[
                    ...(data.schemaTemplates?.review
                      ? [{ value: "review", label: tr("schemaTemplateReview") }]
                      : []),
                    ...(data.schemaTemplates?.delegate
                      ? [{ value: "delegate", label: tr("schemaTemplateDelegate") }]
                      : []),
                    ...(data.schemaTemplates?.basic
                      ? [{ value: "basic", label: tr("schemaTemplateBasic") }]
                      : []),
                  ]}
                />

                <GlassButton
                  size="sm"
                  disabled={saving || !schemaCheck.ok || schemaCheck.empty}
                  onClick={() => {
                    if (schemaCheck.ok && !schemaCheck.empty && schemaCheck.parsed) {
                      updateDraft(selectedRoleId, {
                        schemaText: JSON.stringify(schemaCheck.parsed, null, 2),
                      });
                    }
                  }}
                >
                  {tr("btnFormatJson")}
                </GlassButton>

                {!schemaCheck.empty && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => updateDraft(selectedRoleId, { schemaText: "" })}
                    className="cursor-pointer rounded-lg px-2 py-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)] hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
                  >
                    {tr("btnResetSchema")}
                  </button>
                )}
              </div>
            </div>

            <p className="m-0 text-[12px] text-[var(--lg-muted-fg)]">{tr("schemaSectionDesc")}</p>

            <textarea
              spellCheck={false}
              disabled={saving}
              value={draft.schemaText}
              placeholder={tr("schemaPlaceholder")}
              onChange={(e) => updateDraft(selectedRoleId, { schemaText: e.target.value })}
              className="min-h-[168px] w-full resize-y rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-code)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--lg-fg)] outline-none focus:border-[var(--lg-primary)]"
            />

            <p
              className={`m-0 text-[11.5px] ${
                schemaCheck.ok && schemaCheck.empty
                  ? "text-[var(--lg-muted-fg)]"
                  : schemaCheck.ok
                    ? "text-[var(--lg-kind-new)]"
                    : "text-[var(--lg-kind-removed)]"
              }`}
            >
              {schemaCheck.ok && schemaCheck.empty
                ? tr("schemaInheritedPreview")
                : schemaCheck.ok
                  ? schemaCheck.requiredCount > 0
                    ? tr("schemaValidSummary", { n: schemaCheck.requiredCount })
                    : tr("schemaValidSimple")
                  : schemaCheck.kind === "json"
                    ? tr("schemaInvalidJson", { msg: schemaCheck.message })
                    : tr("schemaInvalidShape", { msg: schemaCheck.message })}
            </p>
          </section>
        </div>
      ) : null}

      {/* Footer Save Bar — shown only when editing or when unsaved edits exist */}
      {(editingRole || changesSummary.count > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-3">
          <div className="flex items-center gap-2">
            {changesSummary.count > 0 ? (
              <span className="rounded-full border border-[var(--lg-primary)]/35 bg-[var(--lg-primary)]/12 px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--lg-primary)]">
                {tr("roleUnsavedCount", { n: changesSummary.count })}
              </span>
            ) : (
              <span className="text-[12px] text-[var(--lg-muted-fg)]">{tr("roleNoChanges")}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {changesSummary.count > 0 && (
              <GlassButton
                size="sm"
                disabled={saving}
                onClick={() => resetDraftsFromData(data)}
              >
                {tr("roleReset")}
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              disabled={saving || changesSummary.count === 0 || changesSummary.errors.length > 0}
              icon={<HugeiconsIcon icon={Tick02Icon} />}
              iconPosition="start"
              onClick={() => void handleSave()}
            >
              {saving ? tr("roleSaving") : tr("roleSave")}
            </GlassButton>
          </div>
        </div>
      )}

      {/* Model Config Dialog for Selected Role */}
      {selectedPickerValue && (
        <ModelPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          role
          value={selectedPickerValue}
          catalogs={catalogs}
          onRefresh={async () => {
            await load({ forceRefresh: true });
          }}
          onOpenAgentSettings={onOpenAgentSettings}
          onApply={(next) => {
            updateDraft(selectedRoleId, {
              backend: next.backend,
              model: next.model,
              effort: next.effort,
            });
          }}
          tr={tr}
        />
      )}

      {/* Delete Role Alert Dialog */}
      <GlassDialog alert controller={askDelete.controller}>
        <GlassDialogContent>
          <GlassDialogIcon>
            <HugeiconsIcon icon={Delete02Icon} />
          </GlassDialogIcon>
          <GlassDialogTitle>{tr("deleteRoleTitle", { name: selectedRoleId })}</GlassDialogTitle>
          <GlassDialogDescription>{tr("deleteRoleDesc", { name: selectedRoleId })}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>{tr("btnCancelDelete")}</GlassDialogClose>
            <GlassDialogClose variant="destructive" value="confirm">
              {tr("btnConfirmDeleteRole")}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
