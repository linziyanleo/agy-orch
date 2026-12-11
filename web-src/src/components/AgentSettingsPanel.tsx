import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  Edit02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useCallback, useEffect, useState } from "react";
import { GlassFilterDropdown } from "@/components/GlassFilterDropdown";
import { GlassLoading } from "@/components/GlassLoading";
import { GlassButton } from "@/components/liquid-glass";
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
import { apiJson } from "@/lib/api";
import { BackendLogo } from "@/lib/brand-icons";
import { fetchAgentsConfig, getCachedAgents, setCachedAgents } from "@/lib/config-cache";
import type { BackendProfileRecord, BackendsApiResponse } from "@/types";

const AGENT_ID_RE = /^[a-z][a-z0-9_-]{0,47}$/i;

interface AgentFormDraft {
  name: string;
  display_name: string;
  binary: string;
  output_protocol: "codex-jsonl" | "jsonl-generic" | "plain-text";
  prompt_mode: "arg" | "stdin";
  base_args_text: string;
  model_flag: string;
  effort_flag: string;
  sandbox_flag: string;
  default_model: string;
  acp_binary: string;
  acp_args_text: string;
  editingExisting: boolean;
}

const EMPTY_DRAFT: AgentFormDraft = {
  name: "",
  display_name: "",
  binary: "",
  output_protocol: "jsonl-generic",
  prompt_mode: "arg",
  base_args_text: "",
  model_flag: "--model",
  effort_flag: "",
  sandbox_flag: "",
  default_model: "",
  acp_binary: "",
  acp_args_text: "",
  editingExisting: false,
};

function draftFromBackend(b: BackendProfileRecord): AgentFormDraft {
  return {
    name: b.name,
    display_name: b.display_name || b.displayName || b.name,
    binary: b.binary || b.name,
    output_protocol: (b.output_protocol as AgentFormDraft["output_protocol"]) || "jsonl-generic",
    prompt_mode: b.exec?.prompt_mode === "stdin" ? "stdin" : "arg",
    base_args_text: (b.exec?.base_args || []).join(" "),
    model_flag: b.exec?.model_flag || "",
    effort_flag: b.exec?.effort_flag || "",
    sandbox_flag: b.exec?.sandbox_flag || "",
    default_model: b.defaults?.model || "",
    acp_binary: b.acp?.binary || "",
    acp_args_text: (b.acp?.args || []).join(" "),
    editingExisting: true,
  };
}

export function AgentSettingsPanel({
  onAgentsChanged,
  tr,
}: {
  onAgentsChanged?: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const initialCached = getCachedAgents();
  const [data, setData] = useState<BackendsApiResponse | null>(() => initialCached);
  const [loading, setLoading] = useState(() => !initialCached);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<AgentFormDraft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState("");
  const [deletingName, setDeletingName] = useState("");
  const [askDelete] = useState(() => createConfirm());

  const load = useCallback(async ({ forceRefresh = false } = {}) => {
    if (!forceRefresh) {
      const cached = getCachedAgents();
      if (cached) {
        setData(cached);
        setLoading(false);
        return;
      }
    }
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetchAgentsConfig({ forceRefresh });
      setData(res);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getCachedAgents()) {
      void load();
    }
  }, [load]);

  const applyTemplate = (kind: "acp" | "claude" | "codex" | "plain") => {
    if (kind === "acp") {
      setDraft((prev) => ({
        ...prev,
        name: prev.editingExisting ? prev.name : prev.name || "my-acp-agent",
        display_name: prev.display_name || "Custom ACP Agent",
        binary: prev.binary || "my-agent",
        output_protocol: "jsonl-generic",
        prompt_mode: "arg",
        base_args_text: "",
        model_flag: "--model",
        effort_flag: "",
        sandbox_flag: "",
        acp_binary: "",
        acp_args_text: "acp",
      }));
    } else if (kind === "claude") {
      setDraft((prev) => ({
        ...prev,
        name: prev.editingExisting ? prev.name : prev.name || "claude-custom",
        display_name: prev.display_name || "Claude Code",
        binary: "claude",
        output_protocol: "jsonl-generic",
        prompt_mode: "arg",
        base_args_text: "-p --output-format stream-json --verbose",
        model_flag: "--model",
        effort_flag: "--effort",
        sandbox_flag: "--permission-mode",
        acp_binary: "claude-agent-acp",
        acp_args_text: "",
      }));
    } else if (kind === "codex") {
      setDraft((prev) => ({
        ...prev,
        name: prev.editingExisting ? prev.name : prev.name || "codex-custom",
        display_name: prev.display_name || "Codex",
        binary: "codex",
        output_protocol: "codex-jsonl",
        prompt_mode: "stdin",
        base_args_text: "exec --json --skip-git-repo-check",
        model_flag: "-m",
        effort_flag: "model_reasoning_effort",
        sandbox_flag: "-s",
        acp_binary: "codex-acp",
        acp_args_text: "",
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        name: prev.editingExisting ? prev.name : prev.name || "my-agent",
        display_name: prev.display_name || "Custom CLI Agent",
        binary: prev.binary || "my-agent",
        output_protocol: "plain-text",
        prompt_mode: "arg",
        base_args_text: "",
        model_flag: "--model",
        effort_flag: "",
        sandbox_flag: "",
        acp_binary: "",
        acp_args_text: "",
      }));
    }
    setFormError("");
  };

  const handleSave = async () => {
    const name = draft.name.trim();
    if (!AGENT_ID_RE.test(name)) {
      setFormError(tr("roleIdInvalid"));
      return;
    }
    const binary = draft.binary.trim();
    if (!binary) {
      setFormError(tr("agentBinaryPlaceholder"));
      return;
    }

    const baseArgs = draft.base_args_text
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const acpArgs = draft.acp_args_text
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const hasAcpConfig = Boolean(draft.acp_binary.trim() || acpArgs.length > 0);

    const payload = {
      saveBackend: {
        name,
        display_name: draft.display_name.trim() || name,
        binary,
        output_protocol: draft.output_protocol,
        exec: {
          base_args: baseArgs,
          prompt_mode: draft.prompt_mode,
          ...(draft.model_flag.trim() ? { model_flag: draft.model_flag.trim() } : {}),
          ...(draft.effort_flag.trim() ? { effort_flag: draft.effort_flag.trim() } : {}),
          ...(draft.sandbox_flag.trim() ? { sandbox_flag: draft.sandbox_flag.trim() } : {}),
        },
        ...(hasAcpConfig
          ? {
              acp: {
                ...(draft.acp_binary.trim() ? { binary: draft.acp_binary.trim() } : {}),
                args: acpArgs,
              },
            }
          : {}),
        defaults: {
          ...(draft.default_model.trim() ? { model: draft.default_model.trim() } : {}),
          timeout_sec: 1800,
        },
      },
    };

    setSaving(true);
    setFormError("");
    try {
      const res = await apiJson<BackendsApiResponse>("/api/config/backends", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setCachedAgents(res);
      setData(res);
      setFormOpen(false);
      setDraft(EMPTY_DRAFT);
      toast.success(tr("agentSavedToast", { name }));
      onAgentsChanged?.();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (name: string) => {
    setDeletingName(name);
    if (!(await askDelete())) return;
    setSaving(true);
    try {
      const res = await apiJson<BackendsApiResponse>("/api/config/backends", {
        method: "POST",
        body: JSON.stringify({ deleteBackend: name }),
      });
      setCachedAgents(res);
      setData(res);
      toast.success(tr("agentDeletedToast", { name }));
      onAgentsChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return <GlassLoading variant="cards" cardCount={4} label={tr("roleLoading")} />;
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

  const backends = data?.backends || [];

  return (
    <div className="flex flex-col gap-3.5" title={data?.userBackendsDir || undefined}>
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-0.5">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[var(--lg-fg)]">{tr("agentsTitle")}</div>
          <p className="mt-0.5 mb-0 text-[12px] text-[var(--lg-muted-fg)]">{tr("agentsDesc")}</p>
        </div>
        <GlassButton
          size="sm"
          material="tinted"
          aria-label={tr("btnAddAgent")}
          title={tr("btnAddAgent")}
          disabled={saving}
          className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
          icon={<HugeiconsIcon icon={Add01Icon} />}
          iconPosition="start"
          onClick={() => {
            if (formOpen && !draft.editingExisting) {
              setFormOpen(false);
            } else {
              setDraft(EMPTY_DRAFT);
              setFormError("");
              setFormOpen(true);
            }
          }}
        >
          {tr("btnAddAgent")}
        </GlassButton>
      </div>

      {/* Add / Edit Agent Form Card */}
      {formOpen && (
        <section className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-primary)]/40 bg-[var(--lg-primary)]/[0.04] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[13.5px] font-semibold text-[var(--lg-fg)]">
              {draft.editingExisting ? `${tr("btnEditAgent")} · ${draft.name}` : tr("btnAddAgent")}
            </strong>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--lg-muted-fg)]">
                {tr("agentTemplateLabel")}:
              </span>
              {(["acp", "claude", "codex", "plain"] as const).map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="cursor-pointer rounded-full border border-[var(--lg-border-strong)] bg-[var(--lg-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lg-fg)] transition-colors hover:border-[var(--lg-primary)]/50 hover:text-[var(--lg-primary)]"
                >
                  {tpl === "acp"
                    ? tr("agentTemplateAcp")
                    : tpl === "claude"
                      ? tr("agentTemplateClaude")
                      : tpl === "codex"
                        ? tr("agentTemplateCodex")
                        : tr("agentTemplatePlain")}
                </button>
              ))}
              <button
                type="button"
                aria-label={tr("btnCancel")}
                title={tr("btnCancel")}
                onClick={() => setFormOpen(false)}
                className="ml-1 grid size-7 cursor-pointer place-items-center rounded-full text-[var(--lg-muted-fg)] transition-colors hover:bg-[var(--lg-hover)] hover:text-[var(--lg-fg)]"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentIdLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving || draft.editingExisting}
                value={draft.name}
                onValueChange={(name) => setDraft((p) => ({ ...p, name }))}
                placeholder={tr("agentIdPlaceholder")}
                maxLength={48}
                className="!w-full font-mono"
              />
            </label>

            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentDisplayNameLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.display_name}
                onValueChange={(display_name) => setDraft((p) => ({ ...p, display_name }))}
                placeholder={tr("agentDisplayNamePlaceholder")}
                maxLength={80}
                className="!w-full"
              />
            </label>

            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentBinaryLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.binary}
                onValueChange={(binary) => setDraft((p) => ({ ...p, binary }))}
                placeholder={tr("agentBinaryPlaceholder")}
                className="!w-full font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentProtocolLabel")}</span>
              <GlassFilterDropdown
                fullWidth
                align="start"
                disabled={saving}
                value={draft.output_protocol}
                onValueChange={(v) =>
                  setDraft((p) => ({ ...p, output_protocol: v as AgentFormDraft["output_protocol"] }))
                }
                triggerLabel={<span className="font-mono">{draft.output_protocol}</span>}
                ariaLabel={tr("agentProtocolLabel")}
                options={[
                  { value: "jsonl-generic", label: <span className="font-mono">jsonl-generic</span> },
                  { value: "codex-jsonl", label: <span className="font-mono">codex-jsonl</span> },
                  { value: "plain-text", label: <span className="font-mono">plain-text</span> },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentPromptModeLabel")}</span>
              <GlassFilterDropdown
                fullWidth
                align="start"
                disabled={saving}
                value={draft.prompt_mode}
                onValueChange={(v) => setDraft((p) => ({ ...p, prompt_mode: v as "arg" | "stdin" }))}
                triggerLabel={<span className="font-mono">{draft.prompt_mode}</span>}
                ariaLabel={tr("agentPromptModeLabel")}
                options={[
                  { value: "arg", label: <span className="font-mono">arg</span> },
                  { value: "stdin", label: <span className="font-mono">stdin</span> },
                ]}
              />
            </div>

            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentDefaultModelLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.default_model}
                onValueChange={(default_model) => setDraft((p) => ({ ...p, default_model }))}
                placeholder="sonnet / gpt-5.4"
                className="!w-full font-mono"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
            <span>{tr("agentBaseArgsLabel")}</span>
            <GlassInput
              size="sm"
              disabled={saving}
              value={draft.base_args_text}
              onValueChange={(base_args_text) => setDraft((p) => ({ ...p, base_args_text }))}
              placeholder={tr("agentBaseArgsPlaceholder")}
              className="!w-full font-mono"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentModelFlagLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.model_flag}
                onValueChange={(model_flag) => setDraft((p) => ({ ...p, model_flag }))}
                placeholder="--model"
                className="!w-full font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentEffortFlagLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.effort_flag}
                onValueChange={(effort_flag) => setDraft((p) => ({ ...p, effort_flag }))}
                placeholder="--effort"
                className="!w-full font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentSandboxFlagLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.sandbox_flag}
                onValueChange={(sandbox_flag) => setDraft((p) => ({ ...p, sandbox_flag }))}
                placeholder="--permission-mode"
                className="!w-full font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentAcpBinaryLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.acp_binary}
                onValueChange={(acp_binary) => setDraft((p) => ({ ...p, acp_binary }))}
                placeholder={tr("agentAcpBinaryPlaceholder")}
                className="!w-full font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--lg-muted-fg)]">
              <span>{tr("agentAcpArgsLabel")}</span>
              <GlassInput
                size="sm"
                disabled={saving}
                value={draft.acp_args_text}
                onValueChange={(acp_args_text) => setDraft((p) => ({ ...p, acp_args_text }))}
                placeholder={tr("agentAcpArgsPlaceholder")}
                className="!w-full font-mono"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[12px] text-[var(--lg-kind-removed)]">{formError}</span>
            <GlassButton
              size="sm"
              material="tinted"
              disabled={saving}
              className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              icon={<HugeiconsIcon icon={Tick02Icon} />}
              iconPosition="start"
              onClick={() => void handleSave()}
            >
              {saving ? tr("roleSaving") : tr("btnSaveAgent")}
            </GlassButton>
          </div>
        </section>
      )}

      {/* Agent Cards Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {backends.map((b) => {
          const capKeys = Object.entries(b.capabilities || {})
            .filter(([, enabled]) => Boolean(enabled))
            .map(([k]) => k);
          const isCustom = b.source === "user";

          return (
            <article
              key={b.name}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4 shadow-xs transition-colors hover:border-[var(--lg-border-strong)]"
            >
              <div className="flex flex-col gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-muted)]">
                      <BackendLogo backend={b.name} className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <strong className="truncate text-[13.5px] font-semibold text-[var(--lg-fg)]">
                          {b.display_name || b.displayName || b.name}
                        </strong>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            isCustom
                              ? "bg-[var(--lg-primary)]/14 text-[var(--lg-primary)]"
                              : "bg-[var(--lg-muted)] text-[var(--lg-muted-fg)]"
                          }`}
                        >
                          {isCustom ? tr("agentSourceCustom") : tr("agentSourceBundled")}
                        </span>
                      </div>
                      <code className="block truncate font-mono text-[11px] text-[var(--lg-muted-fg)]">
                        {b.name} · {b.output_protocol || "jsonl-generic"}
                      </code>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    {(b.acp_available || b.acpAvailable) && (
                      <span className="inline-flex items-center rounded-full bg-[var(--lg-primary)]/14 px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--lg-primary)]">
                        {tr("acpAvailable")}
                      </span>
                    )}
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                        b.available
                          ? "bg-emerald-500/15 text-[var(--lg-kind-new)]"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {b.available && <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-3" />}
                      {b.available ? tr("agentAvailable") : tr("agentUnavailable")}
                    </span>
                  </div>
                </div>

                <div className="truncate rounded-xl border border-[var(--lg-border)] bg-[var(--lg-code)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--lg-muted-fg)]" title={b.resolved_binary || b.binary}>
                  $ {b.resolved_binary || b.binary || b.name}
                </div>

                {capKeys.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {capKeys.map((k) => (
                      <span
                        key={k}
                        className="rounded-md bg-[var(--lg-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--lg-muted-fg)]"
                      >
                        {k}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-1.5 border-t border-[var(--lg-border)] pt-2.5">
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                  icon={<HugeiconsIcon icon={Edit02Icon} />}
                  iconPosition="start"
                  disabled={saving}
                  onClick={() => {
                    setDraft(draftFromBackend(b));
                    setFormError("");
                    setFormOpen(true);
                  }}
                >
                  {tr("btnEditAgent")}
                </GlassButton>
                {isCustom && (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    aria-label={tr("btnDeleteAgent")}
                    title={tr("btnDeleteAgent")}
                    disabled={saving}
                    className="w-8 bg-rose-600 !px-0 text-white"
                    onClick={() => void handleDelete(b.name)}
                  >
                    <HugeiconsIcon icon={Delete02Icon} />
                  </GlassButton>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Confirm Delete Custom Agent */}
      <GlassDialog alert controller={askDelete.controller}>
        <GlassDialogContent>
          <GlassDialogIcon>
            <HugeiconsIcon icon={Delete02Icon} />
          </GlassDialogIcon>
          <GlassDialogTitle>{tr("deleteAgentTitle", { name: deletingName })}</GlassDialogTitle>
          <GlassDialogDescription>{tr("deleteAgentDesc", { name: deletingName })}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>{tr("btnCancelDelete")}</GlassDialogClose>
            <GlassDialogClose variant="destructive" value="confirm">
              {tr("btnDeleteAgent")}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
