import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon, CleanIcon } from "@hugeicons/core-free-icons";
import { GlassSlideToConfirm } from "@/components/liquid-glass";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import type { ArchiveDialogState } from "@/types";

export interface ArchiveSlideDialogProps {
  modal: ArchiveDialogState | null;
  onClose: () => void;
  onConfirm: (modal: ArchiveDialogState) => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}

/**
 * Confirmation dialog powered by Liquid Glass `GlassSlideToConfirm`.
 * Used for deliberate archive actions (task / conversation) and one-click stale review cleanup.
 */
export function ArchiveSlideDialog({
  modal,
  onClose,
  onConfirm,
  tr,
}: ArchiveSlideDialogProps) {
  const isStaleClean = modal?.kind === "clean-stale";

  const title = !modal
    ? ""
    : isStaleClean
      ? tr("cleanStaleModalTitle", { n: modal.count || 0 })
      : modal.kind === "archive-thread"
        ? tr("archiveThreadModalTitle")
        : tr("archiveRunModalTitle");

  const description = !modal
    ? ""
    : isStaleClean
      ? tr("cleanStaleModalDesc", { n: modal.count || 0 })
      : tr("archiveItemModalDesc");

  const slideLabel = !modal
    ? ""
    : isStaleClean
      ? tr("slideToCleanStale", { n: modal.count || 0 })
      : modal.kind === "archive-thread"
        ? tr("slideToArchiveThread")
        : tr("slideToArchiveRun");

  const slideKey = modal
    ? `${modal.kind}:${modal.targetId || ""}:${modal.count || 0}`
    : "closed";

  return (
    <GlassDialog open={Boolean(modal)} onOpenChange={(open) => !open && onClose()}>
      <GlassDialogContent className="!w-[min(25rem,calc(100%-2rem))] !gap-3.5">
        <GlassDialogIcon>
          <HugeiconsIcon
            icon={isStaleClean ? CleanIcon : Archive02Icon}
            className={isStaleClean ? "text-amber-600 dark:text-amber-400" : "text-[var(--lg-primary)]"}
          />
        </GlassDialogIcon>

        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription>{description}</GlassDialogDescription>

        {modal?.targetTitle && (
          <div className="truncate rounded-2xl border border-current/12 bg-current/[0.05] px-3.5 py-2 text-center text-[12.5px] font-medium">
            {modal.targetTitle}
          </div>
        )}

        {modal && (
          <div className="py-1.5">
            <GlassSlideToConfirm
              key={slideKey}
              size="sm"
              mirror
              shimmer
              hint
              fillClassName={
                isStaleClean
                  ? "bg-amber-500 text-neutral-950 dark:bg-amber-400 dark:text-neutral-950"
                  : "bg-[#007AFF] text-white dark:bg-[#0A84FF]"
              }
              pendingLabel={isStaleClean ? tr("cleaningShort") : tr("archivingShort")}
              successLabel={isStaleClean ? tr("cleanedShort") : tr("archivedShort")}
              errorLabel={tr("slideRetry")}
              onConfirm={async () => {
                await onConfirm(modal);
                await new Promise((r) => window.setTimeout(r, 420));
                onClose();
              }}
            >
              {slideLabel}
            </GlassSlideToConfirm>
          </div>
        )}

        <GlassDialogFooter>
          <GlassDialogClose>{tr("btnCancel")}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
