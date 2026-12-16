import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ChevronDownIcon,
  FlashIcon,
  Refresh01Icon,
  Route02Icon,
  Search01Icon,
  Shield01Icon,
  StarIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { BackendLogo } from "@/lib/brand-icons";
import { formatEffortLabel, formatPolicyLabel, formatSandboxLabel, formatServiceTierLabel } from "@/lib/formatters";
import type { BackendCatalog, ModelInfo, ModelPickerValue, OptionItem } from "@/types";

const FAVORITES_STORAGE_KEY = "agy-orch.model-favorites.v1";

function loadFavorites(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY) || "[]");
    if (Array.isArray(raw)) return new Set(raw.filter((v): v is string => typeof v === "string"));
  } catch {
    // ignore
  }
  return new Set();
}

function saveFavorites(next: Set<string>): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...next]));
  } catch {
    // ignore
  }
}

const starKey = (backend: string, model: string) => JSON.stringify([backend, model]);

export interface ModelPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role?: boolean;
  value: ModelPickerValue;
  catalogs: BackendCatalog[];
  sandboxes?: OptionItem[];
  policies?: OptionItem[];
  onRefresh?: () => Promise<void>;
  onOpenAgentSettings?: () => void;
  onApply: (next: ModelPickerValue) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function ModelPickerDialog({
  open,
  onOpenChange,
  role = false,
  value,
  catalogs,
  sandboxes = [],
  policies = [],
  onRefresh,
  onOpenAgentSettings,
  onApply,
  tr,
}: ModelPickerDialogProps) {
  const [draft, setDraft] = useState<ModelPickerValue>(value);
  const [filter, setFilter] = useState<string | null>(value.backend || catalogs[0]?.name || "codex");
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(false);
  const [extraPane, setExtraPane] = useState<"" | "tier" | "access">("");
  const [refreshing, setRefreshing] = useState(false);
  const [stars, setStars] = useState<Set<string>>(() => loadFavorites());
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setDraft({ ...value });
    const initialFilter = value.backend || catalogs[0]?.name || "codex";
    setFilter(initialFilter);
    const catModels = catalogs.find((c) => c.name === initialFilter)?.models || [];
    setManual(Boolean(role && value.model && !catModels.some((m) => m.id === value.model)));
    setQuery("");
    setExtraPane("");
  }, [open, value, catalogs, role]);

  const activeCatalog = useMemo(
    () => catalogs.find((c) => c.name === draft.backend) || catalogs[0],
    [catalogs, draft.backend],
  );

  const activeModelInfo: ModelInfo | undefined = useMemo(() => {
    const id = draft.model || (!manual && activeCatalog?.defaults?.model);
    return (activeCatalog?.models || []).find((m) => m.id === id);
  }, [activeCatalog, draft.model, manual]);

  const supportedEfforts = useMemo(() => {
    if (activeModelInfo && Array.isArray(activeModelInfo.efforts)) return activeModelInfo.efforts;
    return activeCatalog?.efforts || [];
  }, [activeModelInfo, activeCatalog]);

  const effortOptions = useMemo(() => {
    const base = supportedEfforts.map((id) => ({ value: id, label: formatEffortLabel(id, tr) }));
    if (role) base.unshift({ value: "", label: tr("optionDefault") });
    if (draft.effort && !base.some((o) => o.value === draft.effort)) {
      base.push({ value: draft.effort, label: formatEffortLabel(draft.effort, tr) });
    }
    return base;
  }, [supportedEfforts, role, draft.effort, tr]);

  const tiers = useMemo(() => {
    const list = activeModelInfo?.serviceTiers?.length
      ? activeModelInfo.serviceTiers.map((t) => ({
          id: t.id,
          label: formatServiceTierLabel(t.id, t.label || t.name, tr),
        }))
      : [{ id: "default", label: tr("modelStandard") }];
    if (draft.serviceTier && !list.some((t) => t.id === draft.serviceTier)) {
      list.push({ id: draft.serviceTier, label: formatServiceTierLabel(draft.serviceTier, draft.serviceTier, tr) });
    }
    return list;
  }, [activeModelInfo, draft.serviceTier, tr]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Array<{ backend: string; id: string; label: string; favorite: boolean; checked: boolean }> = [];
    for (const b of catalogs) {
      if (filter !== null && filter !== b.name) continue;
      const headlessDsh = role && b.name === "dsh";
      const models: Array<{ id: string; label: string }> = (headlessDsh ? [] : b.models || []).map((m) => ({
        id: m.id,
        label: m.label || m.displayName || m.id,
      }));
      if (!headlessDsh && value.backend === b.name && value.model && !models.some((m) => m.id === value.model)) {
        models.push({ id: value.model, label: value.model });
      }
      if (role && filter !== null) {
        models.unshift({
          id: "",
          label: !headlessDsh && b.defaults?.model
            ? tr("optionDefaultWithVal", { val: b.defaults.model })
            : tr("optionDefault"),
        });
      }
      for (const m of models) {
        const favorite = stars.has(starKey(b.name, m.id));
        if (filter === null && !favorite) continue;
        if (q && ![m.label, m.id].some((v) => v.toLowerCase().includes(q))) continue;
        out.push({
          backend: b.name,
          id: m.id,
          label: m.label,
          favorite,
          checked: !manual && draft.backend === b.name && draft.model === m.id,
        });
      }
    }
    return out;
  }, [catalogs, filter, query, value, role, stars, manual, draft.backend, draft.model, tr]);

  const pickModel = (backend: string, modelId: string, custom = false) => {
    const cat = catalogs.find((c) => c.name === backend);
    const mInfo = (cat?.models || []).find((m) => m.id === modelId);
    const nextEfforts = mInfo && Array.isArray(mInfo.efforts) ? mInfo.efforts : cat?.efforts || [];
    let nextEffort = draft.effort;
    if (nextEfforts.length === 0) {
      nextEffort = "";
    } else if (draft.backend !== backend || !nextEfforts.includes(nextEffort)) {
      nextEffort = role ? "" : mInfo?.defaultEffort || nextEfforts[0] || "";
    }
    let nextTier = draft.serviceTier || "default";
    if (!role && !mInfo?.serviceTiers?.some((t) => t.id === nextTier)) {
      nextTier = "default";
    }
    setManual(custom);
    setExtraPane("");
    setDraft((prev) => ({
      ...prev,
      backend,
      model: modelId,
      effort: role && backend === "dsh" ? "" : nextEffort,
      ...(role ? {} : { serviceTier: nextTier }),
    }));
  };

  const toggleStar = (backend: string, modelId: string) => {
    const key = starKey(backend, modelId);
    setStars((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      saveFavorites(next);
      return next;
    });
  };

  const changed = (Object.keys(value) as Array<keyof ModelPickerValue>).some((k) => value[k] !== draft[k]);
  const canApply = !(manual && !draft.model.trim()) && changed;

  const accessLabel = (item: OptionItem) => {
    const sb = formatSandboxLabel(item.id, tr);
    if (sb !== item.id) return sb;
    const pol = formatPolicyLabel(item.id, tr);
    if (pol !== item.id) return pol;
    return item.label || item.id;
  };

  const activeTierLabel = tiers.find((t) => t.id === draft.serviceTier)?.label || tr("modelStandard");
  const activeSandboxObj = sandboxes.find((s) => s.id === draft.sandbox) || { id: draft.sandbox || "read-only" };

  return (
    <GlassDialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <GlassDialogContent className="!w-[min(32rem,calc(100%-1.5rem))] !max-h-[86dvh] !gap-3 !px-4 !pt-5 overflow-x-hidden">
        <div className="flex items-center justify-between gap-2">
          <GlassDialogTitle>{tr("modelConfig")}</GlassDialogTitle>
          <div className="flex items-center gap-1.5">
            {onOpenAgentSettings && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onOpenAgentSettings();
                }}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-dashed border-[var(--lg-border-strong)] bg-current/[0.03] px-2.5 text-[11.5px] font-medium text-[var(--lg-muted-fg)] transition-colors hover:border-[var(--lg-primary)]/50 hover:text-[var(--lg-primary)]"
              >
                <HugeiconsIcon icon={Add01Icon} className="size-3.5" />
                <span>{tr("manageAgents")}</span>
              </button>
            )}
            {onRefresh && (
              <GlassButton
                size="sm"
                aria-label={tr("refresh")}
                title={tr("refresh")}
                disabled={refreshing}
                className="w-8 !px-0"
                onClick={async () => {
                  setRefreshing(true);
                  try {
                    await onRefresh();
                  } finally {
                    setRefreshing(false);
                  }
                }}
              >
                <HugeiconsIcon icon={Refresh01Icon} />
              </GlassButton>
            )}
          </div>
        </div>

        {/* Search Input */}
        <GlassInput
          size="sm"
          type="search"
          aria-label={tr("modelSearch")}
          placeholder={tr("modelSearch")}
          clearLabel={tr("clearSearch")}
          value={query}
          onValueChange={setQuery}
          start={<HugeiconsIcon icon={Search01Icon} />}
          className="!w-full"
        />

        {/* Backend Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr("fieldBackend")}>
          <button
            type="button"
            aria-pressed={filter === null}
            onClick={() => {
              setFilter(null);
              setQuery("");
            }}
            className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
              filter === null
                ? "border-[var(--lg-primary)]/50 bg-[var(--lg-primary)]/14 text-[var(--lg-primary)]"
                : "border-[var(--lg-border)] bg-current/5 text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]"
            }`}
          >
            <HugeiconsIcon icon={StarIcon} className="size-3.5" />
            {filter === null && <span>{tr("modelFavorites")}</span>}
          </button>

          <span className="mx-0.5 h-4 w-px shrink-0 bg-current/15" />

          {catalogs.map((b) => {
            const active = filter === b.name;
            return (
              <button
                key={b.name}
                type="button"
                aria-pressed={active}
                title={b.label}
                onClick={() => {
                  setFilter(b.name);
                  setQuery("");
                }}
                className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
                  active
                    ? "border-[var(--lg-primary)]/50 bg-[var(--lg-primary)]/14 text-[var(--lg-primary)]"
                    : "border-[var(--lg-border)] bg-current/5 text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]"
                }`}
              >
                <BackendLogo backend={b.name} className="size-3.5" />
                <span>{b.label}</span>
                {b.acpAvailable && (
                  <span className="rounded bg-current/10 px-1 py-0.2 font-mono text-[9.5px] opacity-80">
                    {tr("acpBadge")}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Model List */}
        <div className="modal-body flex min-h-0 max-h-[210px] min-w-0 flex-col gap-1 overflow-x-hidden overflow-y-auto rounded-2xl border border-current/10 bg-current/[0.03] p-1.5">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-5 text-center">
              <p className="m-0 text-[12.5px] opacity-65">
                {tr(filter === null && !query ? "modelNoFavorites" : "modelNoResults")}
              </p>
              {filter !== null && onOpenAgentSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenAgentSettings();
                  }}
                  className="cursor-pointer rounded-full border border-[var(--lg-primary)]/40 bg-[var(--lg-primary)]/10 px-3 py-1 text-[12px] font-medium text-[var(--lg-primary)] hover:bg-[var(--lg-primary)]/18"
                >
                  {tr("manageAgents")}
                </button>
              )}
            </div>
          ) : (
            rows.map((r) => (
              <div
                key={`${r.backend}:${r.id}`}
                className={`grid grid-cols-[minmax(0,1fr)_30px] items-center gap-1 rounded-xl px-1.5 py-0.5 transition-colors ${
                  r.checked ? "bg-[var(--lg-primary)]/14" : "hover:bg-current/6"
                }`}
              >
                <button
                  type="button"
                  aria-pressed={r.checked}
                  onClick={() => pickModel(r.backend, r.id, false)}
                  className="grid min-h-[34px] w-full cursor-pointer grid-cols-[20px_minmax(0,1fr)_18px] items-center gap-2 px-1 text-left text-[12.5px]"
                >
                  <BackendLogo backend={r.id ? r.backend : "default"} className="size-4" />
                  <span className="truncate font-medium">{r.label}</span>
                  {r.checked && <HugeiconsIcon icon={Tick02Icon} className="size-4 text-[var(--lg-primary)]" />}
                </button>
                {r.id ? (
                  <button
                    type="button"
                    aria-pressed={r.favorite}
                    aria-label={tr(r.favorite ? "modelUnstar" : "modelStar", { val: r.label })}
                    onClick={() => toggleStar(r.backend, r.id)}
                    className={`grid size-7 cursor-pointer place-items-center rounded-lg transition-opacity ${
                      r.favorite ? "text-amber-500 opacity-100" : "opacity-40 hover:opacity-100"
                    }`}
                  >
                    <HugeiconsIcon icon={StarIcon} className={`size-3.5 ${r.favorite ? "fill-current" : ""}`} />
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))
          )}

          {role && filter !== null && filter !== "dsh" && (
            <button
              type="button"
              onClick={() => pickModel(filter, query.trim(), true)}
              className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12px] font-medium text-[var(--lg-primary)] hover:bg-current/6"
            >
              <HugeiconsIcon icon={Add01Icon} className="size-3.5" />
              <span>{tr("optionCustomModel")}</span>
            </button>
          )}
        </div>

        {/* Active Route Caption + Manual Override + Effort */}
        <div className="flex min-w-0 flex-col gap-2.5 border-t border-current/10 pt-2.5">
          <div className="flex items-center gap-2 text-[11.5px] opacity-75">
            <HugeiconsIcon icon={Route02Icon} className="size-3.5 shrink-0" />
            <code className="min-w-0 flex-1 truncate font-mono">
              {draft.model || tr(manual ? "optionCustomModel" : "optionDefault")}
            </code>
            <span className="shrink-0 font-medium">{activeCatalog?.label || draft.backend}</span>
          </div>

          {manual && (
            <label className="flex flex-col gap-1 text-[11.5px] opacity-80">
              <span>{tr("fieldModel")}</span>
              <input
                type="text"
                autoComplete="off"
                value={draft.model}
                onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value.trim() }))}
                placeholder={tr("customModelPlaceholder")}
                className="h-8 rounded-xl border border-current/15 bg-current/6 px-3 font-mono text-[12px] outline-none focus:border-[var(--lg-primary)]"
              />
            </label>
          )}

          {role && draft.backend === "dsh" ? null : effortOptions.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[11.5px] font-medium opacity-70">{tr("fieldEffort")}</span>
              <GlassTabs
                key={`picker-effort-${draft.backend}-${effortOptions.map((o) => o.value).join(",")}`}
                aria-label={tr("fieldEffort")}
                size="sm"
                value={draft.effort}
                onValueChange={(v) => setDraft((prev) => ({ ...prev, effort: v }))}
                options={effortOptions}
                className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1 [&>[role=radio]]:!text-[11px]"
              />
            </div>
          ) : role ? (
            <label className="flex flex-col gap-1 text-[11.5px] opacity-80">
              <span>{tr("fieldEffort")}</span>
              <input
                type="text"
                value={draft.effort}
                onChange={(e) => setDraft((prev) => ({ ...prev, effort: e.target.value.trim() }))}
                placeholder={tr("optionDefault")}
                className="h-8 rounded-xl border border-current/15 bg-current/6 px-3 font-mono text-[12px] outline-none focus:border-[var(--lg-primary)]"
              />
            </label>
          ) : null}

          {!role && draft.backend === "dsh" && <span>{tr("dshPermissions")}</span>}
          {!role && draft.backend !== "dsh" && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-expanded={extraPane === "tier"}
                  onClick={() => setExtraPane((p) => (p === "tier" ? "" : "tier"))}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                    extraPane === "tier"
                      ? "border-[var(--lg-primary)]/50 bg-[var(--lg-primary)]/14 text-[var(--lg-primary)]"
                      : "border-current/15 bg-current/5 hover:bg-current/10"
                  }`}
                >
                  <HugeiconsIcon icon={FlashIcon} className="size-3.5" />
                  <span>{activeTierLabel}</span>
                </button>
                <button
                  type="button"
                  aria-expanded={extraPane === "access"}
                  onClick={() => setExtraPane((p) => (p === "access" ? "" : "access"))}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                    extraPane === "access"
                      ? "border-[var(--lg-primary)]/50 bg-[var(--lg-primary)]/14 text-[var(--lg-primary)]"
                      : "border-current/15 bg-current/5 hover:bg-current/10"
                  }`}
                >
                  <HugeiconsIcon icon={Shield01Icon} className="size-3.5" />
                  <span>{accessLabel(activeSandboxObj)}</span>
                  <HugeiconsIcon icon={ChevronDownIcon} className="size-3.5 opacity-60" />
                </button>
              </div>

              {extraPane === "tier" && (
                <div className="flex min-w-0 flex-col gap-1.5 pt-1">
                  <span className="text-[11.5px] font-medium opacity-70">{tr("labelServiceTier")}</span>
                  <GlassTabs
                    aria-label={tr("labelServiceTier")}
                    size="sm"
                    value={draft.serviceTier || "default"}
                    onValueChange={(v) => setDraft((prev) => ({ ...prev, serviceTier: v }))}
                    options={tiers.map((t) => ({ value: t.id, label: t.label }))}
                    className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1.5 [&>[role=radio]]:!text-[11.5px]"
                  />
                </div>
              )}

              {extraPane === "access" && (
                <div className="flex min-w-0 flex-col gap-2.5 pt-1">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-[11.5px] font-medium opacity-70">{tr("labelSandbox")}</span>
                    <GlassTabs
                      aria-label={tr("labelSandbox")}
                      size="sm"
                      value={draft.sandbox || "read-only"}
                      onValueChange={(v) => setDraft((prev) => ({ ...prev, sandbox: v }))}
                      options={sandboxes.map((s) => ({ value: s.id, label: accessLabel(s) }))}
                      className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1.5 [&>[role=radio]]:!text-[11.5px]"
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-[11.5px] font-medium opacity-70">{tr("labelApprovalPolicy")}</span>
                    <GlassTabs
                      aria-label={tr("labelApprovalPolicy")}
                      size="sm"
                      value={draft.approvalPolicy || "on-request"}
                      onValueChange={(v) => setDraft((prev) => ({ ...prev, approvalPolicy: v }))}
                      options={policies.map((p) => ({ value: p.id, label: accessLabel(p) }))}
                      className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1.5 [&>[role=radio]]:!text-[11.5px]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>{tr("btnCancel")}</GlassDialogClose>
          <GlassDialogClose
            variant="solid"
            disabled={!canApply}
            onClick={() => {
              if (!canApply) return;
              onApply({ ...draft });
            }}
          >
            {tr(role ? "modelApplyRole" : "modelApply")}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
