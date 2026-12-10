import { HugeiconsIcon } from "@hugeicons/react";
import {
  Download01Icon,
  Plug01Icon,
  PowerServiceIcon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import { GlassActionButton, GlassButton, GlassTabs } from "@/components/liquid-glass";
import { RoleSettingsPanel } from "@/components/RoleSettingsPanel";
import { formatRelativeTime } from "@/lib/i18n";
import type { CapabilitiesData, SettingsTab, UiLang, UpdateStatusData } from "@/types";

export interface SettingsPaneProps {
  lang: UiLang;
  settingsTab: SettingsTab;
  capabilities: CapabilitiesData | null;
  updateStatus: UpdateStatusData | null;
  checkingUpdate: boolean;
  hotUpdating: boolean;
  hotUpdateMsg: string;
  onSettingsTabChange: (tab: SettingsTab) => void;
  onCheckUpdate: () => void;
  onHotUpdate: () => Promise<void>;
  onHotReload: () => Promise<void>;
  onRetryCodex: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function SettingsPane({
  lang,
  settingsTab,
  capabilities,
  updateStatus,
  checkingUpdate,
  hotUpdating,
  hotUpdateMsg,
  onSettingsTabChange,
  onCheckUpdate,
  onHotUpdate,
  onHotReload,
  onRetryCodex,
  tr,
}: SettingsPaneProps) {
  const g = updateStatus?.git;
  const versionStr = `v${updateStatus?.sidecarVersion || capabilities?.sidecarVersion || "0.1.0"}`;

  const updateBadge = g?.hasRemoteUpdate ? (
    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      {tr("statusUpdateAvailable")}
    </span>
  ) : g?.dirty ? (
    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      {tr("statusLocalDirty")}
    </span>
  ) : g?.localHead ? (
    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--kind-new)]">
      {tr("statusUpToDate")}
    </span>
  ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <h1 className="m-0 text-[15px] font-semibold tracking-[-0.015em] text-[var(--foreground)]">
            {tr("settingsTitle")}
          </h1>
          <span className="rounded-full border border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            {versionStr}
          </span>
        </div>

        <GlassTabs
          aria-label={tr("settingsTitle")}
          size="sm"
          value={settingsTab}
          onValueChange={onSettingsTabChange}
          options={[
            { value: "roles" as const, label: tr("settingsTabRoles") },
            {
              value: "system" as const,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  {tr("settingsTabSystem")}
                  {g?.hasRemoteUpdate && <span className="size-1.5 rounded-full bg-amber-500" />}
                </span>
              ),
            },
          ]}
        />
      </div>

      {/* Scroll Body */}
      <div className="scroll-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <div className="mx-auto flex w-full max-w-[780px] flex-col gap-3">
          {settingsTab === "roles" ? (
            <RoleSettingsPanel tr={tr} />
          ) : (
            <>
              {hotUpdating && (
                <div className="rounded-2xl border border-[var(--primary)]/35 bg-[var(--primary)]/10 px-4 py-3 text-[12.5px]">
                  <strong className="shimmer-text">{hotUpdateMsg || tr("msgPullingUpdate")}</strong>
                </div>
              )}

              {/* Card 1: Upstream Git Status */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold">{tr("hotUpdateTitle")}</span>
                  {updateBadge}
                </div>
                <p className="m-0 text-[12px] text-[var(--muted-foreground)]">{tr("hotUpdateDesc")}</p>
                <div>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                    disabled={checkingUpdate || hotUpdating}
                    icon={<HugeiconsIcon icon={Refresh01Icon} />}
                    iconPosition="start"
                    onClick={onCheckUpdate}
                  >
                    {checkingUpdate ? tr("btnChecking") : tr("btnCheckUpdate")}
                  </GlassButton>
                </div>

                {g && (
                  <dl className="m-0 grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t border-[var(--border)] pt-3 text-[12px]">
                    <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvBranchCommit")}</dt>
                    <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                      {g.branch || "-"} @ {g.localHead?.slice(0, 12) || "-"}
                      {g.remoteHead ? ` (${g.upstreamRef} · ${g.remoteHead.slice(0, 12)})` : ""}
                      {g.dirty ? ` · ${tr("statusLocalDirty")}` : ""}
                    </dd>
                    <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvPluginRoot")}</dt>
                    <dd className="m-0 font-mono break-all text-[var(--foreground)]">{g.pluginRoot || "-"}</dd>
                    <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvLastChecked")}</dt>
                    <dd className="m-0 font-mono text-[var(--foreground)]">{formatRelativeTime(lang, g.checkedAt)}</dd>
                  </dl>
                )}
              </section>

              {/* Card 2: Update & Restart (unified 32px `sm` row with symmetric GlassActionButton) */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex items-center gap-2">
                  <HugeiconsIcon icon={PowerServiceIcon} className="size-4 text-[var(--primary)]" />
                  <span className="text-[13.5px] font-semibold">{tr("reloadActions")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <GlassActionButton
                    size="sm"
                    material="tinted"
                    className="!pl-3 bg-[#007AFF] text-white dark:bg-[#0A84FF]"
                    icon={<HugeiconsIcon icon={Download01Icon} />}
                    pendingLabel={tr("hotUpdatingShort")}
                    successLabel={tr("hotUpdatedShort")}
                    errorLabel={tr("hotUpdateFailedShort")}
                    resetAfter={2600}
                    disabled={hotUpdating}
                    onAction={onHotUpdate}
                  >
                    {tr("btnHotUpdate")}
                  </GlassActionButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                    disabled={hotUpdating}
                    onClick={() => void onHotReload()}
                  >
                    {tr("btnHotReload")}
                  </GlassButton>
                </div>
              </section>

              {/* Card 3: Connection & Runtime */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex items-center gap-2">
                  <HugeiconsIcon icon={Plug01Icon} className="size-4 text-[var(--muted-foreground)]" />
                  <span className="text-[13.5px] font-semibold">{tr("connectionActions")}</span>
                </div>
                <dl className="m-0 grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12px]">
                  <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvSidecarPid")}</dt>
                  <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                    {updateStatus?.pid || "-"} · {updateStatus?.bootId || capabilities?.bootId || "-"}
                  </dd>
                  <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvStateDir")}</dt>
                  <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                    {updateStatus?.stateDir || "~/.local/state/agy-orch"}
                  </dd>
                  <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvCodexCli")}</dt>
                  <dd className="m-0 font-mono break-all text-[var(--foreground)]">
                    {capabilities?.codexAppServer?.version || tr("notDetected")} (
                    {capabilities?.codexAppServer?.binaryPath || tr("notFound")})
                  </dd>
                  <dt className="font-medium text-[var(--muted-foreground)]">{tr("kvAssetVersion")}</dt>
                  <dd className="m-0 font-mono text-[var(--foreground)]">
                    {updateStatus?.assetVersion || capabilities?.assetVersion || "-"}
                  </dd>
                </dl>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                    onClick={onRetryCodex}
                  >
                    {tr("btnReconnectCodex")}
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
                    onClick={() => window.location.reload()}
                  >
                    {tr("btnReloadUi")}
                  </GlassButton>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
