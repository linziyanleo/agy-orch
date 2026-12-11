import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  Download01Icon,
  Layers01Icon,
  Plug01Icon,
  PowerServiceIcon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import type { CSSProperties } from "react";
import { AgentSettingsPanel } from "@/components/AgentSettingsPanel";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassTabs,
} from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { RoleSettingsPanel } from "@/components/RoleSettingsPanel";
import { formatRelativeTime } from "@/lib/i18n";
import { setLiquidGlassEnabled, useLiquidGlass } from "@/lib/visual-mode";
import type { CapabilitiesData, SettingsTab, UiLang, UpdateStatusData } from "@/types";

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
  onAgentsChanged: () => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

export function SettingsDialog({
  open,
  onOpenChange,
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
  onAgentsChanged,
  tr,
}: SettingsDialogProps) {
  const liquidGlass = useLiquidGlass();
  const g = updateStatus?.git;
  const r = updateStatus?.release;
  const currentVersion = r?.currentVersion || updateStatus?.sidecarVersion || capabilities?.sidecarVersion || "0.1.0";
  const versionStr = `v${currentVersion}`;
  const latestVersionLabel = r?.latestVersion ? (r.tag || `v${r.latestVersion}`) : "";
  const hasRemoteUpdate = Boolean(updateStatus?.hasRemoteUpdate ?? r?.hasRemoteUpdate ?? g?.hasRemoteUpdate);
  const isIncompatible = Boolean(r && r.compatible === false);
  const safeReleaseUrl =
    r?.releaseUrl && /^https?:\/\//i.test(r.releaseUrl) ? r.releaseUrl : null;
  const releaseSourceLabel =
    r?.source === "latest-json"
      ? tr("releaseSourceLatestJson")
      : r?.source === "github-api"
        ? tr("releaseSourceGithubApi")
        : tr("releaseSourceGit");
  const lastCheckedAt = r?.checkedAt || g?.checkedAt;

  const updateBadge = isIncompatible ? (
    <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
      {tr("statusIncompatible")}
    </span>
  ) : hasRemoteUpdate ? (
    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      {latestVersionLabel
        ? tr("statusUpdateVersion", { version: latestVersionLabel })
        : tr("statusUpdateAvailable")}
    </span>
  ) : g?.dirty ? (
    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      {tr("statusLocalDirty")}
    </span>
  ) : r?.latestVersion || g?.localHead ? (
    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--lg-kind-new)]">
      {tr("statusUpToDate")}
    </span>
  ) : null;

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent className="!flex !h-[min(86dvh,780px)] !max-h-[90dvh] !w-[min(56rem,calc(100%-1.5rem))] !flex-col !gap-0 overflow-hidden !rounded-[30px] !p-0">
        {/* Modal Header (responsive: single Close button stays anchored top-right while tabs wrap cleanly below on narrow screens) */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-[var(--lg-border)] px-4 py-3.5 sm:flex-nowrap sm:px-5">
          <div className="order-1 flex min-w-0 items-center gap-2">
            <GlassDialogTitle className="!m-0 truncate !text-[15.5px] !font-semibold !tracking-[-0.015em]">
              {tr("settingsTitle")}
            </GlassDialogTitle>
            <span className="shrink-0 rounded-full border border-[var(--lg-border)] bg-[var(--lg-muted)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--lg-muted-fg)]">
              {versionStr}
            </span>
          </div>

          <GlassButton
            size="sm"
            material="tinted"
            aria-label={tr("closeSettings")}
            title={tr("closeSettings")}
            className="order-2 w-8 shrink-0 bg-[#eceef2] !px-0 text-neutral-900 sm:order-3 dark:bg-[#23272e] dark:text-neutral-100"
            onClick={() => onOpenChange(false)}
          >
            <HugeiconsIcon icon={Cancel01Icon} />
          </GlassButton>

          <GlassTabs
            aria-label={tr("settingsTitle")}
            size="sm"
            value={settingsTab}
            onValueChange={onSettingsTabChange}
            className="order-3 w-full min-w-0 !gap-0.5 sm:order-2 sm:ml-auto sm:w-auto [&>[role=radio]]:min-w-0 [&>[role=radio]]:flex-1 [&>[role=radio]]:!px-2 [&>[role=radio]]:!text-[11.5px] sm:[&>[role=radio]]:flex-none sm:[&>[role=radio]]:!px-3"
            options={[
              { value: "roles" as const, label: tr("settingsTabRoles") },
              { value: "agents" as const, label: tr("settingsTabAgents") },
              {
                value: "system" as const,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {tr("settingsTabSystem")}
                    {hasRemoteUpdate && <span className="size-1.5 rounded-full bg-amber-500" />}
                  </span>
                ),
              },
            ]}
          />
        </div>

        {/* Scrollable Modal Body */}
        <div className="scroll-body flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
          <div className="flex min-w-0 flex-col gap-3 overflow-x-clip px-4 py-4 sm:px-5">
          {settingsTab === "roles" ? (
            <RoleSettingsPanel
              onOpenAgentSettings={() => onSettingsTabChange("agents")}
              tr={tr}
            />
          ) : settingsTab === "agents" ? (
            <AgentSettingsPanel onAgentsChanged={onAgentsChanged} tr={tr} />
          ) : (
            <div className="flex flex-col gap-3">
              {hotUpdating && (
                <div className="rounded-2xl border border-[var(--lg-primary)]/35 bg-[var(--lg-primary)]/10 px-4 py-3 text-[12.5px]">
                  <strong className="shimmer-text">{hotUpdateMsg || tr("msgPullingUpdate")}</strong>
                </div>
              )}

              {/* Card 0: Appearance & Rendering (Liquid Glass vs Flat Monochrome) */}
              <section
                data-testid="appearance-settings-card"
                className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HugeiconsIcon
                      icon={Layers01Icon}
                      className={`size-4 ${liquidGlass ? "text-[var(--lg-primary)]" : "text-[var(--lg-fg)]"}`}
                    />
                    <span className="text-[13.5px] font-semibold">{tr("appearanceTitle")}</span>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      liquidGlass
                        ? "bg-[var(--lg-primary)]/12 text-[var(--lg-primary)]"
                        : "border border-[var(--lg-border-strong)] bg-[var(--lg-muted)] text-[var(--lg-fg)]"
                    }`}
                  >
                    {liquidGlass ? tr("liquidGlassModeOn") : tr("liquidGlassModeOff")}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-[13px] font-medium text-[var(--lg-fg)]">
                      {tr("liquidGlassLabel")}
                    </span>
                    <p className="m-0 text-[12px] leading-relaxed text-[var(--lg-muted-fg)]">
                      {tr("liquidGlassDesc")}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <Switch
                      size="md"
                      label=""
                      ariaLabel={tr("liquidGlassLabel")}
                      checked={liquidGlass}
                      onChange={(checked) => setLiquidGlassEnabled(checked)}
                    />
                  </div>
                </div>
              </section>

              {/* Card 1: Unified Hot Update & Reload (status, check, hover-expanding update, hot reload & Git details) */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HugeiconsIcon icon={PowerServiceIcon} className="size-4 text-[var(--lg-primary)]" />
                    <span className="text-[13.5px] font-semibold">{tr("hotUpdateTitle")}</span>
                  </div>
                  {updateBadge}
                </div>
                <p className="m-0 text-[12px] text-[var(--lg-muted-fg)]">{tr("hotUpdateDesc")}</p>

                <div className="flex flex-wrap items-center gap-2">
                  <GlassButtonGroup
                    size="sm"
                    material="tinted"
                    disabled={hotUpdating || isIncompatible}
                    className="bg-[#007AFF] text-white dark:bg-[#0A84FF]"
                  >
                    <GlassButtonGroupItem
                      reveal={hotUpdating ? tr("hotUpdatingShort") : tr("btnHotUpdate")}
                      disabled={hotUpdating || isIncompatible}
                      style={hotUpdating || hasRemoteUpdate ? ({ "--glass-open": 1 } as CSSProperties) : undefined}
                      onClick={() => void onHotUpdate()}
                    >
                      <HugeiconsIcon icon={Download01Icon} />
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>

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

                {isIncompatible && r?.incompatReason && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-700 dark:text-rose-300">
                    {r.incompatReason}
                  </div>
                )}

                {r?.fetchError && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-200">
                    {r.fetchError}
                  </div>
                )}

                {r?.changelog && r.changelog.length > 0 && (
                  <div className="rounded-xl border border-[var(--lg-border)] bg-[var(--lg-muted)]/45 px-3 py-2.5 text-[12px]">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--lg-fg)]">
                        {tr("kvReleaseNotes")} {latestVersionLabel ? `(${latestVersionLabel})` : ""}
                      </span>
                      {safeReleaseUrl && (
                        <a
                          href={safeReleaseUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11.5px] font-medium text-[var(--lg-primary)] hover:underline"
                        >
                          {tr("viewReleaseLink")} ↗
                        </a>
                      )}
                    </div>
                    <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-[var(--lg-muted-fg)]">
                      {r.changelog.slice(0, 6).map((item, idx) => (
                        <li key={idx} className="break-words">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(r || g) && (
                  <dl className="m-0 grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t border-[var(--lg-border)] pt-3 text-[12px]">
                    <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvReleaseVersion")}</dt>
                    <dd className="m-0 flex flex-wrap items-center gap-2 font-mono break-all text-[var(--lg-fg)]">
                      <span>
                        {versionStr}
                        {latestVersionLabel
                          ? hasRemoteUpdate
                            ? ` → ${latestVersionLabel}`
                            : ` (${latestVersionLabel})`
                          : ""}
                      </span>
                      {safeReleaseUrl && !(r?.changelog && r.changelog.length > 0) && (
                        <a
                          href={safeReleaseUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-sans text-[11.5px] font-medium text-[var(--lg-primary)] hover:underline"
                        >
                          {tr("viewReleaseLink")} ↗
                        </a>
                      )}
                    </dd>
                    <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvUpdateSource")}</dt>
                    <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                      {releaseSourceLabel}
                      {r?.releaseBundle?.sha256 ? ` · sha256:${r.releaseBundle.sha256.slice(0, 12)}` : ""}
                    </dd>
                    {g && (g.isGitRepo || g.localHead) && (
                      <>
                        <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvBranchCommit")}</dt>
                        <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                          {g.branch || "-"} @ {g.localHead?.slice(0, 12) || "-"}
                          {g.remoteHead ? ` (${g.upstreamRef} · ${g.remoteHead.slice(0, 12)})` : ""}
                          {g.dirty ? ` · ${tr("statusLocalDirty")}` : ""}
                        </dd>
                      </>
                    )}
                    <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvPluginRoot")}</dt>
                    <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">{g?.pluginRoot || "-"}</dd>
                    <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvLastChecked")}</dt>
                    <dd className="m-0 font-mono text-[var(--lg-fg)]">{formatRelativeTime(lang, lastCheckedAt)}</dd>
                  </dl>
                )}
              </section>

              {/* Card 2: Runtime Environment & Connection */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
                <div className="flex items-center gap-2">
                  <HugeiconsIcon icon={Plug01Icon} className="size-4 text-[var(--lg-muted-fg)]" />
                  <span className="text-[13.5px] font-semibold">{tr("runtimeEnvTitle")}</span>
                </div>
                <dl className="m-0 grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12px]">
                  <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvSidecarPid")}</dt>
                  <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                    {updateStatus?.pid || "-"} · {updateStatus?.bootId || capabilities?.bootId || "-"}
                  </dd>
                  <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvStateDir")}</dt>
                  <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                    {updateStatus?.stateDir || "~/.local/state/agy-orch"}
                  </dd>
                  <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvCodexCli")}</dt>
                  <dd className="m-0 font-mono break-all text-[var(--lg-fg)]">
                    {capabilities?.codexAppServer?.version || tr("notDetected")} (
                    {capabilities?.codexAppServer?.binaryPath || tr("notFound")})
                  </dd>
                  <dt className="font-medium text-[var(--lg-muted-fg)]">{tr("kvAssetVersion")}</dt>
                  <dd className="m-0 font-mono text-[var(--lg-fg)]">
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
                </div>
              </section>
            </div>
          )}
          </div>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}
