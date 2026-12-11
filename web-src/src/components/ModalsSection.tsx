import { NewThreadDialog, ShareDialog } from "@/components/Modals";
import type { BackendCatalog, CapabilitiesData, ChatDraftConfig, OptionItem, ShareModalState } from "@/types";

export function ModalsSection({
  newThreadModalOpen,
  onNewThreadOpenChange,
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
  onCreateThread,
  shareModal,
  isStandalone,
  conversationId,
  onCloseShare,
  onToggleShareSection,
  onEditShareSection,
  onConfirmShare,
  tr,
}: {
  newThreadModalOpen: boolean;
  onNewThreadOpenChange: (open: boolean) => void;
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
  onCreateThread: () => Promise<void>;
  shareModal: ShareModalState | null;
  isStandalone: boolean;
  conversationId: string;
  onCloseShare: () => void;
  onToggleShareSection: (idx: number, enabled: boolean) => void;
  onEditShareSection: (idx: number, markdown: string) => void;
  onConfirmShare: () => Promise<void>;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  return (
    <>
      <NewThreadDialog
        open={newThreadModalOpen}
        onOpenChange={onNewThreadOpenChange}
        draftConfig={draftConfig}
        workspacePaths={workspacePaths}
        capabilities={capabilities}
        catalogs={catalogs}
        sandboxes={sandboxes}
        policies={policies}
        loadingModels={loadingModels}
        onUpdateDraft={onUpdateDraft}
        onRefreshModels={onRefreshModels}
        onOpenAgentSettings={onOpenAgentSettings}
        onCreate={onCreateThread}
        tr={tr}
      />
      <ShareDialog
        modal={shareModal}
        isStandalone={isStandalone}
        conversationId={conversationId}
        onClose={onCloseShare}
        onToggleSection={onToggleShareSection}
        onEditSection={onEditShareSection}
        onConfirm={onConfirmShare}
        tr={tr}
      />
    </>
  );
}
