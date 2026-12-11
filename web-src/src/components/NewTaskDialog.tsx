import { HugeiconsIcon } from "@hugeicons/react";
import {
  ComputerIcon,
  Folder01Icon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useState } from "react";
import {
  AttachmentStrip,
  AttachPlusMenu,
  uploadFilesToAttachments,
} from "@/components/AttachPlusMenu";
import { GlassTabs } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { apiJson } from "@/lib/api";
import { BackendLogo } from "@/lib/brand-icons";
import { formatEffortLabel } from "@/lib/formatters";
import type { AttachmentItem, BackendCatalog, RunDetail } from "@/types";

type TaskCommand = "delegate" | "review-plan" | "review-changes" | "dispatch";

export function NewTaskDialog({
  open,
  onOpenChange,
  defaultCwd,
  workspacePaths,
  catalogs,
  conversationId,
  loadingModels,
  onRefreshModels,
  onTaskStarted,
  tr,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCwd: string;
  workspacePaths: string[];
  catalogs: BackendCatalog[];
  conversationId: string;
  loadingModels: boolean;
  onRefreshModels: () => Promise<void>;
  onTaskStarted: (runId: string, detail: RunDetail | null) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [command, setCommand] = useState<TaskCommand>("delegate");
  const [cwd, setCwd] = useState(defaultCwd);
  const [backend, setBackend] = useState("codex");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [worktree, setWorktree] = useState(false);
  const [allowWrite, setAllowWrite] = useState(false);
  const [computerUse, setComputerUse] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCwd((prev) => prev || defaultCwd);
  }, [open, defaultCwd]);

  const activeCatalog = useMemo(
    () => catalogs.find((c) => c.name === backend) || catalogs[0],
    [catalogs, backend],
  );

  const models = activeCatalog?.models || [];
  const activeModelObj = useMemo(
    () => models.find((m) => m.id === model) || models.find((m) => m.isDefault) || models[0],
    [models, model],
  );

  useEffect(() => {
    if (!activeCatalog) return;
    if (models.length > 0 && !models.some((m) => m.id === model)) {
      const def =
        (activeCatalog.defaults?.model && models.find((m) => m.id === activeCatalog.defaults?.model)) ||
        models.find((m) => m.isDefault) ||
        models[0];
      if (def) {
        setModel(def.id);
        const effs = def.efforts || [];
        if (effs.length > 0) {
          setEffort(
            (activeCatalog.defaults?.effort && effs.includes(activeCatalog.defaults.effort) && activeCatalog.defaults.effort) ||
              (def.defaultEffort && effs.includes(def.defaultEffort) && def.defaultEffort) ||
              effs[0],
          );
        } else {
          setEffort("");
        }
      }
    }
  }, [activeCatalog, models, model]);

  const efforts = useMemo(() => {
    if (activeModelObj && Array.isArray(activeModelObj.efforts)) return activeModelObj.efforts;
    return activeCatalog?.efforts || [];
  }, [activeModelObj, activeCatalog]);

  const handleSelectBackend = (nextBackend: string) => {
    setBackend(nextBackend);
    if (nextBackend !== "codex") setComputerUse(false);
    const cat = catalogs.find((c) => c.name === nextBackend);
    const nextModels = cat?.models || [];
    const def =
      (cat?.defaults?.model && nextModels.find((m) => m.id === cat.defaults?.model)) ||
      nextModels.find((m) => m.isDefault) ||
      nextModels[0];
    setModel(def?.id || cat?.defaults?.model || "");
    const nextEffs = def?.efforts || cat?.efforts || [];
    setEffort(
      nextEffs.length > 0
        ? (cat?.defaults?.effort && nextEffs.includes(cat.defaults.effort) && cat.defaults.effort) ||
            (def?.defaultEffort && nextEffs.includes(def.defaultEffort) && def.defaultEffort) ||
            nextEffs[0]
        : "",
    );
  };

  const handleDropFiles = async (files: FileList | File[]) => {
    try {
      const items = await uploadFilesToAttachments(files);
      if (items.length > 0) {
        setAttachments((prev) => [...prev, ...items]);
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleStart = async () => {
    const trimmedCwd = cwd.trim() || defaultCwd;
    if (!trimmedCwd) {
      toast.error(tr("cwdRequired"));
      throw new Error(tr("cwdRequired"));
    }
    if (!prompt.trim() && attachments.length === 0) {
      toast.error(tr("taskPromptPlaceholder"));
      throw new Error("empty prompt");
    }
    setStarting(true);
    try {
      const res = await apiJson<{ ok: boolean; runId: string; run: RunDetail | null }>("/api/runs/start?includeEvents=0", {
        method: "POST",
        body: JSON.stringify({
          command,
          cwd: trimmedCwd,
          backend,
          model: model || undefined,
          effort: effort || undefined,
          prompt: prompt.trim(),
          attachments,
          worktree,
          write: command === "dispatch" ? allowWrite : command === "delegate",
          computerUse: backend === "codex" && computerUse,
          conversationId,
        }),
      });
      setPrompt("");
      setAttachments([]);
      onOpenChange(false);
      toast.success(tr("taskStartedToast"));
      onTaskStarted(res.runId, res.run || null);
    } catch (err) {
      toast.error(tr("taskStartFailed", { msg: (err as Error).message }));
      throw err;
    } finally {
      setStarting(false);
    }
  };

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        data-testid="new-task-dialog"
        className="!w-[min(35rem,calc(100%-1.5rem))] !max-h-[88dvh] !px-4 !pt-5 overflow-x-hidden"
      >
        <GlassDialogTitle className="px-0.5">{tr("newTaskModalTitle")}</GlassDialogTitle>

        <div className="modal-body -mx-2 flex min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto">
          <div className="flex min-w-0 flex-col gap-3.5 overflow-x-clip px-2.5 py-1">
            {/* Task Command */}
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] font-medium opacity-80">{tr("taskCommandLabel")}</span>
              <GlassTabs
                aria-label={tr("taskCommandLabel")}
                size="sm"
                value={command}
                onValueChange={(v) => setCommand(v as TaskCommand)}
                options={[
                  { value: "delegate" as const, label: tr("commandDelegate") },
                  { value: "review-plan" as const, label: tr("commandPlan") },
                  { value: "review-changes" as const, label: tr("commandReview") },
                  { value: "dispatch" as const, label: tr("commandDispatch") },
                ]}
                className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1.5 [&>[role=radio]]:!text-[11.5px]"
              />
            </div>

            {/* Working Directory */}
            <label className="flex min-w-0 flex-col gap-1.5 text-[12px] font-medium opacity-80">
              <span>{tr("labelCwd")}</span>
              <GlassInput
                size="sm"
                list="orch-task-workspace-list"
                placeholder="/abs/path/to/repo"
                value={cwd}
                onValueChange={setCwd}
                start={<HugeiconsIcon icon={Folder01Icon} />}
                className="!w-full min-w-0 font-mono"
              />
              {workspacePaths.length > 0 && (
                <datalist id="orch-task-workspace-list">
                  {workspacePaths.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              )}
            </label>

            {/* Worktree + Dispatch Write Checkboxes */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <Checkbox
                size="sm"
                label={tr("useWorktreeLabel")}
                checked={worktree}
                onChange={setWorktree}
              />
              {command === "dispatch" && (
                <Checkbox
                  size="sm"
                  label={tr("taskAllowWriteLabel")}
                  checked={allowWrite}
                  onChange={setAllowWrite}
                />
              )}
            </div>

            {/* Agent / Model / Effort Selector Card */}
            <div className="flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl border border-current/12 bg-current/[0.03] p-3">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-semibold">
                  <BackendLogo backend={backend} className="size-4 shrink-0" />
                  <span className="truncate">{tr("selectAgentLabel")} & {tr("labelModel")}</span>
                </span>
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

              {/* Agent Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {catalogs.map((cat) => {
                  const active = cat.name === backend;
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectBackend(cat.name)}
                      className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
                        active
                          ? "border-[var(--lg-primary)]/55 bg-[var(--lg-primary)]/16 text-[var(--lg-primary)]"
                          : "border-current/12 bg-current/[0.04] text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]"
                      }`}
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

              {/* Models */}
              {models.length > 0 ? (
                <div className="flex max-h-28 min-w-0 flex-col gap-1 overflow-x-hidden overflow-y-auto">
                  {models.map((m) => {
                    const chosen = model === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setModel(m.id);
                          const nextEffs = m.efforts || [];
                          if (nextEffs.length === 0) setEffort("");
                          else if (!nextEffs.includes(effort)) setEffort(m.defaultEffort || nextEffs[0] || "");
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
                <GlassInput
                  size="sm"
                  value={model}
                  onValueChange={setModel}
                  placeholder={loadingModels ? tr("fetchingModels") : tr("customModelPlaceholder")}
                  className="!w-full font-mono"
                />
              )}

              {/* Effort */}
              {efforts.length > 0 && (
                <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                  <span className="text-[11.5px] font-medium opacity-70">{tr("labelEffort")}</span>
                  <GlassTabs
                    key={`task-effort-${backend}-${efforts.join(",")}`}
                    aria-label={tr("labelEffort")}
                    size="sm"
                    value={effort || efforts[0]}
                    onValueChange={setEffort}
                    options={efforts.map((id) => ({ value: id, label: formatEffortLabel(id, tr) }))}
                    className="w-full min-w-0 !gap-0.5 [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-1 [&>[role=radio]]:!text-[11px]"
                  />
                </div>
              )}
            </div>

            {/* Prompt Composer with Drag-and-Drop + Bottom-Right `+` Attachment & Computer Use Menu */}
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] font-medium opacity-80">{tr("taskPromptLabel")}</span>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragActive(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (e.dataTransfer?.files?.length) {
                    void handleDropFiles(e.dataTransfer.files);
                  }
                }}
                className={`relative flex flex-col gap-2 rounded-2xl border bg-[var(--lg-surface)] px-3.5 py-3 transition-colors ${
                  dragActive
                    ? "border-[var(--lg-primary)] ring-2 ring-[var(--lg-primary)]/20"
                    : "border-[var(--lg-border-strong)] focus-within:border-[var(--lg-primary)]"
                }`}
              >
                {dragActive && (
                  <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl bg-[var(--lg-primary)]/12 text-[12.5px] font-semibold text-[var(--lg-primary)] backdrop-blur-xs">
                    {tr("attachDropOverlay")}
                  </div>
                )}

                <AttachmentStrip
                  attachments={attachments}
                  removeLabel={tr("attachRemove")}
                  onRemove={(idx) => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                />

                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onPaste={(e) => {
                    const files = e.clipboardData?.files;
                    if (files && files.length > 0) {
                      e.preventDefault();
                      void handleDropFiles(files);
                    }
                  }}
                  placeholder={tr("taskPromptPlaceholder")}
                  className="max-h-40 min-h-[64px] w-full resize-none border-0 bg-transparent text-[13px] leading-relaxed text-[var(--lg-fg)] outline-none placeholder:text-[var(--lg-muted-fg)]"
                />

                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {backend === "codex" && computerUse && (
                      <button
                        type="button"
                        onClick={() => setComputerUse(false)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--lg-primary)]/14 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--lg-primary)] transition-colors hover:bg-[var(--lg-primary)]/22"
                      >
                        <HugeiconsIcon icon={ComputerIcon} className="size-3.5" />
                        <span>{tr("computerUseToggle")}</span>
                      </button>
                    )}
                  </div>

                  <AttachPlusMenu
                    cwd={cwd}
                    disabled={starting}
                    showComputerUse={backend === "codex"}
                    computerUse={computerUse}
                    attachmentsCount={attachments.length}
                    onAddAttachments={(items) => setAttachments((prev) => [...prev, ...items])}
                    onToggleComputerUse={setComputerUse}
                    tr={tr}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>{tr("btnCancel")}</GlassDialogClose>
          <GlassDialogClose
            variant="solid"
            disabled={starting || (!prompt.trim() && attachments.length === 0)}
            action={handleStart}
          >
            {starting ? tr("startingTask") : tr("btnStartTask")}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
