import type {
  ActiveQuestionFlow,
  AgentRun,
  AgentSmartSuggestion,
  ConnectorItem,
  ConversationThread,
  DiffSuggestion,
  ExecutionMode,
  IsolatedProjectTemplate,
  ModelEndpoint,
  PrototypeProject,
  PrototypeSettingsState,
  QueuedPromptItem,
  ShipModalTab,
  StageTab,
  TerminalEntry,
  ViewSurface,
  WorkspaceCheckpoint,
  WorkspaceFile,
} from "../data/prototypeEngine";

export interface SyncedGyraAccount {
  id: string;
  email?: string;
  displayName: string;
  isSuper?: boolean;
  planLabel: string;
}

export interface DirectionSharedProps {
  gyraAccount?: SyncedGyraAccount | null;
  onGoToMainDashboard?: () => void;
  onSignOutGyra?: () => void;
  surface: ViewSurface;
  onChangeSurface: (surface: ViewSurface) => void;
  projects: PrototypeProject[];
  conversationProjects?: PrototypeProject[];
  activeProject: PrototypeProject;
  projectRootFolder: string;
  onSelectProject: (projectId: string) => void;
  onCreateIsolatedProject: (name: string, template: IsolatedProjectTemplate) => void;
  onAddProjectToConversation?: (name: string, template: IsolatedProjectTemplate) => void;
  conversations?: ConversationThread[];
  activeConversationId?: string;
  onSelectConversation?: (conversationId: string) => void;
  onNewConversation?: (projectId?: string) => void;
  files: Record<string, WorkspaceFile>;
  directories?: string[];
  gitStatus?: Record<string, "M" | "A" | "U" | "D">;
  openTabs?: string[];
  onCloseTab?: (path: string) => void;
  activeFilePath: string;
  onSelectFile: (path: string) => void;
  onUpdateFile: (path: string, content: string) => void;
  onSaveFile?: (path: string, content: string) => void;
  onCreateFile: (path: string) => void;
  onCreateFolder?: (path: string) => void;
  onRenamePath?: (oldPath: string, newPath: string) => void;
  onDuplicatePath?: (path: string) => void;
  onDeletePath?: (path: string) => void;
  onSaveCrawledFile: (path: string, content: string) => void;
  onRevertFile: (path: string) => void;
  onUploadFiles: (uploads: Array<{ name: string; content: string }>) => string[];
  onRefreshWorkspace?: () => void;
  appliedDiffIds: Record<string, boolean>;
  onApplyDiffSuggestion: (suggestion: DiffSuggestion) => void;
  onRevertDiffSuggestion: (suggestion: DiffSuggestion) => void;
  onApplyAllDiffSuggestions: (suggestions: DiffSuggestion[]) => void;
  onRevertAllDiffSuggestions: (suggestions: DiffSuggestion[]) => void;
  activeTab: StageTab;
  onChangeTab: (tab: StageTab) => void;
  runs: AgentRun[];
  activeRunId: string;
  onSelectRun: (runId: string) => void;
  onSubmitPrompt: (prompt: string, mode: ExecutionMode) => void;
  aiSuggestions?: AgentSmartSuggestion[];
  aiSuggestionsLoading?: boolean;
  aiSuggestionsSource?: "ai" | "workspace_analysis";
  aiSuggestionsDismissed?: boolean;
  onRefreshAiSuggestions?: () => void;
  onDismissAiSuggestions?: () => void;
  queuedPrompts?: QueuedPromptItem[];
  onEditQueuedPrompt?: (id: string) => void;
  onDeleteQueuedPrompt?: (id: string) => void;
  onSteerQueuedPrompt?: (id: string) => void;
  onRevertSteeringToPrompt?: (id: string) => void;
  composerExternalInsert?: { text: string; nonce: number; replace?: boolean } | null;
  onRetryRun?: (runId: string) => void;
  onReverseRun?: (runId: string) => void;
  onApprovePlan: (runId: string, approvedSteps?: string[]) => void;
  onStopRun: (runId: string) => void;
  browserUrl: string;
  onNavigateBrowser: (url: string) => void;
  terminalEntries: TerminalEntry[];
  onRunTerminalCommand: (cmd: string, opts?: { sessionId?: string; cwd?: string }) => void;
  onStopTerminalJob?: (jobId: string) => void;
  onClearTerminal: (sessionId?: string) => void;
  onRestartSandbox?: () => void;
  connectors: ConnectorItem[];
  onToggleConnector?: (id: string) => void;
  onOpenConnectors: (initialView?: "overview" | "browse") => void;
  onOpenShip: (initialTab?: ShipModalTab) => void;
  onOpenSharePreview: () => void;
  models: ModelEndpoint[];
  activeModelId: string;
  onSelectModel: (id: string) => void;
  onUpdateModelEffort?: (id: string, effort: string) => void;
  onRemoveModel?: (id: string) => void;
  onOpenModelManager: () => void;
  questionFlow: ActiveQuestionFlow | null;
  onUpdateQuestionFlow: (nextFlow: ActiveQuestionFlow) => void;
  onSubmitQuestionFlow: (finalFlow: ActiveQuestionFlow) => void;
  onAnswerQuestion: (answerText: string) => void;
  onChangeQuestionPage: (nextIdx: number) => void;
  onDismissQuestionFlow: () => void;
  onTriggerQuestionFlow: () => void;
  checkpoints: WorkspaceCheckpoint[];
  activeCheckpointId: string;
  onRestoreCheckpoint: (checkpointId: string) => void;
  settings: PrototypeSettingsState;
  onChangeSettings: (patch: Partial<PrototypeSettingsState>) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}
