import type {
  ActiveQuestionFlow,
  AgentRun,
  ConnectorItem,
  ConversationThread,
  DiffSuggestion,
  ExecutionMode,
  IsolatedProjectTemplate,
  ModelEndpoint,
  PrototypeProject,
  PrototypeSettingsState,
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
  onCreateFile: (path: string) => void;
  onCreateFolder?: (path: string) => void;
  onRenamePath?: (oldPath: string, newPath: string) => void;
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
  onRetryRun?: (runId: string) => void;
  onApprovePlan: (runId: string, approvedSteps?: string[]) => void;
  onStopRun: (runId: string) => void;
  browserUrl: string;
  onNavigateBrowser: (url: string) => void;
  terminalEntries: TerminalEntry[];
  onRunTerminalCommand: (cmd: string) => void;
  onClearTerminal: () => void;
  connectors: ConnectorItem[];
  onToggleConnector?: (id: string) => void;
  onOpenConnectors: (initialView?: "overview" | "browse") => void;
  onOpenShip: (initialTab?: ShipModalTab) => void;
  onOpenSharePreview: () => void;
  models: ModelEndpoint[];
  activeModelId: string;
  onSelectModel: (id: string) => void;
  onOpenModelManager: () => void;
  questionFlow: ActiveQuestionFlow | null;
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
