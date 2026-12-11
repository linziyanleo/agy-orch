export type UiLang = "zh-CN" | "en";
export type ThemeMode = "light" | "dark";
export type DomainTab = "runs" | "codex";
export type RunScope = "conversation" | "workspace" | "unassigned" | "all";
export type RunSubtab = "stream" | "findings" | "diff" | "overview" | "history";
export type FindingFilter = "unresolved" | "blocking" | "all";
export type SettingsTab = "roles" | "agents" | "system";
export type ArchiveFilter = "active" | "archived";

export interface ArchiveDialogState {
  kind: "archive-run" | "archive-thread" | "clean-stale";
  targetId?: string;
  targetTitle?: string;
  count?: number;
}

export interface SidecarBridge {
  conversationId: string;
  isStandalone?: boolean;
  fetch?: (url: string, options?: RequestInit) => Promise<Response>;
  getConversationId?: () => string | Promise<string>;
  onConversationChange?: (cb: (next: string | { conversationId?: string | null } | null) => void) => () => void;
  getWorkspaceUris?: () => Promise<string[]>;
  onWorkspaceChange?: (cb: (uris: string[]) => void) => () => void;
  agent?: {
    sendMessage: (message: string, conversationId?: string) => Promise<{ ok?: boolean; copied?: boolean }>;
  };
  ui?: {
    toggleAuxPane?: (opts: { tabType: string; uri: string }) => void;
    setTabTitle?: (title: string) => void;
  };
}

export interface ModelServiceTier {
  id: string;
  label?: string;
  name?: string;
}

export interface ModelInfo {
  id: string;
  label?: string;
  displayName?: string;
  isDefault?: boolean;
  efforts?: string[];
  defaultEffort?: string;
  serviceTiers?: ModelServiceTier[];
}

export interface OptionItem {
  id: string;
  label?: string;
}

export interface AttachmentItem {
  id: string;
  name: string;
  path: string;
  kind: "image" | "file";
  mimeType?: string;
  size?: number;
  url?: string;
}

export interface CapabilitiesData {
  uiLang?: string;
  sidecarVersion?: string;
  bootId?: string;
  assetVersion?: string;
  codexAppServer?: {
    available: boolean;
    version?: string;
    binaryPath?: string;
    errorMessage?: string;
  };
  models?: ModelInfo[];
  modelsLoaded?: boolean;
  defaults?: {
    model?: string;
    effort?: string;
    sandbox?: string;
    approvalPolicy?: string;
    serviceTier?: string;
    computerUseConfigured?: boolean;
  };
  options?: {
    sandboxes?: OptionItem[];
    approvalPolicies?: OptionItem[];
  };
  backends?: BackendProfileRecord[];
  catalogs?: Record<
    string,
    {
      available?: boolean;
      protocol?: string;
      acpAvailable?: boolean;
      acpBinaryPath?: string | null;
      models?: ModelInfo[];
      efforts?: string[];
      defaults?: { model?: string; effort?: string; mode?: string; serviceTier?: string };
      modes?: Array<{ id: string; name?: string; description?: string }>;
      error?: string | null;
    }
  >;
  computerUse?: {
    enabled?: boolean;
    supported?: boolean;
    configuredInCodex?: boolean;
  };
}

export interface BackendProfileRecord {
  name: string;
  display_name?: string;
  displayName?: string;
  active?: boolean;
  binary?: string;
  resolved_binary?: string | null;
  available?: boolean;
  canResume?: boolean;
  acp?: {
    binary?: string;
    args?: string[];
    fallback_binaries?: string[];
  } | null;
  acp_available?: boolean;
  acpAvailable?: boolean;
  acp_binary?: string | null;
  supportsComputerUse?: boolean;
  supportsImage?: boolean;
  source?: "bundled" | "user";
  profile_path?: string;
  output_protocol?: string;
  capabilities?: Record<string, boolean>;
  defaults?: {
    model?: string;
    effort?: string;
    timeout_sec?: number;
  };
  exec?: {
    base_args?: string[];
    model_flag?: string;
    effort_mode?: string;
    effort_flag?: string;
    sandbox_flag?: string;
    sandbox_map?: Record<string, string>;
    output_schema_flag?: string;
    image_flag?: string;
    cwd_flag?: string;
    prompt_mode?: string;
  };
  resume?: {
    supported?: boolean;
    session_mode?: string;
    session_flag?: string;
  };
}

export interface BackendsApiResponse {
  backends: BackendProfileRecord[];
  userBackendsDir: string;
}

export interface SummaryData {
  pendingApprovalsCount: number;
  runningSkillRunsCount: number;
  runningCodexTurnsCount: number;
  unresolvedBlockingFindingsCount: number;
  staleReviewsCount: number;
  runsStateCursor?: string;
  cursor: string;
  bootId?: string;
  assetVersion?: string;
}

export interface FindingDisposition {
  action: string;
  reason?: string;
  counterEvidence?: string;
  note?: string;
  accepted?: boolean;
  recordedAt?: string;
}

export interface ReviewFinding {
  id: string;
  category: string;
  blocking: boolean;
  unresolvedBlocking: boolean;
  title: string;
  evidence?: string;
  trigger?: string;
  impact?: string;
  minimalFix?: string;
  files?: string[];
  disposition?: FindingDisposition | null;
  history?: FindingDisposition[];
}

export interface RunEventItem {
  seq?: number;
  id?: string;
  timestamp?: string;
  itemType: string;
  status?: string;
  title?: string;
  text?: string;
  command?: {
    cmd: string;
    exitCode?: number | null;
    outputTail?: string;
  };
  fileChanges?: Array<{ kind: string; path: string }>;
  mcpCall?: {
    server: string;
    tool: string;
    argsPreview?: string;
    resultPreview?: string;
  };
}

export interface RunEventPage {
  source: string | null;
  startOffset: number;
  endOffset: number;
  nextBefore: string | null;
  items: Array<RunEventItem & {
    offset: number;
    byteLength: number;
    lineStatus?: "oversized" | "malformed";
  }>;
}

export interface RunChangedFile {
  path: string;
  status: string;
  additions: number | null;
  deletions: number | null;
  inScope: boolean;
}

export interface RunSummary {
  runId: string;
  detailRevision?: string;
  taskId: string;
  goalTitle?: string;
  taskScope?: string;
  groupProgress?: { completed: number; total: number };
  parentReportCursor?: string;
  command: string;
  backend: string;
  model?: string;
  effort?: string;
  sandbox?: string;
  round?: number;
  maxRounds?: number;
  cwd: string;
  effectiveCwd: string;
  worktreePath?: string | null;
  conversationId?: string;
  matchSource?: string;
  archived?: boolean;
  archivedAt?: string | null;
  executionStatus: string;
  acceptanceStatus?: string;
  freshnessStatus?: string;
  boundaryViolation?: boolean;
  boundaryViolations?: string[];
  failureKind?: string | null;
  failureMessage?: string | null;
  startedAt: string;
  endedAt?: string | null;
  changedFilesCount?: number;
  linkedThreadId?: string | null;
  canTakeover?: boolean;
  takeoverBlockedReason?: "missing_directory" | null;
  backendSessionId?: string | null;
  findingCounts?: {
    total?: number;
    blocking?: number;
    unresolvedBlocking?: number;
  };
  liveActivity?: {
    summary?: string;
    updatedAt?: string;
  };
}

export interface ParentActivity {
  title?: string;
  reports: Array<{ name: string; summary: string }>;
  timeline: Array<{ kind: "watcherWaiting" | "watcherReported"; timestamp: string | null }>;
}

export interface ParentReportSelection {
  runId: string;
  conversationId: string;
  parentTitle: string;
  reportName: string;
  summary: string;
  cwd: string;
  completedCount?: number;
  totalCount?: number;
  reportCursor?: string;
}

export interface RunDetail extends RunSummary {
  resultSources?: { record: string; lastMessage: string | null; events: string };
  events?: {
    totalCount: number;
    items: RunEventItem[];
  };
  stderrTail?: {
    lineCount: number;
    lines: string[];
  };
  changedFiles?: RunChangedFile[];
  parsedOutput?: {
    kind: "review" | "delegate" | "dispatch" | "custom";
    sources?: { commit: string; links: { target: string; path: string; line: number; endLine?: number }[] };
    summary?: string;
    text?: string;
    data?: unknown;
    findings?: ReviewFinding[];
  } | null;
}

export interface CodexApproval {
  approvalId: string;
  threadId: string;
  kind: "commandExecution" | "fileChange" | "permissions" | "requestUserInput" | string;
  title: string;
  reason?: string;
  riskLevel?: "low" | "medium" | "high";
  commandPayload?: {
    command: string;
    cwd: string;
    sandbox: string;
  };
  fileChangePayload?: {
    files: Array<{ kind: string; path: string; unifiedDiff?: string }>;
  };
  permissionsPayload?: {
    scopes: Array<{ label: string; detail: string }>;
  };
  userInputPayload?: {
    question: string;
    options?: Array<{ id: string; label: string }>;
    allowFreeText?: boolean;
    isSecret?: boolean;
  };
}

export interface CodexTurnBlock {
  kind: "reasoning" | "command" | "file_diff" | "mcp_tool" | "markdown" | string;
  status?: string;
  summary?: string;
  fullText?: string;
  durationMs?: number;
  command?: string;
  exitCode?: number | null;
  output?: string;
  changeKind?: string;
  path?: string;
  additions?: number;
  deletions?: number;
  unifiedDiff?: string;
  server?: string;
  tool?: string;
  text?: string;
}

export interface CodexTurn {
  turnId: string;
  role: "user" | "assistant";
  status?: string;
  isSteer?: boolean;
  userText?: string;
  attachments?: AttachmentItem[];
  durationMs?: number;
  blocks?: CodexTurnBlock[];
}

export interface CodexThreadSummary {
  threadId: string;
  backend?: string;
  protocol?: string;
  computerUse?: boolean;
  archived?: boolean;
  archivedAt?: string | null;
  title: string;
  status: string;
  cwd: string;
  model: string;
  effort?: string;
  sandbox: string;
  approvalPolicy?: string;
  serviceTier?: string;
  updatedAt: string;
  pendingApprovalsCount: number;
  originRun?: {
    runId: string;
    command: string;
    summary?: string;
  } | null;
}

export interface CodexThreadDetail extends CodexThreadSummary {
  cursor?: number;
  turns: CodexTurn[];
  pendingApprovals: CodexApproval[];
  touchedFiles?: Array<{ status: string; path: string }>;
  approvalHistory?: Array<{ decision: string; title: string }>;
}

export interface ReleaseUpdateInfo {
  currentVersion: string;
  latestVersion?: string | null;
  tag?: string | null;
  channel?: string | null;
  releasedAt?: string | null;
  minNodeVersion?: string | null;
  minAntigravityVersion?: string | null;
  minInsidersBuild?: string | null;
  hasRemoteUpdate: boolean;
  compatible: boolean;
  incompatReason?: string | null;
  changelog?: string[];
  releaseUrl?: string | null;
  releaseBundle?: {
    filename: string;
    bytes?: number | null;
    sha256?: string | null;
    url: string;
  } | null;
  source?: "latest-json" | "github-api" | "local" | "skipped" | "none" | string;
  checkedAt?: string;
  fetchError?: string | null;
}

export interface UpdateStatusData {
  sidecarVersion: string;
  bootId: string;
  pid?: number;
  assetVersion?: string;
  stateDir?: string;
  hasRemoteUpdate?: boolean;
  updateMode?: string;
  release?: ReleaseUpdateInfo;
  git?: {
    isGitRepo?: boolean;
    updateMode?: string;
    branch?: string | null;
    localHead?: string | null;
    remoteHead?: string | null;
    remoteName?: string | null;
    upstreamRef?: string | null;
    dirty?: boolean;
    hasRemoteUpdate?: boolean;
    releaseTag?: string | null;
    releaseVersion?: string | null;
    fetchError?: string;
    pluginRoot?: string;
    checkedAt?: string;
  };
}

export interface ShareSection {
  key: string;
  markdown: string;
  enabled: boolean;
}

export interface ShareModalState {
  title: string;
  sections: ShareSection[];
  sending: boolean;
}

export interface ChatDraftConfig {
  backend: string;
  protocol?: "auto" | "acp" | "app-server";
  cwd: string;
  useWorktree: boolean;
  computerUse: boolean;
  model: string;
  effort: string;
  sandbox: string;
  approvalPolicy: string;
  serviceTier: string;
}

export interface ModelPickerValue {
  backend: string;
  model: string;
  effort: string;
  serviceTier?: string;
  sandbox?: string;
  approvalPolicy?: string;
  computerUse?: boolean;
}

export interface BackendCatalog {
  name: string;
  label: string;
  available?: boolean;
  protocol?: string;
  acpAvailable?: boolean;
  models: ModelInfo[];
  efforts?: string[];
  defaults?: {
    model?: string;
    effort?: string;
    serviceTier?: string;
  };
}

export interface RoleServerRecord {
  builtin?: boolean;
  icon?: string | null;
  backend?: string;
  model?: string | null;
  effort?: string | null;
  max_rounds?: number | null;
  timeout_sec?: number | null;
  description?: string | null;
  has_custom_prompt?: boolean;
  prompt_text?: string | null;
  default_prompt_text?: string | null;
  has_custom_output_schema?: boolean;
  output_schema?: Record<string, unknown> | null;
  default_output_schema?: Record<string, unknown> | null;
}

export interface RolesApiResponse {
  roles: Record<string, RoleServerRecord>;
  schemaTemplates?: {
    review?: Record<string, unknown>;
    delegate?: Record<string, unknown>;
    basic?: Record<string, unknown>;
  };
  backends?: Array<{
    name: string;
    display_name?: string;
    available?: boolean;
    acp_available?: boolean;
    defaults?: { model?: string; effort?: string };
  }>;
  models?: ModelInfo[];
  defaults?: { model?: string; effort?: string };
  catalogs?: Record<
    string,
    {
      available?: boolean;
      protocol?: string;
      acpAvailable?: boolean;
      models?: ModelInfo[];
      efforts?: string[];
      defaults?: { model?: string; effort?: string };
    }
  >;
  userConfigPath?: string;
}
