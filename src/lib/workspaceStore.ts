"use client";

import { create } from "zustand";
import type {
  ActiveQuestionFlow,
  ArenaState,
  BrowserState,
  CanvasElementStyle,
  ChatMessage,
  ChatSessionRecord,
  CheckpointItem,
  DiffFile,
  ExperienceMode,
  GenUiBlock,
  KanbanState,
  LiveChecklistStep,
  ModelTier,
  ReplayFrame,
  SchemaState,
  StreamSpeed,
  TerminalLine,
  ViewportMode,
  VirtualFile,
  VpsEnvVar,
  VpsProjectSummary,
  WorkspaceArtifact,
  WorkspaceSnapshot,
  WorkspaceTab,
} from "./demoTypes";
import { StreamOrchestrator, type StreamTelemetry } from "./streamEngine";

function cloneSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as WorkspaceSnapshot;
}

export function createEmptySnapshot(defaultTab: WorkspaceTab = "preview"): WorkspaceSnapshot {
  return {
    messages: [],
    files: {},
    activeFilePath: null,
    diffs: [],
    terminalLines: [],
    activeTab: defaultTab,
    availableTabs: ["preview", "code", "diff", "terminal"],
    previewKind: "none",
    previewStage: 0,
    previewMeta: {},
  };
}

export interface SandboxConnection {
  checked: boolean;
  configured: boolean;
  sandboxId: string | null;
  previewUrl: string | null;
}

export function computeDiffStats(
  before: string | undefined,
  after: string,
): { additions: number; deletions: number } {
  const afterLines = after ? after.split("\n") : [];
  if (!before) {
    return { additions: afterLines.length, deletions: 0 };
  }
  const beforeLines = before.split("\n");
  const beforeCounts = new Map<string, number>();
  for (const line of beforeLines) {
    beforeCounts.set(line, (beforeCounts.get(line) ?? 0) + 1);
  }
  let matched = 0;
  for (const line of afterLines) {
    const count = beforeCounts.get(line) ?? 0;
    if (count > 0) {
      matched += 1;
      beforeCounts.set(line, count - 1);
    }
  }
  return {
    additions: Math.max(0, afterLines.length - matched),
    deletions: Math.max(0, beforeLines.length - matched),
  };
}

const SESSION_STORAGE_KEY = "gyra:coding:session:v4";

const INITIAL_VPS_PROJECTS: VpsProjectSummary[] = [
  {
    id: "proj-saas-rev",
    name: "saas-revenue-dashboard",
    slug: "saas-revenue-dashboard",
    rootPath: "/srv/workspaces/saas-revenue-dashboard",
    port: 3000,
    status: "running",
    demoId: "demo1",
    updatedAt: "active",
    envVars: [
      { id: "env-1", key: "NEXT_PUBLIC_APP_ENV", value: "development" },
      { id: "env-2", key: "DATABASE_URL", value: "postgres://gyra:***@127.0.0.1:5432/revops" },
    ],
  },
  {
    id: "proj-pricing-arena",
    name: "pricing-calculator-arena",
    slug: "pricing-calculator-arena",
    rootPath: "/srv/workspaces/pricing-calculator-arena",
    port: 3001,
    status: "idle",
    demoId: "demo2",
    updatedAt: "isolated",
  },
  {
    id: "proj-q4-schema",
    name: "enterprise-postgres-erd",
    slug: "enterprise-postgres-erd",
    rootPath: "/srv/workspaces/enterprise-postgres-erd",
    port: 3002,
    status: "idle",
    demoId: "demo3",
    updatedAt: "isolated",
  },
  {
    id: "proj-checkout-qa",
    name: "checkout-e2e-qa",
    slug: "checkout-e2e-qa",
    rootPath: "/srv/workspaces/checkout-e2e-qa",
    port: 3003,
    status: "idle",
    demoId: "demo4",
    updatedAt: "isolated",
  },
  {
    id: "proj-billing-mcp",
    name: "billing-webhooks-prod",
    slug: "billing-webhooks-prod",
    rootPath: "/srv/workspaces/billing-webhooks-prod",
    port: 3004,
    status: "deployed",
    demoId: "demo10",
    deployUrl: "https://billing-fix-lin402-iad1.gyra.app",
    updatedAt: "deployed",
  },
];

export type DevPackTab = "mcp" | "github" | "packages" | "env";

export interface WorkspaceStore {
  activeDemoId: string;
  modelTier: ModelTier;
  speed: StreamSpeed;
  viewportMode: ViewportMode;
  experienceMode: ExperienceMode;
  commandPaletteOpen: boolean;
  mobileDrawerOpen: boolean;
  workspaceOpen: boolean;
  vpsSidebarOpen: boolean;
  desktopSidebarOpen: boolean;
  showScrubber: boolean;
  humanTakeover: boolean;
  demoSwitcherOpen: boolean;
  dualMode: boolean;
  enginesModalOpen: boolean;
  devPackOpen: boolean;
  devPackTab: DevPackTab;
  sandbox: SandboxConnection;

  vpsProjects: VpsProjectSummary[];
  activeProjectId: string;
  chatSessions: ChatSessionRecord[];
  activeSessionId: string;
  activeQuestionFlow: ActiveQuestionFlow | null;

  live: WorkspaceSnapshot;
  frames: ReplayFrame[];
  scrubIndex: number | null; // null = live tail; number = viewing historical frame

  telemetry: StreamTelemetry;
  orchestrator: StreamOrchestrator;

  // Shell actions
  setActiveDemoId: (demoId: string) => void;
  setModelTier: (tier: ModelTier) => void;
  setSpeed: (speed: StreamSpeed) => void;
  setViewportMode: (mode: ViewportMode) => void;
  setExperienceMode: (mode: ExperienceMode) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setMobileDrawerOpen: (open: boolean) => void;
  setWorkspaceOpen: (open: boolean) => void;
  setVpsSidebarOpen: (open: boolean) => void;
  setDesktopSidebarOpen: (open: boolean) => void;
  setShowScrubber: (show: boolean) => void;
  setDemoSwitcherOpen: (open: boolean) => void;
  setDualMode: (enabled: boolean) => void;
  setEnginesModalOpen: (open: boolean) => void;
  setDevPackOpen: (open: boolean) => void;
  openDevPack: (tab?: DevPackTab) => void;
  setHumanTakeover: (enabled: boolean) => void;
  undoLastChange: () => boolean;

  // Chat Session Management (Antigravity left sidebar)
  createNewChatSession: (projectId?: string | null, initialTitle?: string) => ChatSessionRecord;
  selectChatSession: (sessionId: string) => void;
  renameChatSession: (sessionId: string, title: string) => void;
  togglePinChatSession: (sessionId: string) => void;
  archiveChatSession: (sessionId: string) => void;
  deleteChatSession: (sessionId: string) => void;
  togglePause: () => void;
  abortRun: () => void;
  openFileInEditor: (filePath: string) => void;
  openDiffReview: () => void;
  openPreviewPanel: () => void;
  upsertArtifact: (artifact: WorkspaceArtifact) => void;
  setActiveArtifactId: (id: string | null) => void;
  checkSandboxBackend: () => Promise<void>;
  persistSession: () => void;
  hydrateSession: () => boolean;

  // VPS Project isolation actions
  createVpsProject: (name: string) => VpsProjectSummary;
  switchVpsProject: (projectId: string) => VpsProjectSummary | null;
  deployActiveProject: () => string;
  addProjectEnvVar: (key: string, value: string) => void;
  removeProjectEnvVar: (envId: string) => void;
  toggleProjectStatus: (projectId: string) => void;

  // Ephemeral paginated question box actions
  setActiveQuestionFlow: (flow: ActiveQuestionFlow | null) => void;
  answerCurrentQuestion: (answerText: string) => { finished: boolean; answers: Record<string, string>; gateId?: string };
  setQuestionPage: (index: number) => void;
  dismissQuestionFlow: () => void;

  // Live workspace mutation helpers
  resetWorkspace: (defaultTab: WorkspaceTab, availableTabs?: WorkspaceTab[], clearHistory?: boolean) => void;
  clearConversation: () => void;
  setActiveTab: (tab: WorkspaceTab) => void;
  setAvailableTabs: (tabs: WorkspaceTab[]) => void;
  setActiveFilePath: (path: string | null) => void;

  pushMessage: (msg: ChatMessage) => void;
  updateMessage: (msgId: string, updater: (msg: ChatMessage) => ChatMessage) => void;
  upsertBlock: (msgId: string, block: GenUiBlock) => void;
  updateBlock: <T extends GenUiBlock>(
    msgId: string,
    blockId: string,
    updater: (block: T) => T,
  ) => void;

  upsertFile: (file: VirtualFile) => void;
  deleteFile: (path: string) => void;
  renameFile: (oldPath: string, newPath: string) => void;
  duplicateFile: (path: string) => string | null;
  updateFileContent: (
    path: string,
    content: string,
    opts?: { activeLine?: number; isStreaming?: boolean; modified?: boolean },
  ) => void;

  setDiffs: (diffs: DiffFile[]) => void;
  appendTerminalLine: (line: TerminalLine) => void;
  clearTerminal: () => void;

  setPreview: (
    kind: WorkspaceSnapshot["previewKind"],
    stage: number,
    meta?: Record<string, unknown>,
  ) => void;
  patchPreviewMeta: (patch: Record<string, unknown>) => void;

  setArenaState: (updater: (prev?: ArenaState) => ArenaState | undefined) => void;
  setBrowserState: (updater: (prev?: BrowserState) => BrowserState | undefined) => void;
  setKanbanState: (updater: (prev?: KanbanState) => KanbanState | undefined) => void;
  setSchemaState: (updater: (prev?: SchemaState) => SchemaState | undefined) => void;
  setCanvasState: (updater: (prev?: CanvasElementStyle) => CanvasElementStyle | undefined) => void;
  setCheckpoints: (checkpoints: CheckpointItem[], activeId?: string) => void;
  setLiveSteps: (steps: LiveChecklistStep[]) => void;

  // Replay scrubber & time travel
  captureFrame: (label: string, checkpointId?: string) => void;
  setScrubIndex: (index: number | null) => void;
  restoreFrame: (index: number, note?: string) => void;
  getEffectiveSnapshot: () => WorkspaceSnapshot;
}

export const useCodingStore = create<WorkspaceStore>((set, get) => {
  const orchestrator = new StreamOrchestrator({
    onTelemetry: (telemetry) => {
      set({ telemetry });
    },
    onFrameCapture: (label, checkpointId) => {
      get().captureFrame(label, checkpointId);
    },
  });

  return {
    activeDemoId: "demo1",
    modelTier: "gyra-max",
    speed: 1,
    viewportMode: "desktop",
    experienceMode: "simple",
    commandPaletteOpen: false,
    mobileDrawerOpen: false,
    workspaceOpen: false,
    vpsSidebarOpen: false,
    desktopSidebarOpen: true,
    showScrubber: false,
    humanTakeover: false,
    demoSwitcherOpen: false,
    dualMode: false,
    enginesModalOpen: false,
    devPackOpen: false,
    devPackTab: "mcp",
    sandbox: {
      checked: false,
      configured: false,
      sandboxId: null,
      previewUrl: null,
    },
    vpsProjects: INITIAL_VPS_PROJECTS,
    activeProjectId: INITIAL_VPS_PROJECTS[0].id,
    chatSessions: [
      {
        id: "sess-initial-1",
        projectId: INITIAL_VPS_PROJECTS[0].id,
        title: "New App Build",
        updatedAt: "now",
        pinned: false,
      },
    ],
    activeSessionId: "sess-initial-1",
    activeQuestionFlow: null,

    live: createEmptySnapshot("preview"),
    frames: [],
    scrubIndex: null,

    telemetry: {
      tokensPerSec: 0,
      totalTokens: 0,
      ttftMs: null,
      activeStreams: 0,
      state: "idle",
    },
    orchestrator,

    setActiveDemoId: (demoId) => set({ activeDemoId: demoId, scrubIndex: null, humanTakeover: false }),
    setModelTier: (modelTier) => set({ modelTier }),
    setSpeed: (speed) => {
      get().orchestrator.setSpeed(speed);
      set({ speed });
    },
    setViewportMode: (viewportMode) => set({ viewportMode }),
    setExperienceMode: (experienceMode) => set({ experienceMode }),
    setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
    setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),
    setWorkspaceOpen: (workspaceOpen) => set({ workspaceOpen }),
    setVpsSidebarOpen: (vpsSidebarOpen) => set({ vpsSidebarOpen }),
    setDesktopSidebarOpen: (desktopSidebarOpen) => set({ desktopSidebarOpen }),
    setShowScrubber: (showScrubber) => set({ showScrubber }),

    undoLastChange: () => {
      const state = get();
      if (state.frames.length < 2) return false;
      const targetIndex = state.frames.length - 2;
      const target = state.frames[targetIndex];
      if (!target) return false;
      set({
        live: cloneSnapshot(target.snapshot),
        frames: state.frames.slice(0, targetIndex + 1),
        scrubIndex: null,
      });
      return true;
    },

    createNewChatSession: (projectId, initialTitle) => {
      const state = get();
      // Save current active session snapshot before creating new one
      const savedSessions = state.chatSessions.map((sess) =>
        sess.id === state.activeSessionId
          ? { ...sess, snapshot: cloneSnapshot(state.live) }
          : sess,
      );
      const targetProjectId = projectId !== undefined ? projectId : state.activeProjectId;
      const fresh = createEmptySnapshot("preview");
      // Preserve current project's real files when starting a fresh chat inside the same project
      if (targetProjectId && targetProjectId === state.activeProjectId) {
        fresh.files = cloneSnapshot(state.live).files;
        fresh.activeFilePath = state.live.activeFilePath;
        fresh.availableTabs = state.live.availableTabs;
      }
      const newSession: ChatSessionRecord = {
        id: `sess-${Date.now()}`,
        projectId: targetProjectId,
        title: initialTitle || "New Conversation",
        updatedAt: "just now",
        pinned: false,
        archived: false,
      };
      state.orchestrator.abort();
      set({
        chatSessions: [newSession, ...savedSessions],
        activeSessionId: newSession.id,
        activeProjectId: targetProjectId ?? state.activeProjectId,
        live: fresh,
        frames: [],
        scrubIndex: null,
        activeQuestionFlow: null,
        vpsSidebarOpen: false,
      });
      return newSession;
    },

    selectChatSession: (sessionId) => {
      const state = get();
      const target = state.chatSessions.find((s) => s.id === sessionId);
      if (!target) return;
      if (target.id === state.activeSessionId) {
        set({ vpsSidebarOpen: false });
        return;
      }
      const savedSessions = state.chatSessions.map((sess) =>
        sess.id === state.activeSessionId
          ? { ...sess, snapshot: cloneSnapshot(state.live), hasUnread: false }
          : sess.id === sessionId
            ? { ...sess, hasUnread: false }
            : sess,
      );
      state.orchestrator.abort();
      set({
        chatSessions: savedSessions,
        activeSessionId: target.id,
        activeProjectId: target.projectId ?? state.activeProjectId,
        live: target.snapshot ? cloneSnapshot(target.snapshot) : createEmptySnapshot("preview"),
        scrubIndex: null,
        activeQuestionFlow: null,
        vpsSidebarOpen: false,
      });
    },

    renameChatSession: (sessionId, title) =>
      set((state) => ({
        chatSessions: state.chatSessions.map((s) =>
          s.id === sessionId ? { ...s, title: title.trim() || s.title } : s,
        ),
      })),

    togglePinChatSession: (sessionId) =>
      set((state) => ({
        chatSessions: state.chatSessions.map((s) =>
          s.id === sessionId ? { ...s, pinned: !s.pinned } : s,
        ),
      })),

    archiveChatSession: (sessionId) =>
      set((state) => ({
        chatSessions: state.chatSessions.map((s) =>
          s.id === sessionId ? { ...s, archived: !s.archived } : s,
        ),
      })),

    deleteChatSession: (sessionId) =>
      set((state) => {
        const remaining = state.chatSessions.filter((s) => s.id !== sessionId);
        if (remaining.length === 0) {
          const fallback: ChatSessionRecord = {
            id: `sess-${Date.now()}`,
            projectId: state.activeProjectId,
            title: "New Conversation",
            updatedAt: "just now",
          };
          return {
            chatSessions: [fallback],
            activeSessionId: fallback.id,
            live: createEmptySnapshot("preview"),
          };
        }
        if (state.activeSessionId === sessionId) {
          return {
            chatSessions: remaining,
            activeSessionId: remaining[0].id,
            live: remaining[0].snapshot
              ? cloneSnapshot(remaining[0].snapshot)
              : createEmptySnapshot("preview"),
          };
        }
        return { chatSessions: remaining };
      }),

    createVpsProject: (rawName) => {
      const slug = rawName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-|-$/g, "") || `app-${Date.now().toString().slice(-4)}`;
      const state = get();
      // Save current project's isolated snapshot before switching
      const savedList = state.vpsProjects.map((p) =>
        p.id === state.activeProjectId
          ? { ...p, snapshot: cloneSnapshot(state.live) }
          : p,
      );
      const nextPort = 3000 + savedList.length;
      const newProj: VpsProjectSummary = {
        id: `proj-${slug}-${Date.now()}`,
        name: slug,
        slug,
        rootPath: `/srv/workspaces/${slug}`,
        port: nextPort,
        status: "running",
        updatedAt: "just now",
      };
      const fresh = createEmptySnapshot("preview");
      fresh.files = {
        "package.json": {
          path: "package.json",
          language: "json",
          content: JSON.stringify(
            {
              name: slug,
              private: true,
              scripts: { dev: `next dev -p ${nextPort}`, build: "next build" },
            },
            null,
            2,
          ),
        },
        "src/app/page.tsx": {
          path: "src/app/page.tsx",
          language: "tsx",
          content: `export default function Home() {\n  return (\n    <main className="p-8">\n      <h1>${slug}</h1>\n      <p>Isolated VPS workspace at /srv/workspaces/${slug}</p>\n    </main>\n  );\n}\n`,
        },
      };
      fresh.activeFilePath = "src/app/page.tsx";
      fresh.messages = [
        {
          id: `init-${Date.now()}`,
          role: "assistant",
          timestamp: new Date().toTimeString().slice(0, 8),
          worked: {
            id: `wk-init-${Date.now()}`,
            durationSec: 1,
            isRunning: false,
            stepsCompleted: 2,
            stepsTotal: 2,
            subGroups: [
              {
                id: `sg-init-${Date.now()}`,
                summary: `Initialized /srv/workspaces/${slug}`,
                items: [
                  { id: "np1", kind: "file_create", label: "package.json", filePath: "package.json", additions: 8, deletions: 0 },
                  { id: "np2", kind: "file_create", label: "page.tsx", filePath: "src/app/page.tsx", additions: 8, deletions: 0 },
                ],
              },
            ],
          },
          text: `Created isolated VPS directory \`/srv/workspaces/${slug}\` on port \`:${nextPort}\`. Everything you build or deploy here stays completely separate from your other projects.`,
        },
      ];
      state.orchestrator.abort();
      set({
        vpsProjects: [newProj, ...savedList],
        activeProjectId: newProj.id,
        live: fresh,
        frames: [
          {
            id: `frame-init-${Date.now()}`,
            index: 0,
            label: `Created ${slug}`,
            timestampMs: Date.now(),
            snapshot: cloneSnapshot(fresh),
          },
        ],
        scrubIndex: null,
        activeQuestionFlow: null,
        vpsSidebarOpen: false,
      });
      return newProj;
    },

    switchVpsProject: (projectId) => {
      const state = get();
      const target = state.vpsProjects.find((p) => p.id === projectId);
      if (!target) return null;
      if (target.id === state.activeProjectId) {
        set({ vpsSidebarOpen: false });
        return target;
      }
      // Persist current project's isolated state
      const updatedProjects = state.vpsProjects.map((p) =>
        p.id === state.activeProjectId
          ? { ...p, snapshot: cloneSnapshot(state.live) }
          : p,
      );
      state.orchestrator.abort();
      if (target.snapshot) {
        set({
          vpsProjects: updatedProjects,
          activeProjectId: target.id,
          activeDemoId: target.demoId ?? state.activeDemoId,
          live: cloneSnapshot(target.snapshot),
          scrubIndex: null,
          activeQuestionFlow: null,
          vpsSidebarOpen: false,
        });
      } else {
        set({
          vpsProjects: updatedProjects,
          activeProjectId: target.id,
          activeDemoId: target.demoId ?? state.activeDemoId,
          scrubIndex: null,
          activeQuestionFlow: null,
          vpsSidebarOpen: false,
        });
      }
      return target;
    },

    deployActiveProject: () => {
      const state = get();
      const active = state.vpsProjects.find((p) => p.id === state.activeProjectId);
      const slug = active?.slug ?? "workspace";
      const url = `https://${slug}.gyra.app`;
      set({
        vpsProjects: state.vpsProjects.map((p) =>
          p.id === state.activeProjectId
            ? { ...p, status: "deployed", deployUrl: url, updatedAt: "deployed" }
            : p,
        ),
      });
      return url;
    },

    addProjectEnvVar: (key, value) =>
      set((state) => ({
        vpsProjects: state.vpsProjects.map((p) => {
          if (p.id !== state.activeProjectId) return p;
          const next: VpsEnvVar = {
            id: `env-${Date.now()}`,
            key: key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
            value,
          };
          return { ...p, envVars: [...(p.envVars ?? []), next] };
        }),
      })),

    removeProjectEnvVar: (envId) =>
      set((state) => ({
        vpsProjects: state.vpsProjects.map((p) =>
          p.id === state.activeProjectId
            ? { ...p, envVars: (p.envVars ?? []).filter((e) => e.id !== envId) }
            : p,
        ),
      })),

    toggleProjectStatus: (projectId) =>
      set((state) => ({
        vpsProjects: state.vpsProjects.map((p) =>
          p.id === projectId
            ? {
                ...p,
                status: p.status === "running" ? "idle" : "running",
                updatedAt: p.status === "running" ? "stopped" : "running",
              }
            : p,
        ),
      })),

    setActiveQuestionFlow: (activeQuestionFlow) => set({ activeQuestionFlow }),

    answerCurrentQuestion: (answerText) => {
      const flow = get().activeQuestionFlow;
      if (!flow) return { finished: true, answers: {} };
      const currentQ = flow.questions[flow.currentIndex];
      const nextAnswers = {
        ...flow.answers,
        [currentQ?.id ?? `q${flow.currentIndex}`]: answerText,
      };
      const nextIndex = flow.currentIndex + 1;
      if (nextIndex < flow.questions.length) {
        set({
          activeQuestionFlow: {
            ...flow,
            currentIndex: nextIndex,
            answers: nextAnswers,
          },
        });
        return { finished: false, answers: nextAnswers, gateId: flow.gateId };
      }
      // All questions answered — cleanly dismiss the ephemeral box and resolve gate!
      set({ activeQuestionFlow: null });
      if (flow.gateId) {
        get().orchestrator.resolveGate(flow.gateId, nextAnswers);
      }
      return { finished: true, answers: nextAnswers, gateId: flow.gateId };
    },

    setQuestionPage: (index) =>
      set((state) => {
        if (!state.activeQuestionFlow) return state;
        const clamped = Math.max(
          0,
          Math.min(state.activeQuestionFlow.questions.length - 1, index),
        );
        return {
          activeQuestionFlow: { ...state.activeQuestionFlow, currentIndex: clamped },
        };
      }),

    dismissQuestionFlow: () => {
      const flow = get().activeQuestionFlow;
      set({ activeQuestionFlow: null });
      if (flow?.gateId) {
        get().orchestrator.resolveGate(flow.gateId, flow.answers);
      }
    },
    setDemoSwitcherOpen: (demoSwitcherOpen) => set({ demoSwitcherOpen }),
    setDualMode: (dualMode) =>
      set((state) => ({
        dualMode,
        modelTier: dualMode ? "arena-dual" : state.modelTier === "arena-dual" ? "gyra-max" : state.modelTier,
      })),
    setEnginesModalOpen: (enginesModalOpen) => set({ enginesModalOpen }),
    setDevPackOpen: (devPackOpen) => set({ devPackOpen }),
    openDevPack: (tab) =>
      set((s) => ({ devPackOpen: true, devPackTab: tab ?? s.devPackTab })),

    openFileInEditor: (filePath) =>
      set((state) => ({
        live: {
          ...state.live,
          activeFilePath: filePath,
          activeArtifactId: null,
          activeTab: "code",
        },
        workspaceOpen: true,
        mobileDrawerOpen: true,
      })),

    openDiffReview: () =>
      set((state) => ({
        live: {
          ...state.live,
          activeTab: state.live.availableTabs.includes("diff") ? "diff" : "code",
        },
        workspaceOpen: true,
        mobileDrawerOpen: true,
      })),

    upsertArtifact: (artifact) =>
      set((state) => {
        const existing = state.live.artifacts ?? [];
        const idx = existing.findIndex((a) => a.id === artifact.id);
        const next =
          idx >= 0
            ? existing.map((a, i) => (i === idx ? artifact : a))
            : [...existing, artifact];
        return {
          live: { ...state.live, artifacts: next },
        };
      }),

    setActiveArtifactId: (activeArtifactId) =>
      set((state) => ({
        live: { ...state.live, activeArtifactId },
      })),

    openPreviewPanel: () =>
      set((state) => {
        const tabs = state.live.availableTabs;
        const preferred: WorkspaceTab = tabs.includes("arena")
          ? "arena"
          : tabs.includes("browser")
            ? "browser"
            : tabs.includes("board")
              ? "board"
              : tabs.includes("schema")
                ? "schema"
                : "preview";
        return {
          live: { ...state.live, activeTab: preferred },
          workspaceOpen: true,
          mobileDrawerOpen: true,
        };
      }),

    checkSandboxBackend: async () => {
      try {
        const res = await fetch("/api/coding/session", { method: "GET" });
        const data = (await res.json().catch(() => ({}))) as {
          configured?: boolean;
          ok?: boolean;
        };
        if (data.configured) {
          const boot = await fetch("/api/coding/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          const booted = (await boot.json().catch(() => ({}))) as {
            sandboxId?: string;
            previewUrl?: string;
          };
          set({
            sandbox: {
              checked: true,
              configured: true,
              sandboxId: booted.sandboxId ?? null,
              previewUrl: booted.previewUrl ?? null,
            },
          });
          return;
        }
        set({
          sandbox: {
            checked: true,
            configured: false,
            sandboxId: null,
            previewUrl: null,
          },
        });
      } catch {
        set({
          sandbox: {
            checked: true,
            configured: false,
            sandboxId: null,
            previewUrl: null,
          },
        });
      }
    },

    persistSession: () => {
      try {
        const { activeDemoId, modelTier, live } = get();
        if (live.messages.length === 0) return;
        const payload = {
          activeDemoId,
          modelTier,
          live,
          savedAt: Date.now(),
        };
        window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota or SSR errors cleanly
      }
    },

    hydrateSession: () => {
      try {
        const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw) as {
          activeDemoId?: string;
          modelTier?: ModelTier;
          live?: WorkspaceSnapshot;
        };
        if (!parsed?.live || !Array.isArray(parsed.live.messages) || parsed.live.messages.length === 0) {
          return false;
        }
        // Normalize any interrupted streaming flags after reload
        const cleanedMessages = parsed.live.messages.map((m) => ({
          ...m,
          isStreaming: false,
          thought: m.thought ? { ...m.thought, isStreaming: false } : undefined,
          worked: m.worked ? { ...m.worked, isRunning: false } : undefined,
        }));
        const cleanedLive: WorkspaceSnapshot = {
          ...parsed.live,
          messages: cleanedMessages,
        };
        set({
          activeDemoId: parsed.activeDemoId ?? "demo1",
          modelTier: parsed.modelTier ?? "gyra-max",
          live: cleanedLive,
          frames: [
            {
              id: "frame-restored-0",
              index: 0,
              label: "Restored session",
              timestampMs: Date.now(),
              snapshot: cloneSnapshot(cleanedLive),
            },
          ],
          scrubIndex: null,
        });
        return true;
      } catch {
        return false;
      }
    },

    setHumanTakeover: (enabled) => {
      const orch = get().orchestrator;
      if (enabled) {
        orch.pause();
      } else {
        orch.resume();
      }
      set({ humanTakeover: enabled });
    },

    togglePause: () => {
      const { telemetry, orchestrator: orch } = get();
      if (telemetry.state === "paused") {
        orch.resume();
      } else if (telemetry.state === "streaming") {
        orch.pause();
      }
    },

    abortRun: () => {
      const state = get();
      state.orchestrator.abort();
      set({
        live: {
          ...state.live,
          messages: state.live.messages.map((m) => ({
            ...m,
            isStreaming: false,
            worked: m.worked
              ? {
                  ...m.worked,
                  isRunning: false,
                  subGroups: m.worked.subGroups.map((sg) => ({
                    ...sg,
                    items: sg.items.map((it) =>
                      it.status === "running" ? { ...it, status: "done" as const } : it,
                    ),
                  })),
                }
              : undefined,
          })),
        },
      });
    },

    resetWorkspace: (defaultTab, availableTabs, clearHistory = false) =>
      set((state) => {
        if (clearHistory || state.live.messages.length === 0) {
          return {
            live: {
              ...createEmptySnapshot(defaultTab),
              availableTabs: availableTabs ?? ["preview", "code", "diff", "terminal", "browser"],
            },
            frames: [],
            scrubIndex: null,
            humanTakeover: false,
          };
        }
        // Single-page, single-chat continuity: preserve existing messages, files & diffs while merging needed tabs
        const mergedTabs = Array.from(
          new Set<WorkspaceTab>([
            ...state.live.availableTabs,
            ...(availableTabs ?? ["preview", "code", "diff", "terminal", "browser"]),
            defaultTab,
          ]),
        );
        return {
          live: {
            ...state.live,
            activeTab: defaultTab,
            availableTabs: mergedTabs,
          },
          scrubIndex: null,
          humanTakeover: false,
        };
      }),

    clearConversation: () =>
      set({
        live: createEmptySnapshot("preview"),
        frames: [],
        scrubIndex: null,
        activeQuestionFlow: null,
        humanTakeover: false,
      }),

    setActiveTab: (tab) =>
      set((state) => ({
        live: { ...state.live, activeTab: tab },
        scrubIndex: state.scrubIndex,
      })),

    setAvailableTabs: (availableTabs) =>
      set((state) => ({
        live: { ...state.live, availableTabs },
      })),

    setActiveFilePath: (activeFilePath) =>
      set((state) => ({
        live: { ...state.live, activeFilePath },
      })),

    pushMessage: (msg) =>
      set((state) => {
        const exists = state.live.messages.some((m) => m.id === msg.id);
        return {
          live: {
            ...state.live,
            messages: exists
              ? state.live.messages.map((m) => (m.id === msg.id ? msg : m))
              : [...state.live.messages, msg],
          },
        };
      }),

    updateMessage: (msgId, updater) =>
      set((state) => ({
        live: {
          ...state.live,
          messages: state.live.messages.map((m) => (m.id === msgId ? updater(m) : m)),
        },
      })),

    upsertBlock: (msgId, block) =>
      set((state) => ({
        live: {
          ...state.live,
          messages: state.live.messages.map((m) => {
            if (m.id !== msgId) return m;
            const existing = m.blocks ?? [];
            const idx = existing.findIndex((b) => b.id === block.id);
            const nextBlocks =
              idx >= 0
                ? existing.map((b, i) => (i === idx ? block : b))
                : [...existing, block];
            return { ...m, blocks: nextBlocks };
          }),
        },
      })),

    updateBlock: (msgId, blockId, updater) =>
      set((state) => ({
        live: {
          ...state.live,
          messages: state.live.messages.map((m) => {
            if (m.id !== msgId || !m.blocks) return m;
            return {
              ...m,
              blocks: m.blocks.map((b) =>
                b.id === blockId ? updater(b as never) : b,
              ),
            };
          }),
        },
      })),

    upsertFile: (file) =>
      set((state) => ({
        live: {
          ...state.live,
          files: { ...state.live.files, [file.path]: file },
          activeFilePath: state.live.activeFilePath ?? file.path,
        },
      })),

    deleteFile: (path) =>
      set((state) => {
        const nextFiles = { ...state.live.files };
        delete nextFiles[path];
        const remaining = Object.keys(nextFiles).sort();
        return {
          live: {
            ...state.live,
            files: nextFiles,
            activeFilePath:
              state.live.activeFilePath === path
                ? remaining[0] ?? null
                : state.live.activeFilePath,
          },
        };
      }),

    renameFile: (oldPath, newPath) =>
      set((state) => {
        const target = state.live.files[oldPath];
        const cleanNew = newPath.trim().replace(/^\/+/, "");
        if (!target || !cleanNew || oldPath === cleanNew) return state;
        const nextFiles = { ...state.live.files };
        delete nextFiles[oldPath];
        nextFiles[cleanNew] = { ...target, path: cleanNew, modified: true };
        return {
          live: {
            ...state.live,
            files: nextFiles,
            activeFilePath:
              state.live.activeFilePath === oldPath ? cleanNew : state.live.activeFilePath,
          },
        };
      }),

    duplicateFile: (path) => {
      const state = get();
      const target = state.live.files[path];
      if (!target) return null;
      const dotIdx = path.lastIndexOf(".");
      const copyPath =
        dotIdx > path.lastIndexOf("/")
          ? `${path.slice(0, dotIdx)}.copy${path.slice(dotIdx)}`
          : `${path}.copy`;
      set((s) => ({
        live: {
          ...s.live,
          files: {
            ...s.live.files,
            [copyPath]: { ...target, path: copyPath, modified: true },
          },
          activeFilePath: copyPath,
        },
      }));
      return copyPath;
    },

    updateFileContent: (path, content, opts) =>
      set((state) => {
        const existing = state.live.files[path];
        if (!existing) return state;
        return {
          live: {
            ...state.live,
            files: {
              ...state.live.files,
              [path]: {
                ...existing,
                content,
                activeLine: opts?.activeLine ?? existing.activeLine,
                isStreaming: opts?.isStreaming ?? existing.isStreaming,
                modified: opts?.modified ?? existing.modified,
              },
            },
          },
        };
      }),

    setDiffs: (diffs) =>
      set((state) => ({
        live: { ...state.live, diffs },
      })),

    appendTerminalLine: (line) =>
      set((state) => ({
        live: {
          ...state.live,
          terminalLines: [...state.live.terminalLines, line],
        },
      })),

    clearTerminal: () =>
      set((state) => ({
        live: { ...state.live, terminalLines: [] },
      })),

    setPreview: (previewKind, previewStage, previewMeta) =>
      set((state) => ({
        live: {
          ...state.live,
          previewKind,
          previewStage,
          previewMeta: previewMeta ?? state.live.previewMeta,
        },
      })),

    patchPreviewMeta: (patch) =>
      set((state) => ({
        live: {
          ...state.live,
          previewMeta: { ...state.live.previewMeta, ...patch },
        },
      })),

    setArenaState: (updater) =>
      set((state) => ({
        live: { ...state.live, arenaState: updater(state.live.arenaState) },
      })),

    setBrowserState: (updater) =>
      set((state) => ({
        live: { ...state.live, browserState: updater(state.live.browserState) },
      })),

    setKanbanState: (updater) =>
      set((state) => ({
        live: { ...state.live, kanbanState: updater(state.live.kanbanState) },
      })),

    setSchemaState: (updater) =>
      set((state) => ({
        live: { ...state.live, schemaState: updater(state.live.schemaState) },
      })),

    setCanvasState: (updater) =>
      set((state) => ({
        live: { ...state.live, canvasState: updater(state.live.canvasState) },
      })),

    setCheckpoints: (checkpoints, activeId) =>
      set((state) => ({
        live: {
          ...state.live,
          checkpoints,
          activeCheckpointId: activeId ?? state.live.activeCheckpointId,
        },
      })),

    setLiveSteps: (liveSteps) =>
      set((state) => ({
        live: {
          ...state.live,
          liveSteps,
        },
      })),

    captureFrame: (label, checkpointId) =>
      set((state) => {
        const index = state.frames.length;
        const frame: ReplayFrame = {
          id: `frame-${index}-${Date.now()}`,
          index,
          label,
          timestampMs: Date.now(),
          checkpointId,
          snapshot: cloneSnapshot(state.live),
        };
        return { frames: [...state.frames, frame] };
      }),

    setScrubIndex: (scrubIndex) => set({ scrubIndex }),

    restoreFrame: (index, note) =>
      set((state) => {
        const target = state.frames[index];
        if (!target) return state;
        const restored = cloneSnapshot(target.snapshot);
        if (note) {
          restored.terminalLines = [
            ...restored.terminalLines,
            {
              id: `restore-${Date.now()}`,
              text: note,
              kind: "success",
              timestamp: new Date().toTimeString().slice(0, 8),
            },
          ];
        }
        return {
          live: restored,
          scrubIndex: null,
        };
      }),

    getEffectiveSnapshot: () => {
      const state = get();
      if (state.scrubIndex !== null && state.frames[state.scrubIndex]) {
        const historical = state.frames[state.scrubIndex].snapshot;
        return {
          ...historical,
          activeTab: state.live.activeTab,
        };
      }
      return state.live;
    },
  };
});
