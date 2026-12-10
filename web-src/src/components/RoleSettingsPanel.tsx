import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowLeft02Icon,
  Cancel01Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  Delete02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
} from "@/components/liquid-glass";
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
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuTrigger,
} from "@/components/liquid-glass/glass-menu";
import { toast } from "@/components/liquid-glass/glass-toast";
import { ModelPickerDialog } from "@/components/ModelPickerDialog";
import { apiJson } from "@/lib/api";
import { BackendLogo } from "@/lib/brand-icons";
import type { BackendCatalog, ModelPickerValue, RoleServerRecord, RolesApiResponse } from "@/types";

const BUILTIN_ROLE_META: Record<string, { nameKey: string; hintKey: string; order: number }> = {
  reviewer: { nameKey: "roleReviewerName", hintKey: "roleReviewerHint", order: 0 },
  implementer: { nameKey: "roleImplementerName", hintKey: "roleImplementerHint", order: 1 },
  dispatcher: { nameKey: "roleDispatcherName", hintKey: "roleDispatcherHint", order: 2 },
};

const ROLE_NAME_RE = /^[a-z][a-z0-9_-]{0,47}$/i;
const VALID_SCHEMA_TYPES = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);

interface RoleDraft {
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
    backend: roleData.backend || "codex",
    model: roleData.model ? String(roleData.model) : "",
    effort: roleData.effort ? String(roleData.effort) : "",
    max_rounds: roleData.max_rounds !== undefined && roleData.max_rounds !== null ? String(roleData.max_rounds) : "",
    timeout_sec: roleData.timeout_sec !== undefined && roleData.timeout_sec !== null ? String(roleData.timeout_sec) : "",
    description: roleData.description ? String(roleData.description) : "",
    promptMode,
    promptText,
    schemaText,
  };
}

export function RoleSettingsPanel({
  tr,
}: {
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [data, setData] = useState<RolesApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  const [baseline, setBaseline] = useState<Record<string, RoleDraft>>({});
  const [drafts, setDrafts] = useState<Record<string, RoleDraft>>({});
  const [selectedRoleId, setSelectedRoleId] = useState("reviewer");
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

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await apiJson<RolesApiResponse>("/api/config/roles");
      setData(res);
      resetDraftsFromData(res);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [resetDraftsFromData]);

  useEffect(() => {
    void load();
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

      for (const key of ["backend", "model", "effort", "description"] as const) {
        if (draft[key].trim() !== base[key].trim()) {
          diff[key] = draft[key].trim() || null;
          roleCount++;
        }
      }
      for (const key of ["max_rounds", "timeout_sec"] as const) {
        if (draft[key].trim() !== base[key].trim()) {
          const val = draft[key].trim();
          const num = Number(val);
          if (!val || !Number.isInteger(num) || num < 1) {
            errors.push(tr("roleInvalidNumber"));
          } else {
            diff[key] = num;
          }
          roleCount++;
        }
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
      return {
        name: p.name,
        label: p.display_name || p.name,
        models: cat.models || [],
        efforts: (cat as { efforts?: string[] }).efforts || [],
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
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] p-5 text-[12.5px] text-[var(--muted-foreground)]">
        {tr("roleLoading")}
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--kind-removed)]/40 bg-[var(--kind-removed)]/10 p-4 text-[12.5px]">
        <span className="text-[var(--kind-removed)]">{loadError}</span>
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
    <div className="flex flex-col gap-3" title={data.userConfigPath || undefined}>
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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
          <span className="text-[12.5px] font-semibold text-[var(--muted-foreground)]">
            {tr("settingsTabRoles")}
          </span>
        )}
        <GlassButton
          size="sm"
          material="tinted"
          aria-label={tr("btnAddRole")}
          title={tr("btnAddRole")}
          disabled={saving}
          className="w-8 bg-[#007AFF] !px-0 text-white dark:bg-[#0A84FF]"
          onClick={() => {
            setAddFormOpen((v) => !v);
            setAddError("");
          }}
        >
          <HugeiconsIcon icon={Add01Icon} />
        </GlassButton>
      </div>

      {/* Add Role Inline Card */}
      {addFormOpen && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--primary)]/40 bg-[var(--primary)]/[0.04] p-4">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-[13.5px] font-semibold">{tr("newRoleTitle")}</strong>
            <button
              type="button"
              aria-label={tr("btnCancel")}
              title={tr("btnCancel")}
              onClick={() => setAddFormOpen(false)}
              className="grid size-7 cursor-pointer place-items-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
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

            <div className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
              <span>{tr("fieldBackend")}</span>
              <GlassMenu tempo="quick">
                <GlassButtonGroup
                  size="sm"
                  material="tinted"
                  className="w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100 [&>button]:w-full"
                >
                  <GlassMenuTrigger asChild>
                    <GlassButtonGroupItem className="w-full !justify-between !px-3">
                      <span className="truncate">
                        {data.backends?.find((b) => b.name === newRoleBackend)?.display_name || newRoleBackend}
                      </span>
                      <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 opacity-60" />
                    </GlassButtonGroupItem>
                  </GlassMenuTrigger>
                </GlassButtonGroup>
                <GlassMenuContent align="start">
                  <GlassMenuRadioGroup value={newRoleBackend} onValueChange={setNewRoleBackend}>
                    {(data.backends || []).map((b) => (
                      <GlassMenuRadioItem key={b.name} value={b.name}>
                        {b.display_name || b.name}
                      </GlassMenuRadioItem>
                    ))}
                  </GlassMenuRadioGroup>
                </GlassMenuContent>
              </GlassMenu>
            </div>

            <div className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
              <span>{tr("fieldRolePreset")}</span>
              <GlassMenu tempo="quick">
                <GlassButtonGroup
                  size="sm"
                  material="tinted"
                  className="w-full bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100 [&>button]:w-full"
                >
                  <GlassMenuTrigger asChild>
                    <GlassButtonGroupItem className="w-full !justify-between !px-3">
                      <span className="truncate">
                        {newRolePreset === "blank"
                          ? tr("presetBlank")
                          : newRolePreset === "reviewer"
                            ? tr("presetCopyReviewer")
                            : tr("presetCopyImplementer")}
                      </span>
                      <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 opacity-60" />
                    </GlassButtonGroupItem>
                  </GlassMenuTrigger>
                </GlassButtonGroup>
                <GlassMenuContent align="start">
                  <GlassMenuRadioGroup
                    value={newRolePreset}
                    onValueChange={(v) => setNewRolePreset(v as "blank" | "reviewer" | "implementer")}
                  >
                    <GlassMenuRadioItem value="blank">{tr("presetBlank")}</GlassMenuRadioItem>
                    <GlassMenuRadioItem value="reviewer">{tr("presetCopyReviewer")}</GlassMenuRadioItem>
                    <GlassMenuRadioItem value="implementer">{tr("presetCopyImplementer")}</GlassMenuRadioItem>
                  </GlassMenuRadioGroup>
                </GlassMenuContent>
              </GlassMenu>
            </div>
          </div>

          <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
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
            <span className="text-[12px] text-[var(--kind-removed)]">{addError}</span>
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

      {/* Role Overview Index vs Selected Role Editor */}
      {!editingRole ? (
        <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          {roleIds.map((id) => {
            const info = data.roles[id];
            const d = drafts[id];
            const isDirty = changesSummary.dirtyRoles.has(id);
            const routeText = [d?.backend, d?.model, d?.effort].filter(Boolean).join(" · ");
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSelectedRoleId(id);
                  setEditingRole(true);
                }}
                className="grid w-full cursor-pointer grid-cols-[minmax(100px,1fr)_minmax(0,2fr)_18px] items-center gap-3 border-b border-[var(--border)] px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-[var(--hover)]"
              >
                <span className="flex items-center gap-2">
                  {isDirty && <span className="size-1.5 rounded-full bg-[var(--primary)]" />}
                  <span className={`font-semibold text-[var(--foreground)] ${info?.builtin ? "" : "font-mono text-[12.5px]"}`}>
                    {roleLabel(id)}
                  </span>
                </span>
                <span className="truncate font-mono text-[11.5px] text-[var(--muted-foreground)]">
                  {routeText}
                </span>
                <HugeiconsIcon icon={ChevronRightIcon} className="size-4 text-[var(--muted-foreground)]" />
              </button>
            );
          })}
        </div>
      ) : roleData && draft ? (
        <div className="flex flex-col gap-3">
          {/* Card 1: Identity & Model Routing */}
          <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <strong className={`text-[14px] font-semibold ${roleData.builtin ? "" : "font-mono"}`}>
                  {roleLabel(selectedRoleId)}
                </strong>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    roleData.builtin
                      ? "bg-[var(--muted)] text-[var(--muted-foreground)]"
                      : "bg-[var(--primary)]/14 text-[var(--primary)]"
                  }`}
                >
                  {roleData.builtin ? tr("badgeBuiltin") : tr("badgeCustom")}
                </span>
                {roleData.has_custom_prompt && (
                  <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--kind-new)]">
                    {tr("badgeCustomPrompt")}
                  </span>
                )}
                {roleData.has_custom_output_schema && (
                  <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--kind-new)]">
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
              <p className="m-0 text-[12px] text-[var(--muted-foreground)]">
                {roleHint(selectedRoleId, roleData)}
              </p>
            ) : (
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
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

            {selectedRoleId === "dispatcher" && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
                {tr("promptDispatcherNote")}
              </div>
            )}

            <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-3">
              <span className="text-[11.5px] font-semibold text-[var(--muted-foreground)]">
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
                      {draft.effort || tr("optionDefault")}
                    </span>
                  </span>
                </GlassButton>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
                  <span>{tr("fieldMaxRounds")}</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    disabled={saving}
                    value={draft.max_rounds}
                    onChange={(e) => updateDraft(selectedRoleId, { max_rounds: e.target.value.trim() })}
                    className="h-8 rounded-xl border border-[var(--border-strong)] bg-[var(--background)] px-3 font-mono text-[12px] text-[var(--foreground)] outline-none focus:border-[var(--primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)]">
                  <span>{tr("fieldTimeoutSec")}</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    disabled={saving}
                    value={draft.timeout_sec}
                    onChange={(e) => updateDraft(selectedRoleId, { timeout_sec: e.target.value.trim() })}
                    className="h-8 rounded-xl border border-[var(--border-strong)] bg-[var(--background)] px-3 font-mono text-[12px] text-[var(--foreground)] outline-none focus:border-[var(--primary)]"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Card 2: Role Prompt Markdown */}
          <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <strong className="text-[13px] font-semibold">{tr("promptSectionTitle")}</strong>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    draft.promptMode === "disabled"
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : draft.promptMode === "custom"
                        ? "bg-emerald-500/15 text-[var(--kind-new)]"
                        : "bg-[var(--muted)] text-[var(--muted-foreground)]"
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
                    className="cursor-pointer rounded-lg px-2 py-1 text-[11.5px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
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

            <p className="m-0 text-[12px] text-[var(--muted-foreground)]">{tr("promptSectionDesc")}</p>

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
              className="min-h-[140px] w-full resize-y rounded-xl border border-[var(--border-strong)] bg-[var(--code)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--primary)] disabled:opacity-50"
            />
          </section>

          {/* Card 3: Output Schema (JSON Schema) */}
          <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <strong className="text-[13px] font-semibold">{tr("schemaSectionTitle")}</strong>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    schemaCheck.ok && schemaCheck.empty
                      ? "bg-[var(--muted)] text-[var(--muted-foreground)]"
                      : schemaCheck.ok
                        ? "bg-emerald-500/15 text-[var(--kind-new)]"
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
                <GlassMenu tempo="quick">
                  <GlassButtonGroup
                    size="sm"
                    material="tinted"
                    className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                  >
                    <GlassMenuTrigger asChild>
                      <GlassButtonGroupItem disabled={saving}>
                        <span>{tr("schemaTemplateLabel")}</span>
                        <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 opacity-60" />
                      </GlassButtonGroupItem>
                    </GlassMenuTrigger>
                  </GlassButtonGroup>
                  <GlassMenuContent align="end">
                    {data.schemaTemplates?.review && (
                      <GlassMenuItem
                        onSelect={() =>
                          updateDraft(selectedRoleId, {
                            schemaText: JSON.stringify(data.schemaTemplates?.review, null, 2),
                          })
                        }
                      >
                        {tr("schemaTemplateReview")}
                      </GlassMenuItem>
                    )}
                    {data.schemaTemplates?.delegate && (
                      <GlassMenuItem
                        onSelect={() =>
                          updateDraft(selectedRoleId, {
                            schemaText: JSON.stringify(data.schemaTemplates?.delegate, null, 2),
                          })
                        }
                      >
                        {tr("schemaTemplateDelegate")}
                      </GlassMenuItem>
                    )}
                    {data.schemaTemplates?.basic && (
                      <GlassMenuItem
                        onSelect={() =>
                          updateDraft(selectedRoleId, {
                            schemaText: JSON.stringify(data.schemaTemplates?.basic, null, 2),
                          })
                        }
                      >
                        {tr("schemaTemplateBasic")}
                      </GlassMenuItem>
                    )}
                  </GlassMenuContent>
                </GlassMenu>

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
                    className="cursor-pointer rounded-lg px-2 py-1 text-[11.5px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
                  >
                    {tr("btnResetSchema")}
                  </button>
                )}
              </div>
            </div>

            <p className="m-0 text-[12px] text-[var(--muted-foreground)]">{tr("schemaSectionDesc")}</p>

            <textarea
              spellCheck={false}
              disabled={saving}
              value={draft.schemaText}
              placeholder={tr("schemaPlaceholder")}
              onChange={(e) => updateDraft(selectedRoleId, { schemaText: e.target.value })}
              className="min-h-[168px] w-full resize-y rounded-xl border border-[var(--border-strong)] bg-[var(--code)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--primary)]"
            />

            <p
              className={`m-0 text-[11.5px] ${
                schemaCheck.ok && schemaCheck.empty
                  ? "text-[var(--muted-foreground)]"
                  : schemaCheck.ok
                    ? "text-[var(--kind-new)]"
                    : "text-[var(--kind-removed)]"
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

      {/* Footer Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
        <div className="flex items-center gap-2">
          {changesSummary.count > 0 ? (
            <span className="rounded-full border border-[var(--primary)]/35 bg-[var(--primary)]/12 px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--primary)]">
              {tr("roleUnsavedCount", { n: changesSummary.count })}
            </span>
          ) : (
            <span className="text-[12px] text-[var(--muted-foreground)]">{tr("roleNoChanges")}</span>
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

      {/* Model Config Dialog for Selected Role */}
      {selectedPickerValue && (
        <ModelPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          role
          value={selectedPickerValue}
          catalogs={catalogs}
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
