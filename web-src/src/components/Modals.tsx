import { HugeiconsIcon } from "@hugeicons/react";
import {
  ChevronDownIcon,
  Copy01Icon,
  Folder01Icon,
  Message01Icon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import { useMemo, useState } from "react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { BackendLogo } from "@/lib/brand-icons";
import { formatEffortLabel, formatPolicyLabel, formatSandboxLabel } from "@/lib/formatters";
import type { BackendCatalog, CapabilitiesData, ChatDraftConfig, OptionItem, ShareModalState } from "@/types";

export function NewThreadDialog({
  open,
  onOpenChange,
  draftConfig,
  workspacePaths,
  capabilities,
  catalogs,
  sandboxes,
  policies,
  loadingModels,
  onUpdateDraft,
  onRefreshModels,
  onOpenAgentSettings,
  onCreate,
  tr,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draftConfig: ChatDraftConfig;
  workspacePaths: string[];
  capabilities: CapabilitiesData | null;
  catalogs: BackendCatalog[];
  sandboxes: OptionItem[];
  policies: OptionItem[];
  loadingModels: boolean;
  onUpdateDraft: (patch: Partial<ChatDraftConfig>) => void;
  onRefreshModels: () => Promise<void>;
  onOpenAgentSettings?: () => void;
  onCreate: () => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [creating, setCreating] = useState(false);

  const selectedBackend = draftConfig.backend || "codex";
  const activeCatalog = useMemo(
    () => catalogs.find((c) => c.name === selectedBackend) || catalogs[0],
    [catalogs, selectedBackend],
  );
  const models = activeCatalog?.models?.length
    ? activeCatalog.models
    : selectedBackend === "codex"
      ? capabilities?.models || []
      : [];
  const activeModel = useMemo(
    () => models.find((m) => m.id === draftConfig.model) || models.find((m) => m.isDefault) || models[0],
    [models, draftConfig.model],
  );
  const efforts = useMemo(() => {
    if (activeModel && Array.isArray(activeModel.efforts)) return activeModel.efforts;
    if (activeCatalog?.efforts?.length) return activeCatalog.efforts;
    return selectedBackend === "codex" ? ["low", "medium", "high", "xhigh"] : [];
  }, [activeModel, activeCatalog, selectedBackend]);

  const handleSwitchAgent = (nextBackend: string) => {
    const cat = catalogs.find((c) => c.name === nextBackend);
    const nextModels = cat?.models || [];
    const chosenModel =
      (cat?.defaults?.model && nextModels.find((m) => m.id === cat.defaults?.model)) ||
      nextModels.find((m) => m.isDefault) ||
      nextModels[0];
    const nextEfforts = chosenModel?.efforts || cat?.efforts || [];
    const nextEffort =
      nextEfforts.length > 0
        ? (cat?.defaults?.effort && nextEfforts.includes(cat.defaults.effort) && cat.defaults.effort) ||
          (chosenModel?.defaultEffort && nextEfforts.includes(chosenModel.defaultEffort) && chosenModel.defaultEffort) ||
          nextEfforts[0]
        : "";
    onUpdateDraft({
      backend: nextBackend,
      protocol: nextBackend === "codex" ? "app-server" : "acp",
      computerUse: nextBackend === "codex" ? draftConfig.computerUse : false,
      model: chosenModel?.id || cat?.defaults?.model || "",
      effort: nextEffort,
    });
  };

  const accessLabel = (item: OptionItem) => {
    const sb = formatSandboxLabel(item.id, tr);
    if (sb !== item.id) return sb;
    const pol = formatPolicyLabel(item.id, tr);
    if (pol !== item.id) return pol;
    return item.label || item.id;
  };

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent className="!w-[min(32rem,calc(100%-1.5rem))] !max-h-[86dvh] !px-4 !pt-5 overflow-x-hidden">
        <GlassDialogTitle className="px-0.5">{tr("newThreadModalTitle")}</GlassDialogTitle>

        <div className="modal-body -mx-2 flex min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto">
          <div className="flex min-w-0 flex-col gap-3.5 overflow-x-clip px-2.5 py-1">
          {/* Working Directory */}
          <label className="flex min-w-0 flex-col gap-1.5 text-[12px] font-medium opacity-80">
            <span>{tr("labelCwd")}</span>
            <GlassInput
              size="sm"
              list="orch-workspace-uri-list"
              placeholder="/abs/path/to/repo"
              value={draftConfig.cwd}
              onValueChange={(cwd) => onUpdateDraft({ cwd })}
              start={<HugeiconsIcon icon={Folder01Icon} />}
              className="!w-full min-w-0 font-mono"
            />
            {workspacePaths.length > 0 && (
              <datalist id="orch-workspace-uri-list">
                {workspacePaths.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            )}
          </label>

          {/* Git Worktree Isolation + Codex Computer Use */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 py-0.5">
            <Checkbox
              size="sm"
              label={tr("useWorktreeLabel")}
              checked={draftConfig.useWorktree}
              onChange={(useWorktree) => onUpdateDraft({ useWorktree })}
            />
            {selectedBackend === "codex" && (
              <Checkbox
                size="sm"
                label={tr("computerUseToggle")}
                checked={Boolean(draftConfig.computerUse)}
                onChange={(computerUse) => onUpdateDraft({ computerUse })}
              />
            )}
          </div>

          {/* Inline Multi-Agent & Model Selector */}
          <div className="flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl border border-current/12 bg-current/[0.03] p-3">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-semibold">
                <BackendLogo backend={selectedBackend} className="size-4 shrink-0" />
                <span className="truncate">{tr("selectAgentLabel")} & {tr("labelModel")}</span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {onOpenAgentSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenAgentSettings();
                    }}
                    className="cursor-pointer rounded-full border border-dashed border-[var(--lg-border-strong)] px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--lg-muted-fg)] transition-colors hover:border-[var(--lg-primary)]/50 hover:text-[var(--lg-primary)]"
                  >
                    + {tr("manageAgents")}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={tr("refresh")}
                  title={tr("refresh")}
                  disabled={loadingModels}
                  onClick={() => void onRefreshModels()}
                  className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full opacity-75 transition-colors hover:bg-current/8 hover:opacity-100 disabled:opacity-40"
                >
                  <HugeiconsIcon icon={Refresh01Icon} className="size-3.5" />
                </button>
              </div>
            </div>

            {/* Agent Selector Pills */}
            {catalogs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr("selectAgentLabel")}>
                {catalogs.map((cat) => {
                  const active = cat.name === selectedBackend;
                  const canChat = cat.name === "codex" || Boolean(cat.acpAvailable);
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      data-agent-pill={cat.name}
                      aria-pressed={active}
                      onClick={() => handleSwitchAgent(cat.name)}
                      className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
                        active
                          ? "border-[var(--lg-primary)]/55 bg-[var(--lg-primary)]/16 text-[var(--lg-primary)]"
                          : "border-current/12 bg-current/[0.04] text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]"
                      } ${!canChat ? "opacity-60" : ""}`}
                    >
                      <BackendLogo backend={cat.name} className="size-3.5 shrink-0" />
                      <span>{cat.label}</span>
                      {cat.acpAvailable && (
                        <span className="rounded bg-current/10 px-1 py-0.2 font-mono text-[9.5px] opacity-80">
                          {tr("acpBadge")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Codex Protocol Switch (when codex-acp is also available) */}
            {selectedBackend === "codex" && activeCatalog?.acpAvailable && (
              <div className="flex min-w-0 items-center justify-between gap-2 pt-0.5">
                <span className="shrink-0 text-[11.5px] font-medium opacity-70">{tr("protocolLabel")}</span>
                <GlassTabs
                  aria-label={tr("protocolLabel")}
                  size="sm"
                  value={draftConfig.protocol === "acp" ? "acp" : "app-server"}
                  onValueChange={(v) => onUpdateDraft({ protocol: v as "acp" | "app-server" })}
                  options={[
                    { value: "app-server" as const, label: tr("protocolAppServer") },
                    { value: "acp" as const, label: tr("protocolAcp") },
                  ]}
                  className="shrink-0 [&>[role=radio]]:!px-2.5 [&>[role=radio]]:!text-[11px]"
                />
              </div>
            )}

            {models.length > 0 ? (
              <div className="flex max-h-32 min-w-0 flex-col gap-1 overflow-x-hidden overflow-y-auto">
                {models.map((m) => {
                  const chosen = draftConfig.model === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        const nextEfforts = Array.isArray(m.efforts) ? m.efforts : efforts;
                        const nextEffort =
                          nextEfforts.length === 0
                            ? ""
                            : nextEfforts.includes(draftConfig.effort)
                              ? draftConfig.effort
                              : m.defaultEffort || nextEfforts[0] || "";
                        onUpdateDraft({ model: m.id, effort: nextEffort });
                      }}
                      className={`flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                        chosen ? "bg-[var(--lg-primary)]/16 font-semibold text-[var(--lg-primary)]" : "hover:bg-current/6"
                      }`}
                    >
                      <span className="min-w-0 truncate">{m.label || m.displayName || m.id}</span>
                      <code className="shrink-0 font-mono text-[10.5px] opacity-65">{m.id}</code>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="m-0 py-2 text-[12px] opacity-65">
                {loadingModels ? tr("fetchingModels") : tr("noModelsAvailable")}
              </p>
            )}

            {/* Effort */}
            {efforts.length > 0 && (
              <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                <span className="text-[11.5px] font-medium opacity-70">{tr("labelEffort")}</span>
                <GlassTabs
                  key={`effort-${selectedBackend}-${efforts.join(",")}`}
                  aria-label={tr("labelEffort")}
                  size="sm"
                  value={draftConfig.effort || efforts[0]}
                  onValueChange={(effort) => onUpdateDraft({ effort })}
                  options={efforts.map((id) => ({ value: id, label: formatEffortLabel(id, tr) }))}
                  className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1 [&>[role=radio]]:!text-[11px]"
                />
              </div>
            )}

            {selectedBackend === "dsh" ? <span>{tr("dshPermissions")}</span> : <>
              {/* Sandbox */}
              <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                <span className="text-[11.5px] font-medium opacity-70">{tr("labelSandbox")}</span>
                <GlassTabs
                  aria-label={tr("labelSandbox")}
                  size="sm"
                  value={draftConfig.sandbox || "read-only"}
                  onValueChange={(sandbox) => onUpdateDraft({ sandbox })}
                  options={sandboxes.map((s) => ({ value: s.id, label: accessLabel(s) }))}
                  className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1.5 [&>[role=radio]]:!text-[11.5px]"
                />
              </div>

              {/* Approval Policy */}
              <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                <span className="text-[11.5px] font-medium opacity-70">{tr("labelApprovalPolicy")}</span>
                <GlassTabs
                  aria-label={tr("labelApprovalPolicy")}
                  size="sm"
                  value={draftConfig.approvalPolicy || "on-request"}
                  onValueChange={(approvalPolicy) => onUpdateDraft({ approvalPolicy })}
                  options={policies.map((p) => ({ value: p.id, label: accessLabel(p) }))}
                  className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1.5 [&>[role=radio]]:!text-[11.5px]"
                />
              </div>
            </>}
          </div>
          </div>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>{tr("btnCancel")}</GlassDialogClose>
          <GlassDialogClose
            variant="solid"
            disabled={creating}
            action={async () => {
              setCreating(true);
              try {
                await onCreate();
              } finally {
                setCreating(false);
              }
            }}
          >
            {tr("btnCreateThread")}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function ShareDialog({
  modal,
  isStandalone,
  conversationId,
  onClose,
  onToggleSection,
  onEditSection,
  onConfirm,
  tr,
}: {
  modal: ShareModalState | null;
  isStandalone: boolean;
  conversationId: string;
  onClose: () => void;
  onToggleSection: (index: number, enabled: boolean) => void;
  onEditSection: (index: number, markdown: string) => void;
  onConfirm: () => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const combined = useMemo(() => {
    if (!modal) return "";
    return modal.sections
      .filter((s) => s.enabled && s.markdown.trim())
      .map((s) => s.markdown)
      .join("\n\n");
  }, [modal]);

  return (
    <GlassDialog open={Boolean(modal)} onOpenChange={(open) => !open && onClose()}>
      <GlassDialogContent className="!w-[min(34rem,calc(100%-1.5rem))] !max-h-[86dvh] !px-4 !pt-5 overflow-x-hidden">
        <GlassDialogTitle className="px-0.5">{modal?.title || tr("shareRunTitle")}</GlassDialogTitle>

        {modal && (
          <div className="modal-body -mx-2 flex min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto">
            <div className="flex min-w-0 flex-col gap-3 overflow-x-clip px-2.5 py-1">
            <div className="flex items-center gap-2 rounded-xl bg-current/6 px-3 py-2 text-[12px]">
              <HugeiconsIcon icon={isStandalone ? Copy01Icon : Message01Icon} className="size-4 shrink-0" />
              <span className="truncate">
                {tr("destination")} · {isStandalone ? tr("clipboardDestination") : conversationId || tr("hostChat")}
              </span>
            </div>

            {modal.sections.map((sec, idx) => (
              <div key={sec.key} className="flex flex-col gap-1.5">
                <Checkbox
                  size="sm"
                  label={tr(sec.key)}
                  checked={sec.enabled}
                  onChange={(checked) => onToggleSection(idx, checked)}
                />
                {sec.enabled && (
                  <textarea
                    rows={3}
                    aria-label={tr(sec.key)}
                    value={sec.markdown}
                    onChange={(e) => onEditSection(idx, e.target.value)}
                    className="w-full resize-y rounded-xl border border-current/15 bg-current/[0.04] p-2.5 font-mono text-[11.5px] leading-relaxed outline-none focus:border-[var(--lg-primary)]"
                  />
                )}
              </div>
            ))}

            <details className="disclose exec-block group overflow-hidden rounded-xl border border-current/12 bg-current/[0.03]">
              <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-[12px] font-medium select-none">
                <span>{tr("sharePreview")}</span>
                <HugeiconsIcon
                  icon={ChevronDownIcon}
                  className="size-3.5 opacity-60 transition-transform duration-200 group-open:rotate-180"
                />
              </summary>
              <pre className="m-0 max-h-48 overflow-auto border-t border-current/10 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
                {combined}
              </pre>
            </details>
            </div>
          </div>
        )}

        <GlassDialogFooter>
          <GlassDialogClose>{tr("btnCancel")}</GlassDialogClose>
          <GlassDialogClose
            variant="solid"
            disabled={!combined || modal?.sending}
            action={onConfirm}
          >
            {modal?.sending
              ? tr("btnSending")
              : tr(isStandalone ? "clipboardDestination" : "btnSendToMain")}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
