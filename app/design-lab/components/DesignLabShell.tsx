"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, GitFork, Loader2, Mail, X } from "lucide-react";
import { GyraPreBootScreen } from "@/app/components/GyraOrbitalLoader";
import { isSupabaseConfigured, supabase } from "@/app/supabase";
import { ConnectorsModal } from "./ConnectorsModal";
import { ModelEndpointModal } from "./ModelEndpointModal";
import {
  ShareWorkspaceModal,
  type LiveWorkspaceShareItem,
} from "./ShareWorkspaceModal";
import { ShipProjectModal } from "./ShipProjectModal";
import { UnifiedSettingsModal } from "./UnifiedSettingsModal";
import {
  applyAgUiEventToRun,
  buildLiveProjectBucket,
  createInitialLiveState,
  createPendingLiveAgentRun,
  mapVpsFilesToWorkspaceFiles,
  mapVpsProjectsToPrototypeProjects,
  mergePreservedRunSnapshot,
  parseAgUiSseEvents,
  resolveLiveProviderHeaders,
  setWorkspaceUserAuthToken,
  workspaceClientHeaders,
  type VpsFileRecord,
  type VpsWorkspaceBootstrap,
} from "../data/liveWorkspaceAdapter";
import {
  INITIAL_CONNECTORS,
  INITIAL_MODEL_ENDPOINTS,
  INITIAL_QUESTION_FLOW,
  advanceQuestionFlow,
  formatQuestionFlowSummary,
  applyAllDiffSuggestions,
  applyDiffSuggestion,
  createIsolatedProjectInChat,
  createNewConversation,
  deriveConversationTitle,
  detectFileLanguage,
  importUploadedFiles,
  isTerminalMcpConnected,
  updateIsolatedProjectFile,
  type ActiveQuestionFlow,
  type AgentRun,
  type AgentSmartSuggestion,
  type ConnectorItem,
  type ConversationThread,
  type DiffSuggestion,
  type ExecutionMode,
  type IsolatedProjectTemplate,
  type ModelEndpoint,
  type ProjectWorkspaceBucket,
  type PrototypeProject,
  type PrototypeSettingsState,
  type QueuedPromptItem,
  type ShipModalTab,
  type StageTab,
  type TerminalEntry,
  type ViewSurface,
  type WorkspaceFile,
} from "../data/prototypeEngine";
import { ForgeDirection } from "../directions/ForgeDirection";
import type { SyncedGyraAccount } from "../directions/directionTypes";
import {
  loadQuestionFlowSync,
  saveQuestionFlowSync,
} from "../data/composerDraftStore";

function slugifyMainProject(name: string, id: string): string {
  const cleanName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  const shortId = id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toLowerCase();
  return `${cleanName || "project"}-${shortId || "gyra"}`;
}

export function DesignLabShell({ onViewCurrentSite: _onViewCurrentSite }: { onViewCurrentSite?: () => void }) {
  void _onViewCurrentSite;
  const router = useRouter();

  const [authPhase, setAuthPhase] = useState<"checking" | "authenticated" | "unauthenticated">(
    () => (isSupabaseConfigured ? "checking" : "authenticated"),
  );
  const [gyraAccount, setGyraAccount] = useState<SyncedGyraAccount | null>(null);
  const [syncedMainProjectSlug, setSyncedMainProjectSlug] = useState<string | undefined>(undefined);
  const [workspaceBooting, setWorkspaceBooting] = useState(true);
  const bootStartedAtRef = useRef<number>(Date.now());

  const redirectToMainLogin = useCallback(() => {
    setWorkspaceUserAuthToken(null);
    setAuthPhase("unauthenticated");
    if (typeof window !== "undefined") {
      const currentPath = `${window.location.pathname}${window.location.search}`;
      router.replace(`/login?redirect=${encodeURIComponent(currentPath || "/coding")}`);
    } else {
      router.replace("/login?redirect=%2Fcoding");
    }
  }, [router]);

  // Strict Main-Project Login Sync: require Vinsin authentication whenever Supabase is configured (gyra.ng)
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthPhase("authenticated");
      return;
    }

    let active = true;

    const syncAuthenticatedSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!active) return;

        if (!session?.access_token || !user) {
          redirectToMainLogin();
          return;
        }

        setWorkspaceUserAuthToken(session.access_token);

        const displayName =
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined) ||
          (user.email ? user.email.split("@")[0] : "Vinsin Developer");

        let isSuper = false;
        let planLabel = "Free";
        try {
          const subRes = await fetch("/api/v1/subscription/status", {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          if (subRes.ok) {
            const sub = (await subRes.json()) as { isSuperVinsin?: boolean; plan?: string };
            isSuper = Boolean(sub?.isSuperVinsin);
            planLabel = isSuper ? "SuperVinsin" : "Free";
          }
        } catch {
          // keep default Free label
        }

        if (!active) return;
        setGyraAccount({
          id: user.id,
          email: user.email,
          displayName,
          isSuper,
          planLabel,
        });

        // Sync main Vinsin Project (/projects/[id] -> /coding?projectId=<uuid>) + user's main Vinsin projects
        const params =
          typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const mainProjectId = params?.get("projectId")?.trim();
        if (mainProjectId) {
          try {
            const { data: mainProj } = await supabase
              .from("projects")
              .select("id, name, instructions")
              .eq("id", mainProjectId)
              .maybeSingle();
            if (mainProj && active) {
              const targetSlug = slugifyMainProject(
                String(mainProj.name || "gyra-project"),
                String(mainProj.id),
              );
              await fetch("/api/coding/live/workspace", {
                method: "POST",
                headers: workspaceClientHeaders(),
                body: JSON.stringify({
                  action: "create_project",
                  name: targetSlug,
                  template: "web_app",
                }),
              }).catch(() => null);

              if (typeof mainProj.instructions === "string" && mainProj.instructions.trim()) {
                await fetch("/api/coding/live/workspace", {
                  method: "POST",
                  headers: workspaceClientHeaders(),
                  body: JSON.stringify({
                    action: "write_file",
                    project: targetSlug,
                    path: "GYRA.md",
                    content: `# ${String(mainProj.name)}\n\n## Project Instructions\n${mainProj.instructions.trim()}\n`,
                  }),
                }).catch(() => null);
              }

              const { data: projFiles } = await supabase
                .from("project_files")
                .select("name, content")
                .eq("project_id", mainProjectId);
              if (Array.isArray(projFiles)) {
                for (const pf of projFiles) {
                  if (pf && typeof pf.name === "string" && typeof pf.content === "string") {
                    const safeName = pf.name.replace(/^\/+/, "");
                    if (safeName) {
                      await fetch("/api/coding/live/workspace", {
                        method: "POST",
                        headers: workspaceClientHeaders(),
                        body: JSON.stringify({
                          action: "write_file",
                          project: targetSlug,
                          path: safeName,
                          content: pf.content,
                        }),
                      }).catch(() => null);
                    }
                  }
                }
              }

              if (active) {
                setSyncedMainProjectSlug(targetSlug);
              }
            }
          } catch {
            // ignore optional main-project file sync error
          }
        }

        if (active) {
          setAuthPhase("authenticated");
        }
      } catch {
        if (active) redirectToMainLogin();
      }
    };

    void syncAuthenticatedSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || !nextSession?.access_token) {
        redirectToMainLogin();
        return;
      }
      setWorkspaceUserAuthToken(nextSession.access_token);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [redirectToMainLogin]);

  const initialLive = useMemo(() => createInitialLiveState(), []);

  const [surface, setSurface] = useState<ViewSurface>("workspace");
  const [projects, setProjects] = useState<PrototypeProject[]>(initialLive.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(initialLive.activeProjectId);
  const [projectBuckets, setProjectBuckets] = useState<Record<string, ProjectWorkspaceBucket>>(
    initialLive.buckets,
  );
  const [activeTab, setActiveTab] = useState<StageTab>("code");
  const [conversations, setConversations] = useState<ConversationThread[]>(initialLive.conversations);
  const [activeConversationId, setActiveConversationId] = useState<string>(
    initialLive.activeConversationId,
  );
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [activeRunId, setActiveRunId] = useState<string>("");
  const [browserUrl, setBrowserUrl] = useState<string>("https://example.com");
  const [terminalEntriesByConv, setTerminalEntriesByConv] = useState<
    Record<string, TerminalEntry[]>
  >(() => ({
    [initialLive.activeConversationId || "default"]: initialLive.terminalEntries,
  }));
  const activeTerminalKey = activeConversationId || activeProjectId || "default";
  const terminalEntries = terminalEntriesByConv[activeTerminalKey] ?? [];
  const updateConvTerminal = useCallback(
    (convKey: string, updater: (prev: TerminalEntry[]) => TerminalEntry[]) => {
      const k = convKey || "default";
      setTerminalEntriesByConv((prev) => ({
        ...prev,
        [k]: updater(prev[k] ?? []),
      }));
    },
    [],
  );
  const submitLockRef = useRef<number>(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connectors, setConnectors] = useState<ConnectorItem[]>(INITIAL_CONNECTORS);
  const [connectorsModal, setConnectorsModal] = useState<{
    open: boolean;
    view: "overview" | "browse";
  }>({ open: false, view: "overview" });
  const [shipModal, setShipModal] = useState<{
    open: boolean;
    tab: ShipModalTab;
  }>({ open: false, tab: "git" });
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [incomingShare, setIncomingShare] = useState<LiveWorkspaceShareItem | null>(null);
  const [incomingShareError, setIncomingShareError] = useState<string | null>(null);
  const [cloningShare, setCloningShare] = useState(false);
  const [models, setModels] = useState<ModelEndpoint[]>(() => {
    if (typeof window === "undefined") return INITIAL_MODEL_ENDPOINTS;
    try {
      const raw = window.localStorage.getItem("gyra_custom_models_v1");
      if (!raw) return INITIAL_MODEL_ENDPOINTS;
      const saved = JSON.parse(raw) as ModelEndpoint[];
      if (!Array.isArray(saved)) return INITIAL_MODEL_ENDPOINTS;
      const validCustom = saved.filter(
        (m) => m && typeof m.id === "string" && m.isCustom && typeof m.modelId === "string",
      );
      return [...INITIAL_MODEL_ENDPOINTS, ...validCustom];
    } catch {
      return INITIAL_MODEL_ENDPOINTS;
    }
  });
  const [activeModelId, setActiveModelId] = useState<string>(() => {
    if (typeof window === "undefined") return INITIAL_MODEL_ENDPOINTS[0].id;
    try {
      return window.localStorage.getItem("gyra_active_model_v1") || INITIAL_MODEL_ENDPOINTS[0].id;
    } catch {
      return INITIAL_MODEL_ENDPOINTS[0].id;
    }
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const customOnly = models.filter((m) => m.isCustom);
      window.localStorage.setItem("gyra_custom_models_v1", JSON.stringify(customOnly));
    } catch {
      // ignore storage quota
    }
  }, [models]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("gyra_active_model_v1", activeModelId);
    } catch {
      // ignore storage quota
    }
  }, [activeModelId]);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [questionFlow, setQuestionFlow] = useState<ActiveQuestionFlow | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<AgentSmartSuggestion[]>([]);
  const [aiSuggestionsLoading, setAiSuggestionsLoading] = useState(false);
  const [aiSuggestionsSource, setAiSuggestionsSource] = useState<"ai" | "workspace_analysis">("ai");
  const [aiSuggestionsDismissed, setAiSuggestionsDismissed] = useState(false);
  const lastSuggestedKeyRef = useRef<string>("");
  const suggestionsAbortRef = useRef<AbortController | null>(null);
  const [composerExternalInsert, setComposerExternalInsert] = useState<{
    text: string;
    nonce: number;
    replace?: boolean;
  } | null>(null);
  const [queuedPromptsByConv, setQueuedPromptsByConv] = useState<
    Record<string, QueuedPromptItem[]>
  >(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem("gyra_queued_prompts_v1");
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, QueuedPromptItem[]>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });
  const queuedPromptsByConvRef = useRef<Record<string, QueuedPromptItem[]>>(queuedPromptsByConv);
  useEffect(() => {
    queuedPromptsByConvRef.current = queuedPromptsByConv;
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("gyra_queued_prompts_v1", JSON.stringify(queuedPromptsByConv));
    } catch {
      // ignore storage quota
    }
  }, [queuedPromptsByConv]);
  const handleSubmitPromptRef = useRef<
    ((prompt: string, mode: ExecutionMode, resumeRunId?: string, opts?: { bypassQueue?: boolean }) => void) | null
  >(null);
  const lastAutoDrainedRunIdRef = useRef<string | null>(null);
  const queueDrainInFlightRef = useRef<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const [settings, setSettings] = useState<PrototypeSettingsState>(() => {
    const defaults: PrototypeSettingsState = {
      theme: "dark",
      fontScale: "default",
      autonomy: "ask_destructive",
      autoSaveEditor: true,
      liveFollowAgent: true,
      defaultModelProfile: "balanced",
      webSearchEnabled: true,
      memoryEnabled: true,
      connectorDiscovery: true,
      responseClarity: "plain",
      autoScrollChat: true,
      streamPreviewCards: true,
    };
    if (typeof window === "undefined") return defaults;
    try {
      const saved = window.localStorage.getItem("gyra_workspace_settings_v1");
      if (saved) return { ...defaults, ...(JSON.parse(saved) as Partial<PrototypeSettingsState>) };
    } catch {
      // ignore storage errors
    }
    return defaults;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("gyra_workspace_settings_v1", JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }, [settings]);

  const [appliedDiffIds, setAppliedDiffIds] = useState<Record<string, boolean>>({});
  const diffPreviousContentRef = useRef<Record<string, string>>({});
  const abortControllerRef = useRef<AbortController | null>(null);
  const saveDebounceRef = useRef<Record<string, number>>({});
  const durableTaskMetaRef = useRef<
    Record<
      string,
      {
        taskId?: string;
        clientRequestId: string;
        lastAckSeq: number;
        convId: string;
        projectSlug: string;
        stopped?: boolean;
      }
    >
  >({});
  const attachedTaskIdsRef = useRef<Set<string>>(new Set());
  const syncDebounceTimerRef = useRef<number | null>(null);
  const runDurableStreamLoopRef = useRef<
    ((opts: {
      runId: string;
      convId: string;
      projectSlug: string;
      clientRequestId: string;
      initialTaskId?: string;
      initialAfterSeq?: number;
      includeSnapshotFirst?: boolean;
      detachSignal: AbortSignal;
      initialPostPayload?: Record<string, unknown>;
      initialHeaders?: Record<string, string>;
    }) => Promise<void>) | null
  >(null);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activeBucket =
    projectBuckets[activeProject.id] ?? Object.values(projectBuckets)[0];
  const files = useMemo(() => activeBucket?.files ?? {}, [activeBucket]);
  const directories = useMemo(() => activeBucket?.directories ?? [], [activeBucket]);
  const gitStatus = useMemo(() => activeBucket?.gitStatus ?? {}, [activeBucket]);
  const openTabs = useMemo(() => activeBucket?.openTabs ?? [], [activeBucket]);
  const activeFilePath = activeBucket?.activeFilePath ?? "";
  const projectRootFolder = activeBucket?.rootFolder ?? `/workspace/${activeProject.slug}`;
  const checkpoints = useMemo(() => activeBucket?.checkpoints ?? [], [activeBucket]);
  const activeCheckpointId = activeBucket?.activeCheckpointId ?? "";

  const activeConversationObj = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? conversations[0],
    [activeConversationId, conversations],
  );
  const conversationProjects = useMemo(() => {
    const ownedIds = activeConversationObj?.projectIds?.length
      ? activeConversationObj.projectIds
      : activeConversationObj
        ? [activeConversationObj.projectId]
        : [activeProject.id];
    const list = projects.filter((p) => ownedIds.includes(p.id));
    return list.length > 0 ? list : [activeProject];
  }, [activeConversationObj, activeProject, projects]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const syncConversationRuns = useCallback(
    (convId: string, nextRuns: AgentRun[], maybeTitlePrompt?: string) => {
      setConversations((prevConvs) =>
        prevConvs.map((conv) => {
          if (conv.id !== convId) return conv;
          const nextTitle =
            maybeTitlePrompt && conv.title === "New Conversation"
              ? deriveConversationTitle(maybeTitlePrompt)
              : conv.title;
          return {
            ...conv,
            title: nextTitle,
            updatedLabel: "now",
            unread: false,
            runs: nextRuns,
          };
        }),
      );
    },
    [],
  );

  // Hydrate real workspaces, session cookie & persisted threads from /api/coding/live/*
  const threadsHydratedRef = useRef(false);
  const hydrationSeqRef = useRef(0);
  const bootUnlockTimerRef = useRef<number | null>(null);
  const localCreatedConvIdsRef = useRef<Set<string>>(new Set());
  const provisioningConvIdsRef = useRef<Set<string>>(new Set());
  const threadsSaveAbortRef = useRef<AbortController | null>(null);
  const lastSavedThreadsSigRef = useRef<string>("");

  const hydrateVpsWorkspace = useCallback(
    async (requestedSlug?: string, retryAttempt = 0): Promise<VpsWorkspaceBootstrap | null> => {
      const seq = ++hydrationSeqRef.current;
      let redirecting = false;
      let shouldUnlockBoot = false;

      try {
        const sessRes = await fetch("/api/coding/live/session", {
          method: "POST",
          headers: workspaceClientHeaders(),
        }).catch(() => null);
        if (seq !== hydrationSeqRef.current) return null;
        if (sessRes && sessRes.status === 401 && isSupabaseConfigured) {
          redirecting = true;
          redirectToMainLogin();
          return null;
        }

        const qs = new URLSearchParams();
        qs.set("includeThreads", "1");
        if (requestedSlug) qs.set("project", requestedSlug);
        const res = await fetch(`/api/coding/live/workspace?${qs.toString()}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        });
        if (seq !== hydrationSeqRef.current) return null;
        if (res.status === 401 && isSupabaseConfigured) {
          redirecting = true;
          redirectToMainLogin();
          return null;
        }
        // If a stale requestedSlug (e.g. from localStorage) belongs to another account, fall back cleanly
        if (res.status === 403 && requestedSlug) {
          if (seq === hydrationSeqRef.current) {
            return hydrateVpsWorkspace(undefined, retryAttempt);
          }
          return null;
        }
        if (!res.ok) {
          if (retryAttempt < 1) {
            await new Promise((r) => window.setTimeout(r, 900));
            if (seq === hydrationSeqRef.current) {
              return hydrateVpsWorkspace(requestedSlug, retryAttempt + 1);
            }
            return null;
          }
          shouldUnlockBoot = true;
          return null;
        }
        const data = (await res.json()) as VpsWorkspaceBootstrap;
        if (seq !== hydrationSeqRef.current) return null;
        if (!data.ok || !Array.isArray(data.projects) || data.projects.length === 0) {
          shouldUnlockBoot = true;
          return null;
        }

        // Prefer atomic bundled threads from /api/coding/live/workspace?includeThreads=1;
        // fall back to /api/coding/live/threads only if omitted.
        let td: {
          conversations?: ConversationThread[] | null;
          settings?: Partial<PrototypeSettingsState> | null;
        } | null = data.threads ?? null;

        if (!td) {
          const threadsRes = await fetch(
            `/api/coding/live/threads?project=${encodeURIComponent(data.activeProjectSlug)}`,
            { headers: workspaceClientHeaders(), cache: "no-store" },
          ).catch(() => null);
          if (seq !== hydrationSeqRef.current) return null;
          if (threadsRes && threadsRes.ok) {
            td = (await threadsRes.json()) as {
              conversations?: ConversationThread[] | null;
              settings?: Partial<PrototypeSettingsState> | null;
            };
          }
        }

        const mappedFiles = mapVpsFilesToWorkspaceFiles(data.files);
        const fileCount = Object.keys(mappedFiles).length;

        // Commit workspace projects/files + saved conversations + runs in ONE atomic React batch
        // so the UI NEVER renders an intermediate frame with empty chat before threads commit.
        setProjectBuckets((prevBuckets) => {
          const mappedProjects = mapVpsProjectsToPrototypeProjects(
            data.projects,
            data.activeProjectSlug,
            fileCount,
            prevBuckets,
          );
          const activeProj =
            mappedProjects.find((p) => p.slug === data.activeProjectSlug) ?? mappedProjects[0];
          const rawActiveProj =
            data.projects.find((p) => p.slug === activeProj.slug) ?? data.projects[0];

          setProjects(mappedProjects);
          setActiveProjectId(activeProj.id);

          const nextBuckets: Record<string, ProjectWorkspaceBucket> = { ...prevBuckets };
          for (const proj of mappedProjects) {
            if (proj.id === activeProj.id) {
              nextBuckets[proj.id] = buildLiveProjectBucket(
                proj,
                mappedFiles,
                rawActiveProj?.rootPath,
                prevBuckets[proj.id]?.activeFilePath,
                {
                  directories: data.directories,
                  gitStatus: data.gitStatus,
                  prevOpenTabs: prevBuckets[proj.id]?.openTabs,
                },
              );
            } else if (!nextBuckets[proj.id]) {
              const rawP = data.projects.find((r) => r.slug === proj.slug);
              nextBuckets[proj.id] = buildLiveProjectBucket(proj, {}, rawP?.rootPath);
            }
          }
          return nextBuckets;
        });

        if (td) {
          if (Array.isArray(td.conversations) && td.conversations.length > 0) {
            const ownerWs = data.ownerConversationWorkspace;
            const enrichedConvs = ownerWs
              ? td.conversations.map((c) =>
                  c.id === ownerWs.conversationId
                    ? {
                        ...c,
                        projectIds: Array.from(
                          new Set([
                            ...(c.projectIds ?? []),
                            ...ownerWs.projectSlugs.map((s) => `vps-${s}`),
                          ]),
                        ),
                      }
                    : c,
                )
              : td.conversations;
            // Preserve any locally created conversations so an in-flight hydration NEVER deletes them
            setConversations((prev) => {
              const serverIds = new Set(enrichedConvs.map((c) => c.id));
              const localKept = prev.filter(
                (c) =>
                  c.id !== "conv-live-initial" &&
                  !serverIds.has(c.id) &&
                  (localCreatedConvIdsRef.current.has(c.id) || (c.runs && c.runs.length > 0)),
              );
              return [...localKept, ...enrichedConvs];
            });
            const hasLocalNewConv = localCreatedConvIdsRef.current.size > 0;
            if (!hasLocalNewConv) {
              const targetPid = `vps-${data.activeProjectSlug}`;
              const projConvs = enrichedConvs.filter(
                (c) => c.projectId === targetPid || c.projectIds?.includes(targetPid),
              );
              const firstConv = projConvs[0] ?? enrichedConvs[0];
              if (firstConv) {
                setActiveConversationId(firstConv.id);
                const nextRuns = firstConv.runs ?? [];
                setRuns(nextRuns);
                setActiveRunId(nextRuns[nextRuns.length - 1]?.id ?? "");
              }
            }
          } else if (localCreatedConvIdsRef.current.size === 0) {
            const ownerWs = data.ownerConversationWorkspace;
            const targetConvId = ownerWs?.conversationId || "conv-live-initial";
            const targetProjectIds = ownerWs
              ? ownerWs.projectSlugs.map((s) => `vps-${s}`)
              : [`vps-${data.activeProjectSlug}`];
            setConversations((prev) =>
              prev.map((c, idx) =>
                c.id === "conv-live-initial" || (idx === 0 && prev.length === 1)
                  ? {
                      ...c,
                      id: targetConvId,
                      projectId: `vps-${data.activeProjectSlug}`,
                      projectIds: targetProjectIds,
                    }
                  : c,
              ),
            );
            setActiveConversationId(targetConvId);
            setRuns([]);
            setActiveRunId("");
          }
          if (td.settings && !threadsHydratedRef.current) {
            setSettings((prev) => ({ ...prev, ...td.settings }));
          }
          threadsHydratedRef.current = true;
        }

        shouldUnlockBoot = true;
        return data;
      } catch {
        if (seq === hydrationSeqRef.current && retryAttempt < 1) {
          await new Promise((r) => window.setTimeout(r, 900));
          if (seq === hydrationSeqRef.current) {
            return hydrateVpsWorkspace(requestedSlug, retryAttempt + 1);
          }
          return null;
        }
        if (seq === hydrationSeqRef.current) {
          shouldUnlockBoot = true;
        }
        return null;
      } finally {
        if (shouldUnlockBoot && !redirecting && seq === hydrationSeqRef.current) {
          if (bootUnlockTimerRef.current !== null) {
            window.clearTimeout(bootUnlockTimerRef.current);
            bootUnlockTimerRef.current = null;
          }
          setWorkspaceBooting(false);
        }
      }
    },
    [redirectToMainLogin],
  );

  // Clean up any pending pre-boot unlock timer on unmount
  useEffect(() => {
    return () => {
      if (bootUnlockTimerRef.current !== null) {
        window.clearTimeout(bootUnlockTimerRef.current);
        bootUnlockTimerRef.current = null;
      }
    };
  }, []);

  // Generous dead-hang fallback ONLY after authentication completes (30s) so slow mobile networks
  // stay cleanly on the pre-boot screen until workspace + saved chat history finish loading.
  useEffect(() => {
    if (!workspaceBooting || authPhase !== "authenticated") return;
    const guard = window.setTimeout(() => setWorkspaceBooting(false), 30000);
    return () => window.clearTimeout(guard);
  }, [authPhase, workspaceBooting]);

  // Persist compact conversations & settings automatically once streaming finishes
  // Strips heavy `preTurnSnapshot` blobs client-side so uploads stay tiny (<40 KB) and never 408-timeout on mobile
  useEffect(() => {
    if (!threadsHydratedRef.current) return;
    if (runs.some((r) => r.status === "running")) return;

    const timer = window.setTimeout(() => {
      const compactConversations = conversations.slice(0, 40).map((conv) => ({
        ...conv,
        runs: (conv.runs ?? []).map((r) => {
          const { preTurnSnapshot: _omitSnapshot, ...rest } = r;
          void _omitSnapshot;
          return rest;
        }),
      }));
      const activeConv = conversations.find((c) => c.id === activeConversationId);
      const targetSlugs = new Set<string>([activeProject.slug]);
      if (projects[0]?.slug) targetSlugs.add(projects[0].slug);
      if (activeConv?.projectIds) {
        for (const pid of activeConv.projectIds) {
          const clean = pid.replace(/^vps-/, "");
          if (clean) targetSlugs.add(clean);
        }
      }
      const slugList = Array.from(targetSlugs).sort();
      const serialized = JSON.stringify({
        slugs: slugList,
        conversations: compactConversations,
        settings,
      });
      if (serialized === lastSavedThreadsSigRef.current) return;
      lastSavedThreadsSigRef.current = serialized;

      threadsSaveAbortRef.current?.abort();
      const controller = new AbortController();
      threadsSaveAbortRef.current = controller;

      for (const slug of slugList) {
        void fetch("/api/coding/live/threads", {
          method: "POST",
          headers: workspaceClientHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            project: slug,
            conversations: compactConversations,
            settings,
          }),
        }).catch(() => null);
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [activeConversationId, activeProject.slug, conversations, projects, runs, settings]);

  useEffect(() => {
    if (authPhase !== "authenticated") return;
    let cancelled = false;
    const params =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const qSurface = params?.get("surface");
    if (qSurface === "dashboard" || qSurface === "projects" || qSurface === "workspace") {
      setSurface(qSurface);
    }
    const qProject = syncedMainProjectSlug || params?.get("project") || undefined;
    const qShare = params?.get("share")?.trim() || "";

    if (qShare) {
      void (async () => {
        try {
          const res = await fetch(
            `/api/coding/live/share?id=${encodeURIComponent(qShare)}`,
            { headers: workspaceClientHeaders(), cache: "no-store" },
          );
          if (res.status === 401 && isSupabaseConfigured) {
            redirectToMainLogin();
            return;
          }
          const data = (await res.json()) as {
            ok?: boolean;
            error?: string;
            share?: LiveWorkspaceShareItem;
          };
          if (cancelled) return;
          if (!res.ok || !data.ok || !data.share) {
            setIncomingShareError(data.error || "Shared workspace link is unavailable.");
            void hydrateVpsWorkspace(qProject);
            return;
          }
          setIncomingShare(data.share);
          void hydrateVpsWorkspace(data.share.projectSlug || qProject);
        } catch {
          if (!cancelled) {
            void hydrateVpsWorkspace(qProject);
          }
        }
      })();
    } else {
      void hydrateVpsWorkspace(qProject);
    }

    const debouncers = saveDebounceRef.current;
    return () => {
      cancelled = true;
      abortControllerRef.current?.abort();
      for (const timer of Object.values(debouncers)) {
        window.clearTimeout(timer);
      }
    };
  }, [authPhase, hydrateVpsWorkspace, redirectToMainLogin, syncedMainProjectSlug]);

  const handleCloneIncomingShare = useCallback(async () => {
    if (!incomingShare) return;
    setCloningShare(true);
    try {
      const res = await fetch("/api/coding/live/share", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          action: "clone",
          shareId: incomingShare.id,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        clonedSlug?: string;
        fileCount?: number;
      };
      if (!res.ok || !data.ok || !data.clonedSlug) {
        notify(data.error || "Could not clone shared workspace");
        return;
      }
      await hydrateVpsWorkspace(data.clonedSlug);
      setIncomingShare(null);
      notify(`Cloned ${data.fileCount ?? 0} files into /workspace/${data.clonedSlug}`);
      if (typeof window !== "undefined") {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("project", data.clonedSlug);
        nextUrl.searchParams.delete("share");
        window.history.replaceState({}, "", nextUrl.toString());
      }
    } catch {
      notify("Network error while cloning shared workspace");
    } finally {
      setCloningShare(false);
    }
  }, [hydrateVpsWorkspace, incomingShare, notify]);

  const persistFileToVps = useCallback(
    async (slug: string, path: string, content: string) => {
      try {
        const res = await fetch("/api/coding/live/workspace", {
          method: "POST",
          headers: workspaceClientHeaders(),
          body: JSON.stringify({
            action: "write_file",
            project: slug,
            path,
            content,
          }),
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    [],
  );

  const hydrateProjectFilesOnly = useCallback(
    async (slug: string, convId?: string) => {
      try {
        const q = new URLSearchParams({ project: slug });
        if (convId) q.set("conversationId", convId);
        const res = await fetch(`/api/coding/live/workspace?${q.toString()}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as VpsWorkspaceBootstrap;
        if (!data.ok) return;
        const mappedFiles = mapVpsFilesToWorkspaceFiles(data.files);
        const fileCount = Object.keys(mappedFiles).length;
        setProjectBuckets((prevBuckets) => {
          const mappedProjects = mapVpsProjectsToPrototypeProjects(
            data.projects,
            data.activeProjectSlug,
            fileCount,
            prevBuckets,
          );
          const targetProj =
            mappedProjects.find((p) => p.slug === data.activeProjectSlug) ?? mappedProjects[0];
          const rawTarget = data.projects.find((p) => p.slug === targetProj.slug);
          setProjects(mappedProjects);
          setActiveProjectId(targetProj.id);
          return {
            ...prevBuckets,
            [targetProj.id]: buildLiveProjectBucket(
              targetProj,
              mappedFiles,
              rawTarget?.rootPath,
              prevBuckets[targetProj.id]?.activeFilePath,
              {
                directories: data.directories,
                gitStatus: data.gitStatus,
                prevOpenTabs: prevBuckets[targetProj.id]?.openTabs,
              },
            ),
          };
        });
      } catch {
        // ignore transient refresh failure
      }
    },
    [],
  );

  const handleSelectProject = useCallback(
    (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      setActiveProjectId(projectId);
      const currentConv = conversations.find((c) => c.id === activeConversationId);
      const belongsToCurrentConv =
        currentConv &&
        (currentConv.projectId === projectId || Boolean(currentConv.projectIds?.includes(projectId)));

      if (belongsToCurrentConv) {
        if (target) {
          void hydrateProjectFilesOnly(target.slug, currentConv.id);
          notify(`Switched active project in conversation to ${target.slug}`);
        }
        return;
      }

      const projectConv = conversations.find(
        (c) => c.projectId === projectId || Boolean(c.projectIds?.includes(projectId)),
      );
      if (projectConv) {
        setActiveConversationId(projectConv.id);
        setRuns(projectConv.runs);
        setActiveRunId(projectConv.runs[0]?.id ?? "");
      } else {
        const freshConv = { ...createNewConversation(projectId), projectIds: [projectId] };
        setConversations((prev) => [freshConv, ...prev]);
        setActiveConversationId(freshConv.id);
        setRuns([]);
        setActiveRunId("");
      }
      if (target) {
        void hydrateProjectFilesOnly(target.slug);
        notify(`Switched workspace to ${target.slug}`);
      }
    },
    [activeConversationId, conversations, hydrateProjectFilesOnly, notify, projects],
  );

  const handleSelectConversation = useCallback(
    (conversationId: string) => {
      abortControllerRef.current?.abort();
      const target = conversations.find((c) => c.id === conversationId);
      if (!target) return;
      setActiveConversationId(target.id);
      if (target.projectId !== activeProjectId) {
        setActiveProjectId(target.projectId);
        const proj = projects.find((p) => p.id === target.projectId);
        if (proj) void hydrateProjectFilesOnly(proj.slug, target.id);
      }
      setRuns(target.runs);
      setActiveRunId(target.runs[0]?.id ?? "");
      if (target.unread) {
        setConversations((prev) =>
          prev.map((c) => (c.id === target.id ? { ...c, unread: false } : c)),
        );
      }
    },
    [activeProjectId, conversations, hydrateProjectFilesOnly, projects],
  );

  const handleNewConversation = useCallback(
    (explicitProjectId?: string) => {
      abortControllerRef.current?.abort();
      // If the user explicitly clicked "+" inside a specific project folder or selected VPS mode, attach to that project;
      // otherwise enforce Section 1 Conversation Isolation by provisioning a brand-new empty isolated sandbox!
      if (explicitProjectId) {
        const created = createNewConversation(explicitProjectId);
        localCreatedConvIdsRef.current.add(created.id);
        if (explicitProjectId !== activeProjectId) {
          setActiveProjectId(explicitProjectId);
          const proj = projects.find((p) => p.id === explicitProjectId);
          if (proj) void hydrateProjectFilesOnly(proj.slug, created.id);
        }
        setConversations((prev) => [created, ...prev]);
        setActiveConversationId(created.id);
        setRuns([]);
        setActiveRunId("");
        setQuestionFlow(null);
        notify("Started a new conversation");
        return;
      }

      const freshConv = createNewConversation(activeProjectId);
      localCreatedConvIdsRef.current.add(freshConv.id);
      provisioningConvIdsRef.current.add(freshConv.id);
      setConversations((prev) => [freshConv, ...prev]);
      setActiveConversationId(freshConv.id);
      setRuns([]);
      setActiveRunId("");
      setQuestionFlow(null);
      setTerminalEntriesByConv((prev) => ({ ...prev, [freshConv.id]: [] }));

      void (async () => {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              action: "provision_conversation_sandbox",
              conversationId: freshConv.id,
              environmentMode: settings.environmentMode ?? "sandbox",
              title: freshConv.title,
            }),
          });
          if (!res.ok) {
            notify("Started a new conversation");
            return;
          }
          const data = (await res.json()) as {
            ok?: boolean;
            project?: { slug: string; name: string; rootPath: string };
            projects?: Parameters<typeof mapVpsProjectsToPrototypeProjects>[0];
            files?: Record<string, VpsFileRecord>;
            directories?: string[];
          };
          if (data.ok && data.project) {
            const sandboxProjId = `vps-${data.project.slug}`;
            const mappedFiles = mapVpsFilesToWorkspaceFiles(data.files ?? {});
            const firstPath = Object.keys(mappedFiles).sort()[0] ?? "";
            if (Array.isArray(data.projects)) {
              setProjects(
                mapVpsProjectsToPrototypeProjects(
                  data.projects,
                  data.project.slug,
                  Object.keys(mappedFiles).length,
                ),
              );
            }
            setProjectBuckets((prev) => ({
              ...prev,
              [sandboxProjId]: {
                projectId: sandboxProjId,
                rootFolder: `/workspace/${data.project!.slug}`,
                files: mappedFiles,
                directories: Array.isArray(data.directories) ? data.directories : [],
                gitStatus: {},
                openTabs: firstPath ? [firstPath] : [],
                activeFilePath: firstPath,
                checkpoints: [],
                activeCheckpointId: "",
              },
            }));
            setActiveProjectId(sandboxProjId);
            setConversations((prev) =>
              prev.map((c) =>
                c.id === freshConv.id
                  ? { ...c, projectId: sandboxProjId, projectIds: [sandboxProjId] }
                  : c,
              ),
            );
            notify(`Provisioned isolated sandbox (${data.project.slug})`);
          }
        } catch {
          notify("Started a new conversation");
        } finally {
          provisioningConvIdsRef.current.delete(freshConv.id);
        }
      })();
    },
    [activeProjectId, hydrateProjectFilesOnly, notify, projects, settings.environmentMode],
  );

  const handleCreateIsolatedProject = useCallback(
    (name: string, template: IsolatedProjectTemplate) => {
      void (async () => {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({ action: "create_project", name, template }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              ok?: boolean;
              project?: { id: string; slug: string; name: string; rootPath: string };
            };
            if (data.ok && data.project) {
              await hydrateVpsWorkspace(data.project.slug);
              const freshConv = createNewConversation(data.project.id);
              setConversations((prev) => [freshConv, ...prev]);
              setActiveConversationId(freshConv.id);
              setRuns([]);
              setActiveRunId("");
              setActiveTab("code");
              notify(`Created workspace ${data.project.rootPath}`);
              return;
            }
          }
        } catch {
          // Fallback to local state if backend is unreachable
        }

        const created = createIsolatedProjectInChat(name, template);
        setProjects((prev) => [created.project, ...prev]);
        setProjectBuckets((prev) => ({
          ...prev,
          [created.project.id]: created.bucket,
        }));
        const freshConv = createNewConversation(created.project.id);
        setConversations((prev) => [freshConv, ...prev]);
        setActiveConversationId(freshConv.id);
        setRuns([]);
        setActiveRunId("");
        setActiveProjectId(created.project.id);
        setActiveTab("code");
        notify(`Created isolated folder ${created.bucket.rootFolder}/`);
      })();
    },
    [hydrateVpsWorkspace, notify],
  );

  const handleAddProjectToConversation = useCallback(
    (name: string, template: IsolatedProjectTemplate) => {
      void (async () => {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              action: "create_project",
              name,
              template,
              conversationId: activeConversationId,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              ok?: boolean;
              project?: { id: string; slug: string; name: string; rootPath: string };
            };
            if (data.ok && data.project) {
              const newId = data.project.id;
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === activeConversationId
                    ? {
                        ...c,
                        projectIds: Array.from(new Set([...(c.projectIds ?? [c.projectId]), newId])),
                      }
                    : c,
                ),
              );
              await hydrateProjectFilesOnly(data.project.slug, activeConversationId);
              setActiveTab("code");
              notify(`Added project ${data.project.slug} to this conversation workspace`);
            }
          }
        } catch {
          notify("Could not add project to conversation");
        }
      })();
    },
    [activeConversationId, hydrateProjectFilesOnly, notify],
  );

  const handleSelectFile = useCallback(
    (path: string) => {
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket || !bucket.files[path]) return prev;
        const nextTabs = Array.from(new Set([...(bucket.openTabs ?? []), path]));
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            activeFilePath: path,
            openTabs: nextTabs,
          },
        };
      });
    },
    [activeProjectId],
  );

  const handleCloseTab = useCallback(
    (tabPath: string) => {
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        const nextTabs = (bucket.openTabs ?? []).filter((t) => t !== tabPath);
        let nextActive = bucket.activeFilePath;
        if (bucket.activeFilePath === tabPath) {
          nextActive =
            nextTabs[nextTabs.length - 1] ??
            Object.keys(bucket.files).find((k) => k !== tabPath) ??
            "";
        }
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            openTabs: nextTabs,
            activeFilePath: nextActive,
          },
        };
      });
    },
    [activeProjectId],
  );

  const handleStopTerminalJob = useCallback(
    (jobId: string) => {
      const convKey = activeConversationId || activeProjectId || "default";
      void (async () => {
        try {
          const res = await fetch(
            `/api/coding/live/terminal?jobId=${encodeURIComponent(jobId)}`,
            { method: "DELETE", headers: workspaceClientHeaders() },
          );
          if (res.ok) {
            updateConvTerminal(convKey, (prev) =>
              prev.map((e) =>
                e.jobId === jobId
                  ? {
                      ...e,
                      running: false,
                      kind: "warn",
                      exitCode: 130,
                      text: `${e.text}\n[Stopped by user]`.trim(),
                    }
                  : e,
              ),
            );
            notify("Stopped running terminal command");
          }
        } catch {
          notify("Failed to stop terminal command");
        }
      })();
    },
    [activeConversationId, activeProjectId, notify, updateConvTerminal],
  );

  const handleRunTerminalCommand = useCallback(
    (rawCmd: string, opts?: { sessionId?: string; cwd?: string }) => {
      const cmd = rawCmd.trim();
      if (!cmd) return;
      const convKey = activeConversationId || activeProjectId || "default";
      const tabTag = opts?.sessionId ? `::tab:${opts.sessionId}::` : "";
      if (cmd === "clear") {
        updateConvTerminal(convKey, (prev) =>
          opts?.sessionId
            ? prev.filter((e) => !e.id.includes(`::tab:${opts.sessionId}::`))
            : [],
        );
        return;
      }

      const ts = new Date().toTimeString().slice(0, 8);
      const cmdEntryId = `term-cmd-${Date.now()}${tabTag}`;
      const outEntryId = `term-out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}${tabTag}`;
      const clientRequestId = `term-${convKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const targetSlug = activeProject.slug;
      const targetProjectId = activeProject.id;

      updateConvTerminal(convKey, (prev) => [
        ...prev,
        { id: cmdEntryId, kind: "cmd", text: `$ ${cmd}`, timestamp: ts, cwd: opts?.cwd },
      ]);

      void (async () => {
        try {
          const streamRes = await fetch("/api/coding/live/terminal", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              clientRequestId,
              project: targetSlug,
              conversationId: activeConversationId || undefined,
              cwd: opts?.cwd || undefined,
              command: cmd,
            }),
          });

          if (!streamRes.ok || !streamRes.body) {
            const errJson = (await streamRes.json().catch(() => ({}))) as { error?: string };
            updateConvTerminal(convKey, (prev) => [
              ...prev,
              {
                id: outEntryId,
                kind: "error",
                text: errJson.error || `Terminal command failed (${streamRes.status})`,
                timestamp: new Date().toTimeString().slice(0, 8),
              },
            ]);
            return;
          }

          updateConvTerminal(convKey, (prev) => [
            ...prev,
            {
              id: outEntryId,
              kind: "info",
              running: true,
              text: "Running…",
              timestamp: new Date().toTimeString().slice(0, 8),
            },
          ]);

          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          let accumulated = "";

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const parts = buf.split("\n\n");
            buf = parts.pop() ?? "";

            for (const part of parts) {
              const line = part.trim();
              if (!line.startsWith("data:")) continue;
              try {
                const ev = JSON.parse(line.slice(5).trim()) as {
                  type?: string;
                  jobId?: string;
                  text?: string;
                  exitCode?: number;
                  durationMs?: number;
                };
                if (ev.type === "meta" && ev.jobId) {
                  updateConvTerminal(convKey, (prev) =>
                    prev.map((e) => (e.id === outEntryId ? { ...e, jobId: ev.jobId } : e)),
                  );
                } else if (ev.type === "chunk" && typeof ev.text === "string") {
                  accumulated += ev.text;
                  const currentSnap = accumulated.trimEnd() || "…";
                  updateConvTerminal(convKey, (prev) =>
                    prev.map((e) => (e.id === outEntryId ? { ...e, text: currentSnap } : e)),
                  );
                } else if (ev.type === "exit") {
                  const code = ev.exitCode ?? 0;
                  const finalOut = accumulated.trim() || "(no output)";
                  updateConvTerminal(convKey, (prev) =>
                    prev.map((e) =>
                      e.id === outEntryId
                        ? {
                            ...e,
                            running: false,
                            kind: code === 0 ? "success" : "error",
                            exitCode: code,
                            durationMs: ev.durationMs,
                            text: finalOut,
                          }
                        : e,
                    ),
                  );
                }
              } catch {
                // ignore malformed frame
              }
            }
          }

          // Refresh file tree in case command created or modified files
          const wsRes = await fetch(
            `/api/coding/live/workspace?project=${encodeURIComponent(targetSlug)}`,
            { headers: workspaceClientHeaders(), cache: "no-store" },
          ).catch(() => null);
          if (wsRes && wsRes.ok) {
            const wsData = (await wsRes.json()) as { files?: Record<string, VpsFileRecord> };
            if (wsData.files) {
              const mapped = mapVpsFilesToWorkspaceFiles(wsData.files);
              setProjectBuckets((prev) => {
                const bucket = prev[targetProjectId];
                if (!bucket) return prev;
                return {
                  ...prev,
                  [targetProjectId]: {
                    ...bucket,
                    files: mapped,
                    activeFilePath:
                      bucket.activeFilePath && mapped[bucket.activeFilePath]
                        ? bucket.activeFilePath
                        : (Object.keys(mapped).sort()[0] ?? ""),
                  },
                };
              });
              setProjects((prev) =>
                prev.map((p) =>
                  p.id === targetProjectId ? { ...p, fileCount: Object.keys(mapped).length } : p,
                ),
              );
            }
          }
        } catch (err) {
          updateConvTerminal(convKey, (prev) => [
            ...prev,
            {
              id: `term-err-${Date.now()}${tabTag}`,
              kind: "error",
              text: err instanceof Error ? err.message : "Failed to execute command.",
              timestamp: new Date().toTimeString().slice(0, 8),
            },
          ]);
        }
      })();
    },
    [activeConversationId, activeProject.id, activeProject.slug, activeProjectId, updateConvTerminal],
  );

  const handleSubmitPrompt = useCallback(
    (
      prompt: string,
      mode: ExecutionMode,
      resumeRunId?: string,
      opts?: { bypassQueue?: boolean },
    ) => {
      const trimmed = prompt.trim();
      if (!trimmed) return;
      // Synchronous double-submit guard (prevents rapid double-Enter/double-click duplicate tasks)
      const nowMs = Date.now();
      if (!resumeRunId && !opts?.bypassQueue && nowMs - submitLockRef.current < 350) {
        return;
      }
      submitLockRef.current = nowMs;

      // Bare `/ask` opens instant starter Q&A; `/ask <topic>` goes to Vinsin so the AI generates tailored Q&A via ask_clarification!
      if (!resumeRunId && /^\/ask\s*$/i.test(trimmed)) {
        setQuestionFlow(INITIAL_QUESTION_FLOW);
        saveQuestionFlowSync(activeConversationId || activeProject.slug || "default", INITIAL_QUESTION_FLOW);
        return;
      }

      const convId = activeConversationId;

      // If Vinsin is actively working on this thread, queue new prompts cleanly instead of stopping or colliding!
      const hasActiveRunning =
        !resumeRunId &&
        !opts?.bypassQueue &&
        !trimmed.startsWith("!") &&
        runs.some((r) => r.status === "running");

      if (hasActiveRunning) {
        const queuedItem: QueuedPromptItem = {
          id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: trimmed,
          mode,
          status: "queued",
          createdAt: Date.now(),
        };
        setQueuedPromptsByConv((prev) => ({
          ...prev,
          [convId]: [...(prev[convId] ?? []), queuedItem],
        }));
        return;
      }

      const currentModel = models.find((m) => m.id === activeModelId) ?? models[0];
      const runId = resumeRunId || `run-${Date.now()}`;

      // Capture an exact pre-turn workspace snapshot so reversing this prompt restores
      // the sandbox on disk & UI cleanly as if the prompt was never sent.
      const preTurnFilesSnapshot: Record<string, string> = {};
      const preTurnExistingPaths: string[] = [];
      if (!resumeRunId && activeBucket?.files) {
        for (const [fp, wf] of Object.entries(activeBucket.files)) {
          preTurnExistingPaths.push(fp);
          if (!wf.isBinary && typeof wf.content === "string" && wf.content.length <= 260_000) {
            preTurnFilesSnapshot[fp] = wf.content;
          }
        }
      }

      const clientRequestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const pendingRun: AgentRun = {
        ...createPendingLiveAgentRun({
          id: runId,
          prompt: trimmed,
          mode,
          modelLabel: currentModel?.label ?? "Vinsin",
        }),
        clientRequestId,
        lastAckSeq: 0,
        connectionState: "live",
        preTurnSnapshot: !resumeRunId
          ? {
              files: preTurnFilesSnapshot,
              existingPaths: preTurnExistingPaths,
              capturedAt: new Date().toISOString(),
            }
          : undefined,
      };

      // Direct shell command shortcut (!ls, !npm test, etc.) executes live on VPS immediately
      if (!resumeRunId && trimmed.startsWith("!")) {
        const command = trimmed.slice(1).trim();
        if (!command) return;

        const shellCallId = `${runId}-sh`;
        const startedShellRun = applyAgUiEventToRun(
          pendingRun,
          {
            type: "TOOL_CALL_START",
            toolCallId: shellCallId,
            toolName: "run_command",
            args: { command },
          },
          activeProject.slug,
        );

        setRuns((prev) => {
          const next = [startedShellRun, ...prev];
          syncConversationRuns(convId, next, trimmed);
          return next;
        });
        setActiveRunId(runId);

        void (async () => {
          try {
            const res = await fetch("/api/coding/live/workspace", {
              method: "POST",
              headers: workspaceClientHeaders(),
              body: JSON.stringify({
                action: "exec_command",
                project: activeProject.slug,
                command,
              }),
            });
            const data = (await res.json()) as {
              stdout?: string;
              stderr?: string;
              exitCode?: number;
              error?: string;
              files?: Record<string, VpsFileRecord>;
            };
            const exitCode = typeof data.exitCode === "number" ? data.exitCode : res.ok ? 0 : 1;
            const outText =
              [data.stdout, data.stderr, data.error].filter(Boolean).join("\n").trim() ||
              "(no output)";

            updateConvTerminal(convId || activeProjectId || "default", (prev) => [
              ...prev,
              {
                id: `term-sh-cmd-${Date.now()}`,
                kind: "cmd",
                text: `$ ${command}`,
                timestamp: new Date().toTimeString().slice(0, 8),
              },
              {
                id: `term-sh-out-${Date.now()}`,
                kind: exitCode === 0 ? "success" : "error",
                exitCode,
                text: outText,
                timestamp: new Date().toTimeString().slice(0, 8),
              },
            ]);

            if (data.files) {
              const mapped = mapVpsFilesToWorkspaceFiles(data.files);
              setProjectBuckets((prev) => {
                const bucket = prev[activeProject.id];
                if (!bucket) return prev;
                return {
                  ...prev,
                  [activeProject.id]: { ...bucket, files: mapped },
                };
              });
            }

            const summary =
              exitCode === 0
                ? `Executed \`${command}\` in \`/workspace/${activeProject.slug}\` (exit 0).`
                : `Command \`${command}\` exited with code \`${exitCode}\`.`;

            setRuns((prev) => {
              const next: AgentRun[] = prev.map((r) => {
                if (r.id !== runId) return r;
                let updated = applyAgUiEventToRun(
                  r,
                  {
                    type: "TOOL_CALL_RESULT",
                    toolCallId: shellCallId,
                    toolName: "run_command",
                    result: {
                      command,
                      stdout: outText,
                      exitCode,
                      durationMs: 250,
                    },
                  },
                  activeProject.slug,
                );
                updated = applyAgUiEventToRun(
                  updated,
                  { type: "TEXT_MESSAGE_CONTENT", delta: summary },
                  activeProject.slug,
                );
                return applyAgUiEventToRun(updated, { type: "RUN_FINISHED" }, activeProject.slug);
              });
              syncConversationRuns(convId, next);
              return next;
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to run shell command.";
            setRuns((prev) => {
              const next = prev.map((r) =>
                r.id === runId
                  ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: msg }, activeProject.slug)
                  : r,
              );
              syncConversationRuns(convId, next);
              return next;
            });
          }
        })();
        return;
      }

      // Live streaming durable AI coding agent (/api/coding/live/agent -> gyra-runtime.service)
      // Detach any prior UI SSE reader cleanly WITHOUT cancelling background server execution!
      abortControllerRef.current?.abort();
      const detachController = new AbortController();
      abortControllerRef.current = detachController;

      const activeConvThread = conversations.find((c) => c.id === convId);
      const scopedConvRuns = activeConvThread ? activeConvThread.runs : runs;

      const formatHistoricalAssistantTurn = (r: AgentRun): string => {
        const parts: string[] = [];
        const baseText = (r.summary || r.plainEnglishSummary || "").trim();
        if (baseText) parts.push(baseText);
        if (r.proposedPlan?.title) {
          const planSteps = (r.proposedPlan.steps ?? []).map((s) => s.title).join("; ");
          parts.push(`[Proposed Plan: "${r.proposedPlan.title}" — ${planSteps}]`);
        }
        const editedFiles = (r.deliverables ?? [])
          .map((d) => d.path || d.label)
          .filter(Boolean);
        if (editedFiles.length > 0) {
          parts.push(`[Files Touched in Turn: ${editedFiles.join(", ")}]`);
        }
        const genUiKinds = (r.genUiBlocks ?? [])
          .map((g) => `${String(g.kind ?? "card")}:${String(g.title ?? "")}`)
          .filter(Boolean);
        if (genUiKinds.length > 0) {
          parts.push(`[GenUI Rendered: ${genUiKinds.join(", ")}]`);
        }
        if (!baseText && (r.steps ?? []).length > 0) {
          parts.push(
            `[Completed Actions: ${(r.steps ?? [])
              .slice(0, 6)
              .map((s) => s.title)
              .join(" -> ")}]`,
          );
        }
        return parts.join("\n");
      };

      const existingResumeRun = resumeRunId
        ? scopedConvRuns.find((r) => r.id === resumeRunId)
        : undefined;
      const priorRunsForHistory = resumeRunId
        ? scopedConvRuns.filter((r) => r.id !== resumeRunId)
        : scopedConvRuns;
      const buildExactContinueCheckpointMessage = (r: AgentRun): string => {
        const editedPaths = Array.from(
          new Set([
            ...(r.deliverables ?? []).map((d) => d.path || d.label).filter(Boolean),
            ...(r.timelineItems ?? [])
              .filter((it) => it.kind === "tool" && it.toolCategory === "edit" && it.targetFile)
              .map((it) => (it.kind === "tool" ? it.targetFile! : "")),
          ]),
        ).slice(0, 14);
        const doneSteps = (r.checklistSteps ?? [])
          .filter((s) => s.status === "done")
          .map((s) => s.title);
        const remainingSteps = (r.checklistSteps ?? [])
          .filter((s) => s.status !== "done")
          .map((s) => s.title);
        const completedToolTitles = (r.steps ?? [])
          .filter((s) => s.status === "done")
          .slice(-6)
          .map((s) => s.title);

        return [
          "RESUME CHECKPOINT — DO NOT CLEAR, RESET, OR REDO COMPLETED WORK.",
          editedPaths.length > 0
            ? `Files already written/edited on disk before pause: ${editedPaths.join(", ")}.`
            : "",
          completedToolTitles.length > 0
            ? `Last completed actions: ${completedToolTitles.join(" -> ")}.`
            : "",
          doneSteps.length > 0 ? `Completed checklist items: ${doneSteps.join("; ")}.` : "",
          remainingSteps.length > 0 ? `Remaining checklist items: ${remainingSteps.join("; ")}.` : "",
          "Inspect the current files on disk only if needed, preserve everything already created, and continue seamlessly from the exact spot where execution stopped.",
        ]
          .filter(Boolean)
          .join("\n");
      };

      const hasResumeProgress = Boolean(
        existingResumeRun &&
          (existingResumeRun.steps.length > 0 ||
            existingResumeRun.summary.trim().length > 0 ||
            (existingResumeRun.timelineItems ?? []).some(
              (it) => it.kind === "tool" || (it.kind === "prose" && it.text.trim().length > 0),
            )),
      );
      const resumedPartialContext =
        existingResumeRun && hasResumeProgress
          ? [
              { role: "user", content: existingResumeRun.prompt },
              { role: "assistant", content: formatHistoricalAssistantTurn(existingResumeRun) },
              {
                role: "user",
                content: buildExactContinueCheckpointMessage(existingResumeRun),
              },
            ]
          : [{ role: "user", content: trimmed }];

      const historyMessages = [
        ...[...priorRunsForHistory]
          .reverse()
          .flatMap((r) => {
            const assistantText = formatHistoricalAssistantTurn(r);
            return [
              { role: "user", content: r.prompt },
              ...(assistantText ? [{ role: "assistant", content: assistantText }] : []),
            ];
          }),
        ...resumedPartialContext,
      ].slice(-44);

      durableTaskMetaRef.current[runId] = {
        clientRequestId,
        lastAckSeq: 0,
        convId,
        projectSlug: activeProject.slug,
        stopped: false,
      };

      setAiSuggestionsDismissed(false);

      setRuns((prev) => {
        const next = resumeRunId
          ? prev.map((r) => {
              if (r.id !== resumeRunId) return r;
              const frozenPrior = (r.timelineItems ?? [])
                .filter((it) => it.kind !== "error")
                .map((it) =>
                  (it.kind === "thought" || it.kind === "prose") && it.status === "streaming"
                    ? { ...it, status: "done" as const }
                    : it.kind === "tool" && it.status === "running"
                      ? { ...it, status: "done" as const }
                      : it,
                );
              return {
                ...r,
                clientRequestId,
                taskId: undefined,
                lastAckSeq: 0,
                connectionState: "live" as const,
                status: "running" as const,
                errorMessage: undefined,
                preservedTimelinePrefix: frozenPrior.length > 0 ? frozenPrior : r.preservedTimelinePrefix,
                preservedSummaryPrefix: r.summary.trim() ? r.summary : r.preservedSummaryPrefix,
                timelineItems: frozenPrior,
                nextTimelineSeq: Math.max(r.nextTimelineSeq ?? 1, frozenPrior.length + 1),
              };
            })
          : [pendingRun, ...prev];
        syncConversationRuns(convId, next, resumeRunId ? undefined : trimmed);
        return next;
      });
      setActiveRunId(runId);

      const effectiveMode =
        settings.autonomy === "plan_first" && mode === "build" && !trimmed.startsWith("Proceed with the approved plan")
          ? "plan"
          : mode;
      const apiAutonomy =
        settings.autonomy === "plan_first"
          ? "supervised"
          : settings.autonomy === "auto_workspace"
            ? "autonomous"
            : "balanced";

      void runDurableStreamLoopRef.current?.({
        runId,
        convId,
        projectSlug: activeProject.slug,
        clientRequestId,
        detachSignal: detachController.signal,
        initialPostPayload: {
          clientRequestId,
          project: activeProject.slug,
          conversationId: convId,
          mode: effectiveMode,
          autonomy: apiAutonomy,
          modelId: currentModel?.modelId,
          messages: historyMessages,
          webSearchEnabled: settings.webSearchEnabled,
          memoryEnabled: settings.memoryEnabled,
          ...(settings.budgetMaxTokens || settings.budgetMaxCostUsd || settings.budgetMaxSteps
            ? {
                budget: {
                  ...(settings.budgetMaxTokens ? { maxTokens: settings.budgetMaxTokens } : {}),
                  ...(settings.budgetMaxCostUsd ? { maxCostUsd: settings.budgetMaxCostUsd } : {}),
                  ...(settings.budgetMaxSteps ? { maxSteps: settings.budgetMaxSteps } : {}),
                },
              }
            : {}),
        },
        initialHeaders: resolveLiveProviderHeaders(currentModel),
      });
    },
    [
      activeConversationId,
      activeModelId,
      activeProject.id,
      activeProject.slug,
      conversations,
      models,
      notify,
      runs,
      settings.autonomy,
      syncConversationRuns,
    ],
  );
  handleSubmitPromptRef.current = handleSubmitPrompt;

  const resolveActiveRunningTaskId = useCallback(async (): Promise<{
    runId: string | null;
    taskId: string | null;
  }> => {
    const runningRun = runs.find((r) => r.status === "running");
    if (!runningRun) return { runId: null, taskId: null };
    const existing = durableTaskMetaRef.current[runningRun.id]?.taskId ?? runningRun.taskId;
    if (existing) return { runId: runningRun.id, taskId: existing };
    // Briefly wait for gyra:task_accepted if the user clicked Steer right after launch
    for (let i = 0; i < 15; i += 1) {
      await new Promise((r) => window.setTimeout(r, 100));
      const metaTid = durableTaskMetaRef.current[runningRun.id]?.taskId;
      if (metaTid) return { runId: runningRun.id, taskId: metaTid };
    }
    return { runId: runningRun.id, taskId: null };
  }, [runs]);

  const handleRevertSteeringToPrompt = useCallback(
    async (id: string) => {
      const convId = activeConversationId;
      const list = queuedPromptsByConvRef.current[convId] ?? [];
      const item = list.find((q) => q.id === id);
      if (!item) return;

      if (item.status === "steering") {
        const { taskId } = await resolveActiveRunningTaskId();
        if (taskId) {
          try {
            const res = await fetch("/api/coding/live/agent", {
              method: "PATCH",
              headers: workspaceClientHeaders(),
              body: JSON.stringify({ action: "unsteer", taskId, steerId: item.id }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              withdrawn?: boolean;
              alreadyConsumed?: boolean;
            };
            if (data.alreadyConsumed) {
              setQueuedPromptsByConv((prev) => ({
                ...prev,
                [convId]: (prev[convId] ?? []).filter((q) => q.id !== id),
              }));
              notify("Already picked up by Vinsin on the active step.");
              return;
            }
          } catch {
            // proceed to restore cleanly
          }
        }
      }

      setQueuedPromptsByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).filter((q) => q.id !== id),
      }));
      setComposerExternalInsert({ text: item.text, nonce: Date.now(), replace: true });
    },
    [activeConversationId, notify, resolveActiveRunningTaskId],
  );

  const handleEditQueuedPrompt = useCallback(
    (id: string) => {
      void handleRevertSteeringToPrompt(id);
    },
    [handleRevertSteeringToPrompt],
  );

  const handleDeleteQueuedPrompt = useCallback(
    async (id: string) => {
      const convId = activeConversationId;
      const list = queuedPromptsByConvRef.current[convId] ?? [];
      const item = list.find((q) => q.id === id);
      if (!item) return;

      if (item.status === "steering") {
        const { taskId } = await resolveActiveRunningTaskId();
        if (taskId) {
          try {
            const res = await fetch("/api/coding/live/agent", {
              method: "PATCH",
              headers: workspaceClientHeaders(),
              body: JSON.stringify({ action: "unsteer", taskId, steerId: item.id }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              alreadyConsumed?: boolean;
            };
            if (data.alreadyConsumed) {
              notify("Already picked up by Vinsin on the active step.");
            }
          } catch {
            // ignore network error on cancel
          }
        }
      }

      setQueuedPromptsByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).filter((q) => q.id !== id),
      }));
    },
    [activeConversationId, notify, resolveActiveRunningTaskId],
  );

  const handleSteerQueuedPrompt = useCallback(
    async (id: string) => {
      const convId = activeConversationId;
      const list = queuedPromptsByConvRef.current[convId] ?? [];
      const item = list.find((q) => q.id === id);
      if (!item || item.status === "steering") return;

      const { runId: activeRunningRunId, taskId } = await resolveActiveRunningTaskId();
      if (!activeRunningRunId || !taskId) {
        // Active run finished — dispatch cleanly as the next normal prompt
        setQueuedPromptsByConv((prev) => ({
          ...prev,
          [convId]: (prev[convId] ?? []).filter((q) => q.id !== id),
        }));
        handleSubmitPromptRef.current?.(item.text, item.mode, undefined, { bypassQueue: true });
        return;
      }

      // Optimistically show compact reversible Steering state
      setQueuedPromptsByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).map((q) =>
          q.id === id ? { ...q, status: "steering" as const } : q,
        ),
      }));

      try {
        const res = await fetch("/api/coding/live/agent", {
          method: "PATCH",
          headers: workspaceClientHeaders(),
          body: JSON.stringify({
            action: "steer",
            taskId,
            steerId: item.id,
            text: item.text,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          status?: string;
        };
        if (!res.ok || data.status === "not_running") {
          setQueuedPromptsByConv((prev) => ({
            ...prev,
            [convId]: (prev[convId] ?? []).filter((q) => q.id !== id),
          }));
          handleSubmitPromptRef.current?.(item.text, item.mode, undefined, { bypassQueue: true });
        }
      } catch {
        // Roll back to queued state on transient network failure so nothing is lost
        setQueuedPromptsByConv((prev) => ({
          ...prev,
          [convId]: (prev[convId] ?? []).map((q) =>
            q.id === id ? { ...q, status: "queued" as const } : q,
          ),
        }));
        notify("Could not reach runtime to steer — prompt remains queued.");
      }
    },
    [activeConversationId, notify, resolveActiveRunningTaskId],
  );

  const applyWorkspaceSideEffectEvent = useCallback(
    (ev: ReturnType<typeof parseAgUiSseEvents>["events"][number], convId: string, fallbackSlug: string) => {
      const targetDefaultProjId = `vps-${fallbackSlug}`;
      if (ev.type === "CUSTOM" && ev.name === "gyra:project_created" && ev.value && typeof ev.value === "object") {
        const pv = ev.value as {
          project?: { id: string; slug: string; name: string; rootPath: string; port?: number };
          files?: Record<string, VpsFileRecord>;
          directories?: string[];
          setActive?: boolean;
        };
        if (pv.project) {
          const newProj: PrototypeProject = {
            id: pv.project.id || `vps-${pv.project.slug}`,
            slug: pv.project.slug,
            name: pv.project.name || pv.project.slug,
            category: "coding",
            summary: `Isolated cloud workspace at ${pv.project.rootPath}`,
            runtime: "Vinsin Cloud Runtime",
            status: "active",
            fileCount: Object.keys(pv.files ?? {}).length,
            port: pv.project.port,
            updatedAt: "live",
            lastRunTitle: "Created by Vinsin Agent",
          };
          const mappedNewFiles = mapVpsFilesToWorkspaceFiles(pv.files ?? {});
          setProjects((prev) =>
            prev.some((p) => p.id === newProj.id)
              ? prev.map((p) => (p.id === newProj.id ? newProj : p))
              : [newProj, ...prev],
          );
          setProjectBuckets((prev) => ({
            ...prev,
            [newProj.id]: buildLiveProjectBucket(
              newProj,
              mappedNewFiles,
              pv.project?.rootPath,
              undefined,
              { directories: pv.directories ?? [] },
            ),
          }));
          setConversations((prev) =>
            prev.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    projectIds: Array.from(new Set([...(c.projectIds ?? [c.projectId]), newProj.id])),
                  }
                : c,
            ),
          );
          if (pv.setActive !== false) {
            setActiveProjectId(newProj.id);
          }
        }
      }

      if (ev.type === "CUSTOM" && ev.name === "gyra:directory_created" && ev.value && typeof ev.value === "object") {
        const dv = ev.value as { project?: string; path?: string };
        if (dv.path) {
          const targetProjId = dv.project ? `vps-${dv.project}` : targetDefaultProjId;
          const cleanD = dv.path.replace(/^\/+|\/+$/g, "");
          setProjectBuckets((prev) => {
            const b = prev[targetProjId];
            if (!b) return prev;
            return {
              ...prev,
              [targetProjId]: {
                ...b,
                directories: Array.from(new Set([...(b.directories ?? []), cleanD])).sort(),
              },
            };
          });
        }
      }

      if (
        ev.type === "CUSTOM" &&
        (ev.name === "gyra:file_updated" || ev.name === "gyra:file_written") &&
        ev.value &&
        typeof ev.value === "object"
      ) {
        const fv = ev.value as { project?: string; path?: string; content?: string };
        if (fv.path && typeof fv.content === "string") {
          const targetProjId = fv.project ? `vps-${fv.project}` : targetDefaultProjId;
          const cleanP = fv.path.replace(/^\/+/, "");
          const fileContent = fv.content;
          setProjectBuckets((prevBuckets) => {
            const bucket = prevBuckets[targetProjId];
            if (!bucket) return prevBuckets;
            const prevFile = bucket.files[cleanP];
            const nextFiles = {
              ...bucket.files,
              [cleanP]: {
                path: cleanP,
                language: detectFileLanguage(cleanP),
                originalContent: prevFile?.originalContent ?? "",
                content: fileContent,
              },
            };
            const nextTabs = settings.liveFollowAgent
              ? Array.from(new Set([...(bucket.openTabs ?? []), cleanP]))
              : bucket.openTabs;
            const cpId = `${targetProjId}-cp-${Date.now()}`;
            const snap = Object.fromEntries(
              Object.entries(nextFiles).map(([k, v]) => [k, v.content]),
            );
            const nextCps = [
              ...bucket.checkpoints.slice(-5),
              {
                id: cpId,
                label: `v${bucket.checkpoints.length + 1} ${cleanP.split("/").pop()}`,
                timestamp: new Date().toTimeString().slice(0, 5),
                note: `Updated ${cleanP}`,
                filesSnapshot: snap,
              },
            ];
            return {
              ...prevBuckets,
              [targetProjId]: {
                ...bucket,
                files: nextFiles,
                openTabs: nextTabs,
                activeFilePath: settings.liveFollowAgent ? cleanP : (bucket.activeFilePath || cleanP),
                checkpoints: nextCps,
                activeCheckpointId: cpId,
              },
            };
          });
        }
      }

      if (ev.type === "CUSTOM" && ev.name === "gyra:file_deleted" && ev.value && typeof ev.value === "object") {
        const dv = ev.value as { project?: string; path?: string };
        if (dv.path) {
          const targetProjId = dv.project ? `vps-${dv.project}` : targetDefaultProjId;
          const cleanP = dv.path.replace(/^\/+/, "");
          setProjectBuckets((prevBuckets) => {
            const bucket = prevBuckets[targetProjId];
            if (!bucket) return prevBuckets;
            const nextFiles = { ...bucket.files };
            delete nextFiles[cleanP];
            return {
              ...prevBuckets,
              [targetProjId]: {
                ...bucket,
                files: nextFiles,
                openTabs: (bucket.openTabs ?? []).filter((t) => t !== cleanP),
              },
            };
          });
        }
      }

      if (ev.type === "CUSTOM" && ev.name === "gyra:question_asked" && ev.value && typeof ev.value === "object") {
        const qv = ev.value as {
          id?: string;
          title?: string;
          submitLabel?: string;
          questions?: ActiveQuestionFlow["questions"];
        };
        if (Array.isArray(qv.questions) && qv.questions.length > 0) {
          const nextFlow: ActiveQuestionFlow = {
            id: qv.id || `qflow-${Date.now()}`,
            title: qv.title || "Clarification",
            submitLabel: qv.submitLabel,
            questions: qv.questions,
            currentIndex: 0,
            answers: {},
            customDrafts: {},
          };
          setQuestionFlow(nextFlow);
          saveQuestionFlowSync(activeConversationId || activeProject.slug || "default", nextFlow);
        }
      }

      if (ev.type === "CUSTOM" && ev.name === "gyra:browser_frame" && ev.value && typeof ev.value === "object") {
        const bv = ev.value as { url?: string };
        if (bv.url) setBrowserUrl(bv.url);
      }

      if (ev.type === "STATE_SNAPSHOT" && ev.files && typeof ev.files === "object") {
        const snapSlug = typeof ev.project === "string" && ev.project ? ev.project : fallbackSlug;
        const snapProjId = `vps-${snapSlug}`;
        const mapped = mapVpsFilesToWorkspaceFiles(ev.files as Record<string, VpsFileRecord>);
        const mappedCount = Object.keys(mapped).length;
        setProjectBuckets((prevBuckets) => {
          const bucket = prevBuckets[snapProjId];
          if (!bucket) return prevBuckets;
          // NEVER wipe an existing project's files if an empty/failed snapshot arrives!
          if (mappedCount === 0 && Object.keys(bucket.files).length > 0) {
            return prevBuckets;
          }
          const nextFiles: Record<string, WorkspaceFile> = {};
          for (const [p, f] of Object.entries(mapped)) {
            nextFiles[p] = {
              ...f,
              originalContent: bucket.files[p]?.originalContent ?? f.originalContent,
            };
          }
          return {
            ...prevBuckets,
            [snapProjId]: {
              ...bucket,
              files: nextFiles,
              activeFilePath:
                bucket.activeFilePath && nextFiles[bucket.activeFilePath]
                  ? bucket.activeFilePath
                  : (Object.keys(nextFiles).sort()[0] ?? ""),
            },
          };
        });
        if (mappedCount > 0) {
          setProjects((prevProjects) =>
            prevProjects.map((p) =>
              p.id === snapProjId ? { ...p, fileCount: mappedCount } : p,
            ),
          );
        }
      }

      if (
        ev.type === "TOOL_CALL_RESULT" &&
        ev.toolName === "run_command" &&
        ev.result &&
        typeof ev.result === "object"
      ) {
        const resObj = ev.result as Record<string, unknown>;
        const cmdStr = String(resObj.command ?? "");
        const outStr = [resObj.stdout, resObj.stderr]
          .filter((x) => typeof x === "string" && x.trim().length > 0)
          .join("\n")
          .trim();
        const exitCode = Number(resObj.exitCode ?? 0);
        updateConvTerminal(convId || activeProjectId || "default", (prev) => [
          ...prev,
          {
            id: `term-ag-${Date.now()}`,
            kind: exitCode === 0 ? "success" : "error",
            exitCode,
            text: `$ ${cmdStr}\n${outStr || "(no output)"}`,
            timestamp: new Date().toTimeString().slice(0, 8),
          },
        ]);
      }
    },
    [activeProjectId, settings.liveFollowAgent, updateConvTerminal],
  );

  const runDurableStreamLoop = useCallback(
    async (opts: {
      runId: string;
      convId: string;
      projectSlug: string;
      clientRequestId: string;
      initialTaskId?: string;
      initialAfterSeq?: number;
      includeSnapshotFirst?: boolean;
      detachSignal: AbortSignal;
      initialPostPayload?: Record<string, unknown>;
      initialHeaders?: Record<string, string>;
    }) => {
      const {
        runId,
        convId,
        projectSlug,
        clientRequestId,
        detachSignal,
        initialPostPayload,
        initialHeaders,
      } = opts;
      let curTaskId = opts.initialTaskId;
      let curAfterSeq = opts.initialAfterSeq ?? 0;
      let reachedTerminal = false;
      const maxReconnects = 16;

      if (curTaskId) {
        attachedTaskIdsRef.current.add(curTaskId);
      }

      const scheduleConversationSync = (nextRuns: AgentRun[], immediate = false) => {
        if (syncDebounceTimerRef.current) {
          window.clearTimeout(syncDebounceTimerRef.current);
          syncDebounceTimerRef.current = null;
        }
        if (immediate) {
          syncConversationRuns(convId, nextRuns);
          return;
        }
        syncDebounceTimerRef.current = window.setTimeout(() => {
          syncConversationRuns(convId, nextRuns);
          syncDebounceTimerRef.current = null;
        }, 1200);
      };

      const waitReconnectBackoff = (attempt: number) =>
        new Promise<void>((resolve) => {
          const delayMs = Math.min(8_000, 1_000 * Math.pow(2, Math.min(attempt, 3)));
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            window.removeEventListener("online", finish);
            document.removeEventListener("visibilitychange", onVis);
            detachSignal.removeEventListener("abort", finish);
            resolve();
          };
          const onVis = () => {
            if (document.visibilityState === "visible") finish();
          };
          const timer = window.setTimeout(finish, delayMs);
          window.addEventListener("online", finish, { once: true });
          document.addEventListener("visibilitychange", onVis);
          detachSignal.addEventListener("abort", finish, { once: true });
        });

      try {
        for (let attempt = 0; attempt <= maxReconnects && !reachedTerminal; attempt++) {
          const meta = durableTaskMetaRef.current[runId];
          if (detachSignal.aborted || meta?.stopped) break;

          if (attempt > 0) {
            setRuns((prev) =>
              prev.map((r) =>
                r.id === runId && r.status === "running"
                  ? { ...r, connectionState: "reconnecting" }
                  : r,
              ),
            );
            await waitReconnectBackoff(attempt - 1);
            if (detachSignal.aborted || durableTaskMetaRef.current[runId]?.stopped) break;
          }

          let res: Response;
          try {
            if (!curTaskId && initialPostPayload) {
              res = await fetch("/api/coding/live/agent", {
                method: "POST",
                headers: initialHeaders ?? workspaceClientHeaders(),
                signal: detachSignal,
                body: JSON.stringify({ ...initialPostPayload, clientRequestId }),
              });
            } else if (curTaskId) {
              const snapFlag =
                curAfterSeq === 0 && (opts.includeSnapshotFirst || attempt > 0) ? "1" : "0";
              res = await fetch(
                `/api/coding/live/agent?taskId=${encodeURIComponent(curTaskId)}&stream=1&afterSeq=${curAfterSeq}&snapshot=${snapFlag}`,
                {
                  method: "GET",
                  headers: {
                    ...workspaceClientHeaders(),
                    Accept: "text/event-stream",
                    ...(curAfterSeq > 0 ? { "Last-Event-ID": String(curAfterSeq) } : {}),
                  },
                  signal: detachSignal,
                  cache: "no-store",
                },
              );
            } else {
              break;
            }
          } catch (fetchErr) {
            if (detachSignal.aborted || durableTaskMetaRef.current[runId]?.stopped) break;
            // Network drop / offline — keep retrying without marking the durable task failed!
            if (attempt >= maxReconnects) {
              const msg = fetchErr instanceof Error ? fetchErr.message : "Network connection lost.";
              setRuns((prev) => {
                const next = prev.map((r) =>
                  r.id === runId
                    ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: msg }, projectSlug)
                    : r,
                );
                scheduleConversationSync(next, true);
                return next;
              });
            }
            continue;
          }

          if (res.status === 401 && isSupabaseConfigured) {
            redirectToMainLogin();
            return;
          }

          if (res.status === 503 && !curTaskId) {
            const info = (await res.json().catch(() => ({}))) as { error?: string };
            const msg =
              info.error ||
              "Live AI execution needs an active model API key. Open Model Manager to connect a key.";
            setRuns((prev) => {
              const next = prev.map((r) =>
                r.id === runId
                  ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: msg }, projectSlug)
                  : r,
              );
              scheduleConversationSync(next, true);
              return next;
            });
            notify("Connect an AI model key in Model Manager to enable live AI runs.");
            return;
          }

          if (!res.ok || !res.body) {
            // Retry on transient 502/503/504 gateway errors while backend task keeps running
            if (res.status >= 500 && attempt < maxReconnects) {
              continue;
            }
            const rawErrText = await res.text().catch(() => "Live agent request failed.");
            let parsedErrMessage = "";
            try {
              const parsedJson = JSON.parse(rawErrText) as { error?: string; message?: string };
              parsedErrMessage = String(parsedJson.error || parsedJson.message || "").trim();
            } catch {
              // non-JSON body
            }
            const isHtmlGatewayErr =
              res.status === 502 ||
              res.status === 503 ||
              res.status === 504 ||
              /<(?:!doctype|html|head|body)\b/i.test(rawErrText);
            const msg = isHtmlGatewayErr
              ? "Connection briefly interrupted while the server reloaded. Click Retry to continue."
              : res.status === 403
                ? parsedErrMessage ||
                  "This workspace belongs to a signed-in account. Sign in or start a New Conversation."
                : res.status === 429
                  ? parsedErrMessage || "Too many active runs right now. Please wait a moment and retry."
                  : parsedErrMessage || `Request failed (HTTP ${res.status}): ${rawErrText.slice(0, 220)}`;
            setRuns((prev) => {
              const next = prev.map((r) =>
                r.id === runId
                  ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: msg }, projectSlug)
                  : r,
              );
              scheduleConversationSync(next, true);
              return next;
            });
            notify(msg);
            return;
          }

          // Smooth 30fps-coalesced SSE consumer (prevents heavy ReactMarkdown thrashing while keeping tools & completion instant)
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let queuedEvents: ReturnType<typeof parseAgUiSseEvents>["events"] = [];
          let rafHandle: number | null = null;
          let coalesceTimer: number | null = null;
          let lastFlushEpoch = 0;

          const flushBatch = (immediateSync = false) => {
            if (rafHandle !== null) {
              window.cancelAnimationFrame(rafHandle);
              rafHandle = null;
            }
            if (coalesceTimer !== null) {
              window.clearTimeout(coalesceTimer);
              coalesceTimer = null;
            }
            lastFlushEpoch = performance.now();
            if (queuedEvents.length === 0) return;
            const batch = queuedEvents;
            queuedEvents = [];

            let sawTerminalInBatch = false;
            for (const ev of batch) {
              if (ev.type === "CUSTOM" && ev.name === "gyra:task_accepted" && ev.value && typeof ev.value === "object") {
                const tid = (ev.value as { taskId?: string }).taskId;
                if (typeof tid === "string" && tid) {
                  curTaskId = tid;
                  attachedTaskIdsRef.current.add(tid);
                  if (durableTaskMetaRef.current[runId]) {
                    durableTaskMetaRef.current[runId].taskId = tid;
                  }
                }
              }
              if (ev.type === "CUSTOM" && ev.name === "gyra:task_snapshot" && ev.value && typeof ev.value === "object") {
                const sv = ev.value as { taskId?: string; lastSeq?: number; status?: string };
                if (typeof sv.taskId === "string" && sv.taskId) {
                  curTaskId = sv.taskId;
                  attachedTaskIdsRef.current.add(sv.taskId);
                }
                if (typeof sv.lastSeq === "number" && sv.lastSeq > curAfterSeq) {
                  curAfterSeq = sv.lastSeq;
                }
                if (sv.status === "completed" || sv.status === "failed" || sv.status === "cancelled" || sv.status === "waiting_approval") {
                  reachedTerminal = true;
                  sawTerminalInBatch = true;
                }
              }
              if (typeof ev.seq === "number" && ev.seq > curAfterSeq) {
                curAfterSeq = ev.seq;
                if (durableTaskMetaRef.current[runId]) {
                  durableTaskMetaRef.current[runId].lastAckSeq = curAfterSeq;
                }
              }
              if (ev.type === "CUSTOM" && ev.name === "gyra:steer_applied" && ev.value && typeof ev.value === "object") {
                const sv = ev.value as { steerIds?: string[] };
                const appliedIds = Array.isArray(sv.steerIds) ? sv.steerIds.map(String) : [];
                if (appliedIds.length > 0) {
                  setQueuedPromptsByConv((prev) => {
                    const list = prev[convId];
                    if (!list || list.length === 0) return prev;
                    return {
                      ...prev,
                      [convId]: list.filter((q) => !appliedIds.includes(q.id)),
                    };
                  });
                }
              }
              if (ev.type === "RUN_FINISHED" || ev.type === "RUN_ERROR") {
                reachedTerminal = true;
                sawTerminalInBatch = true;
              }
              applyWorkspaceSideEffectEvent(ev, convId, projectSlug);
            }

            const sawCleanFinish = batch.some(
              (ev) => ev.type === "RUN_FINISHED" && !ev.pausedForApproval,
            );

            setRuns((prev) => {
              const next = prev.map((r) => {
                if (r.id !== runId) return r;
                let updated = r;
                for (const ev of batch) {
                  updated = applyAgUiEventToRun(updated, ev, projectSlug);
                }
                return updated;
              });
              scheduleConversationSync(next, immediateSync || sawTerminalInBatch);
              return next;
            });
            void sawCleanFinish;
          };

          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const { events, remainder } = parseAgUiSseEvents(buffer);
              buffer = remainder;
              if (events.length === 0) continue;
              queuedEvents.push(...events);
              const hasUrgent = events.some(
                (e) =>
                  e.type === "RUN_FINISHED" ||
                  e.type === "RUN_ERROR" ||
                  e.type === "TOOL_CALL_START" ||
                  e.type === "TOOL_CALL_RESULT" ||
                  (e.type === "CUSTOM" &&
                    (e.name === "gyra:task_accepted" ||
                      e.name === "gyra:task_snapshot" ||
                      e.name === "gyra:steer_applied")),
              );
              if (hasUrgent) {
                flushBatch(true);
              } else if (rafHandle === null && coalesceTimer === null) {
                const elapsed = performance.now() - lastFlushEpoch;
                if (elapsed >= 34) {
                  rafHandle = window.requestAnimationFrame(() => flushBatch(false));
                } else {
                  coalesceTimer = window.setTimeout(() => {
                    coalesceTimer = null;
                    rafHandle = window.requestAnimationFrame(() => flushBatch(false));
                  }, Math.max(8, 34 - elapsed));
                }
              }
            }
            flushBatch(true);
          } catch {
            flushBatch(true);
            // Stream dropped mid-flight — outer reconnect loop resumes cleanly from `curAfterSeq`!
          }

          // If SSE ended cleanly without RUN_FINISHED/RUN_ERROR, verify authoritative task status before retrying
          if (!reachedTerminal && curTaskId && !detachSignal.aborted && !durableTaskMetaRef.current[runId]?.stopped) {
            try {
              const checkRes = await fetch(
                `/api/coding/live/agent?taskId=${encodeURIComponent(curTaskId)}`,
                { headers: workspaceClientHeaders(), cache: "no-store" },
              );
              if (checkRes.ok) {
                const checkData = (await checkRes.json()) as {
                  task?: { status?: string; lastSeq?: number; snapshot?: AgentRun | null };
                };
                const st = checkData.task?.status;
                if (st === "completed" || st === "failed" || st === "cancelled" || st === "waiting_approval") {
                  reachedTerminal = true;
                  if (checkData.task?.snapshot) {
                    const snap = checkData.task.snapshot;
                    const finalSeq = checkData.task.lastSeq ?? curAfterSeq;
                    setRuns((prev) => {
                      const next = prev.map((r) =>
                        r.id === runId
                          ? mergePreservedRunSnapshot(r, snap, {
                              taskId: curTaskId,
                              lastAckSeq: finalSeq,
                              connectionState: "live",
                            })
                          : r,
                      );
                      scheduleConversationSync(next, true);
                      return next;
                    });
                  }
                }
              }
            } catch {
              // continue reconnect backoff
            }
          }
        }
      } finally {
        if (curTaskId) {
          attachedTaskIdsRef.current.delete(curTaskId);
        }
      }
    },
    [applyWorkspaceSideEffectEvent, notify, redirectToMainLogin, syncConversationRuns],
  );
  runDurableStreamLoopRef.current = runDurableStreamLoop;

  // Reconcile durable background tasks when entering the chat dash, switching threads, or waking from offline/background
  const reconcileDurableConversationTasks = useCallback(
    async (convId: string, projectSlug: string) => {
      if (!convId || !projectSlug) return;
      if (provisioningConvIdsRef.current.has(convId)) return;
      try {
        const res = await fetch(
          `/api/coding/live/agent?conversationId=${encodeURIComponent(convId)}&project=${encodeURIComponent(projectSlug)}&limit=10`,
          { headers: workspaceClientHeaders(), cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          tasks?: Array<{
            id: string;
            clientRequestId: string;
            status: "queued" | "running" | "waiting_approval" | "completed" | "failed" | "cancelled";
            lastSeq: number;
            snapshot: AgentRun | null;
          }>;
        };
        if (!data.ok || !Array.isArray(data.tasks) || data.tasks.length === 0) return;

        let taskToAttach: {
          runId: string;
          taskId: string;
          clientRequestId: string;
          afterSeq: number;
        } | null = null;

        setRuns((prev) => {
          let changed = false;
          const next = [...prev];
          for (const dt of data.tasks ?? []) {
            if (!dt.snapshot) continue;
            if (
              reversedRunIdsRef.current.has(dt.id) ||
              (dt.clientRequestId && reversedRunIdsRef.current.has(dt.clientRequestId))
            ) {
              continue;
            }
            const existingIdx = next.findIndex(
              (r) =>
                r.taskId === dt.id ||
                r.id === dt.id ||
                (dt.clientRequestId && r.clientRequestId === dt.clientRequestId),
            );
            const isActiveOnServer = dt.status === "running" || dt.status === "queued";
            if (existingIdx >= 0) {
              const local = next[existingIdx];
              const localSeq = local.lastAckSeq ?? 0;
              if (dt.lastSeq > localSeq || (local.status === "running" && !isActiveOnServer)) {
                next[existingIdx] = mergePreservedRunSnapshot(local, dt.snapshot, {
                  taskId: dt.id,
                  lastAckSeq: dt.lastSeq,
                  connectionState: isActiveOnServer ? "catching_up" : "live",
                });
                changed = true;
              }
              if (isActiveOnServer && !attachedTaskIdsRef.current.has(dt.id) && !taskToAttach) {
                taskToAttach = {
                  runId: local.id,
                  taskId: dt.id,
                  clientRequestId: dt.clientRequestId || local.clientRequestId || dt.id,
                  afterSeq: Math.max(localSeq, dt.lastSeq),
                };
              }
            } else if (isActiveOnServer) {
              const restoredRun: AgentRun = {
                ...dt.snapshot,
                id: dt.id,
                taskId: dt.id,
                clientRequestId: dt.clientRequestId,
                lastAckSeq: dt.lastSeq,
                connectionState: "catching_up",
              };
              next.unshift(restoredRun);
              changed = true;
              if (!attachedTaskIdsRef.current.has(dt.id) && !taskToAttach) {
                taskToAttach = {
                  runId: dt.id,
                  taskId: dt.id,
                  clientRequestId: dt.clientRequestId || dt.id,
                  afterSeq: dt.lastSeq,
                };
              }
            }
          }
          if (changed) {
            syncConversationRuns(convId, next);
            return next;
          }
          return prev;
        });

        if (taskToAttach) {
          const t = taskToAttach as {
            runId: string;
            taskId: string;
            clientRequestId: string;
            afterSeq: number;
          };
          abortControllerRef.current?.abort();
          const detachController = new AbortController();
          abortControllerRef.current = detachController;
          durableTaskMetaRef.current[t.runId] = {
            taskId: t.taskId,
            clientRequestId: t.clientRequestId,
            lastAckSeq: t.afterSeq,
            convId,
            projectSlug,
            stopped: false,
          };
          void runDurableStreamLoop({
            runId: t.runId,
            convId,
            projectSlug,
            clientRequestId: t.clientRequestId,
            initialTaskId: t.taskId,
            initialAfterSeq: t.afterSeq,
            includeSnapshotFirst: t.afterSeq === 0,
            detachSignal: detachController.signal,
          });
        }
      } catch {
        // offline or transient failure — will retry automatically on window.online
      }
    },
    [runDurableStreamLoop, syncConversationRuns],
  );

  // Strict one-by-one FIFO queue auto-dispatcher:
  // Whenever the active run completes cleanly (not stopped, not errored, not awaiting plan/Q&A),
  // pop ONLY the first queued prompt (preserving any attached image/video paths) and run it next.
  useEffect(() => {
    if (authPhase !== "authenticated" || workspaceBooting || !activeConversationId) return;
    if (questionFlow) return;
    const anyRunning = runs.some((r) => r.status === "running");
    if (anyRunning) {
      queueDrainInFlightRef.current = false;
      return;
    }
    const latestRun = runs[0];
    if (!latestRun || latestRun.status !== "completed") return;
    if (latestRun.executionPhase === "waiting_approval") return;
    if (durableTaskMetaRef.current[latestRun.id]?.stopped) return;
    if (lastAutoDrainedRunIdRef.current === latestRun.id) return;
    if (queueDrainInFlightRef.current) return;

    const convQueue = queuedPromptsByConv[activeConversationId] ?? [];
    const nextQueued = convQueue.find((q) => q.status === "queued");
    if (!nextQueued) return;

    lastAutoDrainedRunIdRef.current = latestRun.id;
    queueDrainInFlightRef.current = true;
    const targetConvId = activeConversationId;

    const timer = window.setTimeout(() => {
      const latestList = queuedPromptsByConvRef.current[targetConvId] ?? [];
      const stillQueued = latestList.find((q) => q.id === nextQueued.id && q.status === "queued");
      if (!stillQueued) {
        queueDrainInFlightRef.current = false;
        return;
      }
      setQueuedPromptsByConv((prev) => ({
        ...prev,
        [targetConvId]: (prev[targetConvId] ?? []).filter((q) => q.id !== stillQueued.id),
      }));
      handleSubmitPromptRef.current?.(stillQueued.text, stillQueued.mode, undefined, {
        bypassQueue: true,
      });
      window.setTimeout(() => {
        queueDrainInFlightRef.current = false;
      }, 400);
    }, 220);

    return () => {
      window.clearTimeout(timer);
      queueDrainInFlightRef.current = false;
    };
  }, [activeConversationId, authPhase, questionFlow, queuedPromptsByConv, runs, workspaceBooting]);

  // Auto-reconcile active durable tasks whenever the conversation changes, network comes online, or tab returns to foreground
  useEffect(() => {
    if (
      authPhase !== "authenticated" ||
      workspaceBooting ||
      !threadsHydratedRef.current ||
      !activeConversationId ||
      !activeProject?.slug
    ) {
      return;
    }
    void reconcileDurableConversationTasks(activeConversationId, activeProject.slug);
    const onResume = () => {
      if (document.visibilityState === "hidden") return;
      void reconcileDurableConversationTasks(activeConversationId, activeProject.slug);
    };
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("online", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [activeConversationId, activeProject?.slug, authPhase, reconcileDurableConversationTasks, workspaceBooting]);

  const handleApprovePlan = useCallback(
    (runId: string, approvedSteps?: string[]) => {
      const target = runs.find((r) => r.id === runId);
      if (target) {
        const stepLines =
          approvedSteps && approvedSteps.length > 0
            ? `\nApproved steps:\n${approvedSteps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
            : "";
        handleSubmitPrompt(
          `Proceed with the approved plan for: ${target.prompt}${stepLines}`,
          "build",
        );
      }
    },
    [handleSubmitPrompt, runs],
  );

  const handleStopRun = useCallback(
    (runId: string) => {
      const targetRun = runs.find((r) => r.id === runId);
      const taskId = durableTaskMetaRef.current[runId]?.taskId ?? targetRun?.taskId;
      if (durableTaskMetaRef.current[runId]) {
        durableTaskMetaRef.current[runId].stopped = true;
      } else {
        durableTaskMetaRef.current[runId] = {
          taskId,
          clientRequestId: targetRun?.clientRequestId ?? runId,
          lastAckSeq: targetRun?.lastAckSeq ?? 0,
          convId: activeConversationId,
          projectSlug: activeProject.slug,
          stopped: true,
        };
      }
      abortControllerRef.current?.abort();
      if (taskId) {
        void fetch(`/api/coding/live/agent?taskId=${encodeURIComponent(taskId)}`, {
          method: "DELETE",
          headers: workspaceClientHeaders(),
        }).catch(() => null);
      }
      setRuns((prev) => {
        const next = prev.map((r) =>
          r.id === runId
            ? applyAgUiEventToRun(r, { type: "RUN_ERROR", cancelled: true, message: "Stopped." }, activeProject.slug)
            : r,
        );
        syncConversationRuns(activeConversationId, next);
        return next;
      });
      // Any unconsumed steering items return cleanly to normal queued state when user stops the run
      setQueuedPromptsByConv((prev) => {
        const list = prev[activeConversationId];
        if (!list || !list.some((q) => q.status === "steering")) return prev;
        return {
          ...prev,
          [activeConversationId]: list.map((q) =>
            q.status === "steering" ? { ...q, status: "queued" as const } : q,
          ),
        };
      });
      notify("Stopped active agent run.");
    },
    [activeConversationId, activeProject.slug, notify, runs, syncConversationRuns],
  );

  const handleRetryRun = useCallback(
    (runId: string) => {
      const target = runs.find((r) => r.id === runId);
      if (!target) return;
      handleSubmitPrompt(target.prompt, target.mode, runId, { bypassQueue: true });
    },
    [handleSubmitPrompt, runs],
  );

  const reversedRunIdsRef = useRef<Set<string>>(new Set());

  const handleReverseRun = useCallback(
    async (runId: string) => {
      const targetIdx = runs.findIndex((r) => r.id === runId);
      if (targetIdx < 0) return;

      const target = runs[targetIdx];
      // `runs` is stored newest-first, so indices 0..targetIdx are this prompt and any subsequent turns
      const runsToRevert = runs.slice(0, targetIdx + 1);
      const survivingRuns = runs.slice(targetIdx + 1);

      // 1. Cancel any running tasks among the reversed runs and mark them so reconnect never resurrects them
      for (const r of runsToRevert) {
        reversedRunIdsRef.current.add(r.id);
        if (r.taskId) reversedRunIdsRef.current.add(r.taskId);
        if (r.clientRequestId) reversedRunIdsRef.current.add(r.clientRequestId);
        const meta = durableTaskMetaRef.current[r.id];
        if (meta) meta.stopped = true;
        if (r.status === "running") {
          abortControllerRef.current?.abort();
        }
        if (r.status === "running" || r.taskId) {
          const tid = r.taskId || meta?.taskId;
          if (tid) {
            void fetch(
              `/api/coding/live/agent?taskId=${encodeURIComponent(tid)}&project=${encodeURIComponent(activeProject.slug)}`,
              { method: "DELETE", headers: workspaceClientHeaders() },
            ).catch(() => {});
          }
        }
      }

      // 2. Remove the prompt + its AI work (and any subsequent turns) from UI & persist immediately
      setRuns(survivingRuns);
      setActiveRunId(survivingRuns[0]?.id ?? "");
      syncConversationRuns(activeConversationId, survivingRuns);

      // 3. Return the reversed prompt text right back into the composer box so the user can edit or discard it
      setComposerExternalInsert({ text: target.prompt, nonce: Date.now() });

      // 4. Restore workspace files on disk & in state to the exact pre-turn snapshot
      let snapshotFiles: Record<string, string> | null = target.preTurnSnapshot?.files ?? null;
      const existingPaths = target.preTurnSnapshot?.existingPaths;

      // Fallback for legacy persisted runs without an explicit preTurnSnapshot:
      // revert files touched by the reversed turns back to their originalContent if available.
      if (!snapshotFiles && activeBucket?.files) {
        const touched = new Set<string>();
        for (const r of runsToRevert) {
          for (const d of r.deliverables ?? []) {
            if (d.path) touched.add(d.path);
          }
          for (const it of r.timelineItems ?? []) {
            if (it.kind === "tool" && it.toolCategory === "edit" && it.targetFile) {
              touched.add(it.targetFile);
            }
          }
        }
        if (touched.size > 0) {
          snapshotFiles = {};
          for (const fp of touched) {
            const wf = activeBucket.files[fp];
            if (wf && !wf.isBinary && typeof wf.originalContent === "string") {
              snapshotFiles[fp] = wf.originalContent;
            }
          }
        }
      }

      if (snapshotFiles && (Object.keys(snapshotFiles).length > 0 || (existingPaths && existingPaths.length > 0))) {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              action: "restore_snapshot",
              project: activeProject.slug,
              snapshotFiles,
              existingPaths,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              ok?: boolean;
              restoredCount?: number;
              deletedCount?: number;
              files?: Record<string, VpsFileRecord>;
              directories?: string[];
              gitStatus?: Record<string, "M" | "A" | "U" | "D">;
            };
            if (data.files) {
              const mapped = mapVpsFilesToWorkspaceFiles(data.files);
              setProjectBuckets((prev) => {
                const bucket = prev[activeProjectId];
                if (!bucket) return prev;
                const nextActiveFile = mapped[bucket.activeFilePath]
                  ? bucket.activeFilePath
                  : Object.keys(mapped)[0] ?? "";
                return {
                  ...prev,
                  [activeProjectId]: {
                    ...bucket,
                    files: mapped,
                    directories: data.directories ?? bucket.directories,
                    gitStatus: data.gitStatus ?? bucket.gitStatus,
                    activeFilePath: nextActiveFile,
                  },
                };
              });
            }
            const changedSummary =
              (data.restoredCount || 0) + (data.deletedCount || 0) > 0
                ? ` (${data.restoredCount ?? 0} restored, ${data.deletedCount ?? 0} removed)`
                : "";
            notify(`Reversed prompt & reverted workspace${changedSummary}.`);
            return;
          }
        } catch {
          // fall through to clean local notice
        }
      }

      notify("Reversed prompt — removed turn and restored prompt to input.");
    },
    [
      activeBucket?.files,
      activeConversationId,
      activeProject.slug,
      activeProjectId,
      notify,
      runs,
      syncConversationRuns,
    ],
  );

  // Google AI Studio-style codebase-aware post-work suggestions (generated by the active AI model)
  const fetchAiSuggestions = useCallback(
    async (opts?: { forceRefresh?: boolean; runOverride?: AgentRun | null }) => {
      const slug = activeProject?.slug;
      if (!slug || authPhase !== "authenticated") return;
      const latestRun = opts?.runOverride !== undefined ? opts.runOverride : runs[0] ?? null;
      if (latestRun?.status === "running") return;

      const cacheKey = `${slug}:${activeConversationId}:${latestRun?.id ?? "idle"}:${latestRun?.status ?? "none"}`;
      if (!opts?.forceRefresh && lastSuggestedKeyRef.current === cacheKey && aiSuggestions.length > 0) {
        return;
      }

      // If this completed run already has persisted AI suggestions and user didn't click Refresh, reuse immediately!
      if (
        !opts?.forceRefresh &&
        latestRun?.smartSuggestions &&
        latestRun.smartSuggestions.length > 0 &&
        latestRun.smartSuggestions.some((s) => s.source === "ai")
      ) {
        lastSuggestedKeyRef.current = cacheKey;
        setAiSuggestions(latestRun.smartSuggestions);
        setAiSuggestionsSource("ai");
        setAiSuggestionsDismissed(false);
        return;
      }

      suggestionsAbortRef.current?.abort();
      const ctrl = new AbortController();
      suggestionsAbortRef.current = ctrl;
      setAiSuggestionsLoading(true);
      setAiSuggestionsDismissed(false);

      try {
        const currentModel = models.find((m) => m.id === activeModelId) ?? models[0];
        const filesTouched = latestRun
          ? Array.from(
              new Set([
                ...(latestRun.deliverables ?? []).map((d) => d.path || d.label).filter(Boolean),
                ...(latestRun.timelineItems ?? [])
                  .filter((it) => it.kind === "tool" && it.toolCategory === "edit" && it.targetFile)
                  .map((it) => (it.kind === "tool" ? it.targetFile! : "")),
              ]),
            ).slice(0, 14)
          : [];

        const res = await fetch("/api/coding/live/suggestions", {
          method: "POST",
          headers: resolveLiveProviderHeaders(currentModel),
          signal: ctrl.signal,
          body: JSON.stringify({
            project: slug,
            conversationId: activeConversationId,
            runId: latestRun?.id,
            modelId: currentModel?.modelId,
            lastPrompt: latestRun?.prompt,
            lastSummary: latestRun?.summary?.slice(0, 600),
            filesTouched,
            forceRefresh: Boolean(opts?.forceRefresh),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          suggestions?: AgentSmartSuggestion[];
          source?: "ai" | "workspace_analysis";
        };
        if (ctrl.signal.aborted) return;
        if (data.ok && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          lastSuggestedKeyRef.current = cacheKey;
          setAiSuggestions(data.suggestions);
          setAiSuggestionsSource(data.source === "ai" ? "ai" : "workspace_analysis");
          // Persist AI suggestions on the completed run so reloads preserve them cleanly
          if (latestRun && latestRun.status === "completed") {
            const targetRunId = latestRun.id;
            const convId = activeConversationId;
            setRuns((prev) => {
              const next = prev.map((r) =>
                r.id === targetRunId ? { ...r, smartSuggestions: data.suggestions } : r,
              );
              syncConversationRuns(convId, next);
              return next;
            });
          }
        }
      } catch {
        // non-fatal; keep existing suggestions if aborted/offline
      } finally {
        if (!ctrl.signal.aborted) {
          setAiSuggestionsLoading(false);
        }
      }
    },
    [
      activeConversationId,
      activeModelId,
      activeProject?.slug,
      aiSuggestions.length,
      authPhase,
      models,
      runs,
      syncConversationRuns,
    ],
  );

  // Trigger AI codebase-aware suggestions after a run completes or when loading an idle workspace
  const latestRunId = runs[0]?.id ?? "";
  const latestRunStatus = runs[0]?.status ?? "idle";
  useEffect(() => {
    if (authPhase !== "authenticated" || workspaceBooting) return;
    if (latestRunStatus === "running" || latestRunStatus === "waiting_approval") return;
    // Don't distract with suggestions on a failed/paused run where the user should click Continue
    if (latestRunStatus === "error") return;
    const timer = window.setTimeout(() => {
      void fetchAiSuggestions();
    }, 280);
    return () => window.clearTimeout(timer);
  }, [activeConversationId, activeProject?.slug, authPhase, fetchAiSuggestions, latestRunId, latestRunStatus, workspaceBooting]);

  const handleSaveFile = useCallback(
    (path: string, content: string) => {
      setProjectBuckets((prev) =>
        updateIsolatedProjectFile(prev, activeProjectId, path, content),
      );
      if (saveDebounceRef.current[path]) {
        window.clearTimeout(saveDebounceRef.current[path]);
      }
      void persistFileToVps(activeProject.slug, path, content).then(() => {
        notify(`Saved ${path}`);
      });
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps],
  );

  const handleDuplicatePath = useCallback(
    (sourcePath: string) => {
      const slug = activeProject.slug;
      void (async () => {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              action: "duplicate_path",
              project: slug,
              conversationId: activeConversationId || undefined,
              path: sourcePath,
            }),
          });
          if (!res.ok) {
            const err = (await res.json().catch(() => ({}))) as { error?: string };
            notify(err.error || "Failed to duplicate item");
            return;
          }
          const data = (await res.json()) as {
            destPath?: string;
            files?: Record<string, VpsFileRecord>;
            directories?: string[];
            gitStatus?: Record<string, "M" | "A" | "U" | "D">;
          };
          if (data.files) {
            const mapped = mapVpsFilesToWorkspaceFiles(data.files);
            setProjectBuckets((prev) => {
              const b = prev[activeProjectId];
              if (!b) return prev;
              const openNext =
                data.destPath && mapped[data.destPath]
                  ? Array.from(new Set([...(b.openTabs ?? []), data.destPath]))
                  : b.openTabs;
              return {
                ...prev,
                [activeProjectId]: {
                  ...b,
                  files: mapped,
                  directories: data.directories ?? b.directories,
                  gitStatus: data.gitStatus ?? b.gitStatus,
                  openTabs: openNext,
                  activeFilePath:
                    data.destPath && mapped[data.destPath] ? data.destPath : b.activeFilePath,
                },
              };
            });
          }
          notify(`Duplicated to ${data.destPath || "copy"}`);
        } catch {
          notify("Failed to duplicate item");
        }
      })();
    },
    [activeConversationId, activeProject.slug, activeProjectId, notify],
  );

  const handleRestartSandboxReal = useCallback(() => {
    const slug = activeProject.slug;
    notify(`Restarting sandbox ${slug}…`);
    void (async () => {
      try {
        const res = await fetch("/api/coding/live/workspace", {
          method: "POST",
          headers: workspaceClientHeaders(),
          body: JSON.stringify({
            action: "restart_sandbox",
            project: slug,
            conversationId: activeConversationId || undefined,
          }),
        });
        if (res.ok) {
          notify(`Sandbox ${slug} restarted`);
        } else {
          notify(`Sandbox restart returned HTTP ${res.status}`);
        }
      } catch {
        notify("Failed to reach sandbox runtime");
      }
    })();
  }, [activeConversationId, activeProject.slug, notify]);

  const handleUpdateFile = useCallback(
    (path: string, content: string) => {
      setProjectBuckets((prev) =>
        updateIsolatedProjectFile(prev, activeProjectId, path, content),
      );
      if (!settings.autoSaveEditor) return;
      if (saveDebounceRef.current[path]) {
        window.clearTimeout(saveDebounceRef.current[path]);
      }
      const slug = activeProject.slug;
      saveDebounceRef.current[path] = window.setTimeout(() => {
        void persistFileToVps(slug, path, content);
      }, 450);
    },
    [activeProject.slug, activeProjectId, persistFileToVps, settings.autoSaveEditor],
  );

  const handleCreateFile = useCallback(
    (rawPath: string) => {
      const clean = rawPath.replace(/^\/+/, "");
      if (!clean) return;
      const lang = detectFileLanguage(clean);
      const initialContent = `// Created in ${projectRootFolder}/\n`;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        const nextFiles: Record<string, WorkspaceFile> = {
          ...bucket.files,
          [clean]: {
            path: clean,
            language: lang,
            originalContent: "",
            content: initialContent,
          },
        };
        const nextTabs = Array.from(new Set([...(bucket.openTabs ?? []), clean]));
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: nextFiles,
            openTabs: nextTabs,
            activeFilePath: clean,
          },
        };
      });
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProjectId ? { ...p, fileCount: p.fileCount + 1 } : p,
        ),
      );
      setActiveTab("code");
      void persistFileToVps(activeProject.slug, clean, initialContent);
      notify(`Created ${clean}`);
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps, projectRootFolder],
  );

  const handleCreateFolder = useCallback(
    (rawDirPath: string) => {
      const clean = rawDirPath.replace(/^\/+|\/+$/g, "");
      if (!clean) return;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            directories: Array.from(new Set([...(bucket.directories ?? []), clean])).sort(),
          },
        };
      });
      void fetch("/api/coding/live/workspace", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          action: "create_directory",
          project: activeProject.slug,
          conversationId: activeConversationId,
          path: clean,
        }),
      }).catch(() => null);
      notify(`Created folder ${clean}/`);
    },
    [activeConversationId, activeProject.slug, activeProjectId, notify],
  );

  const handleRenamePath = useCallback(
    (oldPath: string, newPath: string) => {
      const cleanOld = oldPath.replace(/^\/+|\/+$/g, "");
      const cleanNew = newPath.replace(/^\/+|\/+$/g, "");
      if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
      void (async () => {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              action: "move_file",
              project: activeProject.slug,
              conversationId: activeConversationId,
              path: cleanOld,
              newPath: cleanNew,
            }),
          });
          if (res.ok) {
            await hydrateProjectFilesOnly(activeProject.slug, activeConversationId);
            notify(`Moved ${cleanOld} → ${cleanNew}`);
          } else {
            const err = (await res.json().catch(() => ({}))) as { error?: string };
            notify(err.error || "Move failed");
          }
        } catch {
          notify("Could not rename path");
        }
      })();
    },
    [activeConversationId, activeProject.slug, hydrateProjectFilesOnly, notify],
  );

  const handleDeletePath = useCallback(
    (targetPath: string) => {
      const clean = targetPath.replace(/^\/+|\/+$/g, "");
      if (!clean) return;
      void (async () => {
        try {
          const res = await fetch("/api/coding/live/workspace", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              action: "delete_file",
              project: activeProject.slug,
              conversationId: activeConversationId,
              path: clean,
            }),
          });
          if (res.ok) {
            await hydrateProjectFilesOnly(activeProject.slug, activeConversationId);
            notify(`Deleted ${clean}`);
          }
        } catch {
          notify("Could not delete path");
        }
      })();
    },
    [activeConversationId, activeProject.slug, hydrateProjectFilesOnly, notify],
  );

  const handleRevertFile = useCallback(
    (path: string) => {
      let restoredContent: string | null = null;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        const existing = bucket?.files[path];
        if (!bucket || !existing) return prev;
        restoredContent = existing.originalContent;
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: {
              ...bucket.files,
              [path]: { ...existing, content: existing.originalContent },
            },
          },
        };
      });
      if (restoredContent !== null) {
        void persistFileToVps(activeProject.slug, path, restoredContent);
      }
      setAppliedDiffIds((prev) => {
        const next = { ...prev };
        for (const run of runs) {
          for (const d of run.diffSuggestions) {
            if (d.filePath === path) delete next[d.id];
          }
        }
        return next;
      });
      notify(`Reverted ${path}`);
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps, runs],
  );

  const handleApplyDiffSuggestion = useCallback(
    (suggestion: DiffSuggestion) => {
      const newCpId = `cp-${Date.now()}`;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        const existing = bucket.files[suggestion.filePath];
        if (existing && !(suggestion.id in diffPreviousContentRef.current)) {
          diffPreviousContentRef.current[suggestion.id] = existing.content;
        }
        const updatedFiles = applyDiffSuggestion(bucket.files, suggestion);
        const updatedTarget = updatedFiles[suggestion.filePath];
        if (updatedTarget) {
          void persistFileToVps(activeProject.slug, suggestion.filePath, updatedTarget.content);
        }
        const snapshot = Object.fromEntries(
          Object.entries(updatedFiles).map(([k, v]) => [k, v.content]),
        );
        const shortLabel = suggestion.title.split(" ").slice(0, 3).join(" ");
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: updatedFiles,
            activeFilePath: updatedFiles[suggestion.filePath]
              ? suggestion.filePath
              : bucket.activeFilePath,
            checkpoints: [
              ...bucket.checkpoints,
              {
                id: newCpId,
                label: `v${bucket.checkpoints.length + 1} ${shortLabel}`,
                timestamp: new Date().toTimeString().slice(0, 5),
                note: `Applied diff to ${suggestion.filePath}`,
                filesSnapshot: snapshot,
              },
            ],
            activeCheckpointId: newCpId,
          },
        };
      });
      setAppliedDiffIds((prev) => ({ ...prev, [suggestion.id]: true }));
      notify(`Applied diff to ${suggestion.filePath}`);
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps],
  );

  const handleRevertDiffSuggestion = useCallback(
    (suggestion: DiffSuggestion) => {
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        const existing = bucket?.files[suggestion.filePath];
        if (!bucket || !existing) return prev;
        const previousContent =
          diffPreviousContentRef.current[suggestion.id] ?? existing.originalContent;
        void persistFileToVps(activeProject.slug, suggestion.filePath, previousContent);
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: {
              ...bucket.files,
              [suggestion.filePath]: { ...existing, content: previousContent },
            },
          },
        };
      });
      delete diffPreviousContentRef.current[suggestion.id];
      setAppliedDiffIds((prev) => {
        const next = { ...prev };
        delete next[suggestion.id];
        return next;
      });
      notify(`Reverted diff on ${suggestion.filePath}`);
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps],
  );

  const handleApplyAllDiffSuggestions = useCallback(
    (suggestions: DiffSuggestion[]) => {
      if (suggestions.length === 0) return;
      const newCpId = `cp-${Date.now()}`;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        for (const s of suggestions) {
          const existing = bucket.files[s.filePath];
          if (existing && !(s.id in diffPreviousContentRef.current)) {
            diffPreviousContentRef.current[s.id] = existing.content;
          }
        }
        const updatedFiles = applyAllDiffSuggestions(bucket.files, suggestions);
        for (const s of suggestions) {
          const updatedTarget = updatedFiles[s.filePath];
          if (updatedTarget) {
            void persistFileToVps(activeProject.slug, s.filePath, updatedTarget.content);
          }
        }
        const snapshot = Object.fromEntries(
          Object.entries(updatedFiles).map(([k, v]) => [k, v.content]),
        );
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: updatedFiles,
            activeFilePath: updatedFiles[suggestions[0].filePath]
              ? suggestions[0].filePath
              : bucket.activeFilePath,
            checkpoints: [
              ...bucket.checkpoints,
              {
                id: newCpId,
                label: `v${bucket.checkpoints.length + 1} Batch (${suggestions.length})`,
                timestamp: new Date().toTimeString().slice(0, 5),
                note: `Applied ${suggestions.length} patches together`,
                filesSnapshot: snapshot,
              },
            ],
            activeCheckpointId: newCpId,
          },
        };
      });
      setAppliedDiffIds((prev) => {
        const next = { ...prev };
        for (const s of suggestions) next[s.id] = true;
        return next;
      });
      notify(`Applied ${suggestions.length} ${suggestions.length === 1 ? "patch" : "patches"}`);
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps],
  );

  const handleRevertAllDiffSuggestions = useCallback(
    (suggestions: DiffSuggestion[]) => {
      if (suggestions.length === 0) return;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        const nextFiles = { ...bucket.files };
        for (const s of suggestions) {
          const existing = nextFiles[s.filePath];
          if (!existing) continue;
          const previousContent =
            diffPreviousContentRef.current[s.id] ?? existing.originalContent;
          nextFiles[s.filePath] = { ...existing, content: previousContent };
          void persistFileToVps(activeProject.slug, s.filePath, previousContent);
        }
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: nextFiles,
          },
        };
      });
      for (const s of suggestions) delete diffPreviousContentRef.current[s.id];
      setAppliedDiffIds((prev) => {
        const next = { ...prev };
        for (const s of suggestions) delete next[s.id];
        return next;
      });
      notify(`Reverted ${suggestions.length} applied patches`);
    },
    [activeProject.slug, activeProjectId, notify, persistFileToVps],
  );

  const handleUploadFiles = useCallback(
    (uploads: Array<{ name: string; content: string }>) => {
      const result = importUploadedFiles(files, uploads);
      if (result.addedPaths.length > 0) {
        setProjectBuckets((prev) => {
          const bucket = prev[activeProjectId];
          if (!bucket) return prev;
          return {
            ...prev,
            [activeProjectId]: {
              ...bucket,
              files: result.files,
              activeFilePath: result.addedPaths[0],
            },
          };
        });
        setProjects((prev) =>
          prev.map((p) =>
            p.id === activeProjectId
              ? { ...p, fileCount: Object.keys(result.files).length }
              : p,
          ),
        );
        for (const p of result.addedPaths) {
          const uploaded = result.files[p];
          if (uploaded) void persistFileToVps(activeProject.slug, p, uploaded.content);
        }
        setActiveTab("code");
      }
      return result.addedPaths;
    },
    [activeProject.slug, activeProjectId, files, persistFileToVps],
  );

  const handleToggleConnector = useCallback(
    (id: string) => {
      setConnectors((prev) => {
        const next = prev.map((c) => {
          if (c.id !== id) return c;
          const nextConnected = !c.connected;
          const isTerminal =
            c.id === "conn-terminal-mcp" ||
            /\b(terminal|shell|ssh|bash|pty)\b/i.test(`${c.name} ${c.description}`);
          if (isTerminal) {
            notify(
              nextConnected
                ? "Terminal MCP connected — live Terminal unlocked"
                : "Terminal MCP disconnected — shell hidden",
            );
          } else {
            notify(nextConnected ? `Connected ${c.name}` : `Disconnected ${c.name}`);
          }
          return { ...c, connected: nextConnected };
        });
        if (!isTerminalMcpConnected(next)) {
          setActiveTab((tab) => (tab === "terminal" ? "code" : tab));
        }
        return next;
      });
    },
    [notify],
  );

  const handleAddCustomMcp = useCallback(
    (name: string, mcpUrl: string) => {
      const monogram = name
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
      setConnectors((prev) => [
        {
          id: `mcp-${Date.now()}`,
          name,
          category: "Developer",
          description: `Custom MCP server at ${mcpUrl}`,
          verified: false,
          interactive: true,
          connected: true,
          accentClass: "bg-sky-600 text-white",
          monogram: monogram || "MC",
          scopes: ["mcp:tools", "mcp:resources"],
          mcpUrl,
        },
        ...prev,
      ]);
      const isTerminal = /\b(terminal|shell|ssh|bash|pty)\b/i.test(`${name} ${mcpUrl}`);
      notify(
        isTerminal
          ? `Connected ${name} — live Terminal unlocked`
          : `Connected custom MCP server "${name}"`,
      );
    },
    [notify],
  );

  const handleAddModel = useCallback(
    (endpoint: ModelEndpoint) => {
      setModels((prev) => [...prev, endpoint]);
      setActiveModelId(endpoint.id);
      notify(`Activated ${endpoint.label} (${endpoint.tierNote})`);
    },
    [notify],
  );

  const handleRemoveModel = useCallback(
    (id: string) => {
      setModels((prev) => prev.filter((m) => m.id !== id));
      setActiveModelId((curr) => (curr === id ? INITIAL_MODEL_ENDPOINTS[0].id : curr));
      notify("Removed custom model endpoint");
    },
    [notify],
  );

  const handleUpdateModelEffort = useCallback((id: string, effort: string) => {
    setModels((prev) =>
      prev.map((m) => (m.id === id ? { ...m, reasoningEffort: effort } : m)),
    );
  }, []);

  const questionFlowStorageKey = activeConversationId || activeProject.slug || "default";

  // Hydrate persisted Q&A box (including selected marks, page index & typed custom answers) across restarts & thread switches
  useEffect(() => {
    const restored = loadQuestionFlowSync(questionFlowStorageKey);
    setQuestionFlow(restored);
  }, [questionFlowStorageKey]);

  const handleUpdateQuestionFlow = useCallback(
    (nextFlow: ActiveQuestionFlow) => {
      setQuestionFlow(nextFlow);
      saveQuestionFlowSync(questionFlowStorageKey, nextFlow);
    },
    [questionFlowStorageKey],
  );

  const handleSubmitQuestionFlow = useCallback(
    (finalFlow: ActiveQuestionFlow) => {
      setQuestionFlow(null);
      saveQuestionFlowSync(questionFlowStorageKey, null);
      const summary = formatQuestionFlowSummary(finalFlow);
      if (!summary) return;
      handleSubmitPrompt(`Proceed with these choices:\n${summary}`, "build");
    },
    [handleSubmitPrompt, questionFlowStorageKey],
  );

  const handleAnswerQuestion = useCallback(
    (answerText: string) => {
      if (!questionFlow) return;
      const result = advanceQuestionFlow(questionFlow, answerText);
      if (result.finished) {
        setQuestionFlow(null);
        saveQuestionFlowSync(questionFlowStorageKey, null);
        const answerSummary = Object.values(result.answers)
          .map((v) => (Array.isArray(v) ? v.join(", ") : v))
          .join(" · ");
        handleSubmitPrompt(
          `Build according to these choices: ${answerSummary}`,
          "build",
        );
      } else {
        setQuestionFlow(result.nextFlow);
        saveQuestionFlowSync(questionFlowStorageKey, result.nextFlow);
      }
    },
    [handleSubmitPrompt, questionFlow, questionFlowStorageKey],
  );

  const handleChangeQuestionPage = useCallback(
    (nextIdx: number) => {
      setQuestionFlow((prev) => {
        if (!prev) return null;
        const clamped = Math.max(0, Math.min(prev.questions.length - 1, nextIdx));
        const next = { ...prev, currentIndex: clamped };
        saveQuestionFlowSync(questionFlowStorageKey, next);
        return next;
      });
    },
    [questionFlowStorageKey],
  );

  const handleDismissQuestionFlow = useCallback(() => {
    setQuestionFlow(null);
    saveQuestionFlowSync(questionFlowStorageKey, null);
  }, [questionFlowStorageKey]);

  const handleTriggerQuestionFlow = useCallback(() => {
    setQuestionFlow(INITIAL_QUESTION_FLOW);
    saveQuestionFlowSync(questionFlowStorageKey, INITIAL_QUESTION_FLOW);
  }, [questionFlowStorageKey]);

  const handleRestoreCheckpoint = useCallback(
    (checkpointId: string) => {
      // Real Git-tree checkpoint IDs (`cp-<ts>-<hex>`) use the safe selective restore API
      // that preserves binary files, >260KB files, and unrelated user edits!
      if (/^cp-\d+-[a-f0-9]+$/i.test(checkpointId)) {
        void (async () => {
          try {
            const res = await fetch("/api/coding/live/checkpoints", {
              method: "POST",
              headers: workspaceClientHeaders(),
              body: JSON.stringify({
                project: activeProject.slug,
                action: "restore",
                checkpointId,
                preserveUnrelatedUserEdits: true,
                conversationId: activeConversationId,
              }),
            });
            const data = (await res.json()) as {
              ok?: boolean;
              error?: string;
              result?: {
                restoredFiles?: string[];
                removedFiles?: string[];
                preservedUserFiles?: string[];
              };
            };
            if (!res.ok || !data.ok) {
              notify(data.error || "Failed to restore checkpoint.");
              return;
            }
            await hydrateProjectFilesOnly(activeProject.slug, activeConversationId);
            const rCount = data.result?.restoredFiles?.length ?? 0;
            const dCount = data.result?.removedFiles?.length ?? 0;
            const pCount = data.result?.preservedUserFiles?.length ?? 0;
            notify(
              `Restored ${rCount} file(s)${dCount ? `, removed ${dCount}` : ""}${
                pCount ? ` (${pCount} unrelated edit(s) preserved)` : ""
              }.`,
            );
          } catch (err) {
            notify(err instanceof Error ? err.message : "Checkpoint restore failed.");
          }
        })();
        return;
      }

      const cp = checkpoints.find((c) => c.id === checkpointId);
      if (!cp) return;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        const nextFiles: Record<string, WorkspaceFile> = {};
        for (const [path, file] of Object.entries(bucket.files)) {
          const snapContent = cp.filesSnapshot[path];
          if (snapContent !== undefined) {
            nextFiles[path] = { ...file, content: snapContent };
            void persistFileToVps(activeProject.slug, path, snapContent);
          } else {
            nextFiles[path] = file;
          }
        }
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: nextFiles,
            activeCheckpointId: checkpointId,
          },
        };
      });
      if (checkpointId.endsWith("cp-v1") || checkpointId === "cp-v1") {
        setAppliedDiffIds({});
      }
      notify(`Restored ${activeProject.slug} to ${cp.label}`);
    },
    [activeConversationId, activeProject.slug, activeProjectId, checkpoints, hydrateProjectFilesOnly, notify, persistFileToVps],
  );

  const handleSaveCrawledFile = useCallback(
    (path: string, content: string) => {
      const clean = path.replace(/^\/+/, "");
      if (!clean) return;
      setProjectBuckets((prev) => {
        const bucket = prev[activeProjectId];
        if (!bucket) return prev;
        return {
          ...prev,
          [activeProjectId]: {
            ...bucket,
            files: {
              ...bucket.files,
              [clean]: {
                path: clean,
                language: detectFileLanguage(clean),
                originalContent: "",
                content,
              },
            },
            activeFilePath: clean,
          },
        };
      });
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProjectId ? { ...p, fileCount: p.fileCount + 1 } : p,
        ),
      );
      void persistFileToVps(activeProject.slug, clean, content);
      setActiveTab("code");
    },
    [activeProject.slug, activeProjectId, persistFileToVps],
  );

  const handleSignOutGyra = useCallback(async () => {
    setWorkspaceUserAuthToken(null);
    if (isSupabaseConfigured) {
      await supabase.auth.signOut().catch(() => null);
    }
    router.replace("/login?redirect=%2Fcoding");
  }, [router]);

  const sharedProps = {
    gyraAccount,
    onGoToMainDashboard: () => router.push("/dashboard"),
    onSignOutGyra: isSupabaseConfigured ? () => void handleSignOutGyra() : undefined,
    surface,
    onChangeSurface: setSurface,
    projects,
    conversationProjects,
    activeProject,
    projectRootFolder,
    onSelectProject: handleSelectProject,
    onCreateIsolatedProject: handleCreateIsolatedProject,
    onAddProjectToConversation: handleAddProjectToConversation,
    conversations,
    activeConversationId,
    onSelectConversation: handleSelectConversation,
    onNewConversation: handleNewConversation,
    files,
    directories,
    gitStatus,
    openTabs,
    onCloseTab: handleCloseTab,
    activeFilePath,
    onSelectFile: handleSelectFile,
    onUpdateFile: handleUpdateFile,
    onSaveFile: handleSaveFile,
    onCreateFile: handleCreateFile,
    onCreateFolder: handleCreateFolder,
    onRenamePath: handleRenamePath,
    onDuplicatePath: handleDuplicatePath,
    onDeletePath: handleDeletePath,
    onSaveCrawledFile: handleSaveCrawledFile,
    onRevertFile: handleRevertFile,
    onUploadFiles: handleUploadFiles,
    onRefreshWorkspace: () => {
      void hydrateVpsWorkspace(activeProject.slug);
    },
    activeTab,
    onChangeTab: setActiveTab,
    runs,
    activeRunId,
    onSelectRun: setActiveRunId,
    onSubmitPrompt: (p: string, m: ExecutionMode) => handleSubmitPrompt(p, m),
    aiSuggestions,
    aiSuggestionsLoading,
    aiSuggestionsSource,
    aiSuggestionsDismissed,
    onRefreshAiSuggestions: () => void fetchAiSuggestions({ forceRefresh: true }),
    onDismissAiSuggestions: () => setAiSuggestionsDismissed(true),
    queuedPrompts: queuedPromptsByConv[activeConversationId] ?? [],
    onEditQueuedPrompt: handleEditQueuedPrompt,
    onDeleteQueuedPrompt: (id: string) => void handleDeleteQueuedPrompt(id),
    onSteerQueuedPrompt: (id: string) => void handleSteerQueuedPrompt(id),
    onRevertSteeringToPrompt: (id: string) => void handleRevertSteeringToPrompt(id),
    composerExternalInsert,
    onRetryRun: handleRetryRun,
    onReverseRun: (runId: string) => {
      void handleReverseRun(runId);
    },
    onApprovePlan: handleApprovePlan,
    onStopRun: handleStopRun,
    appliedDiffIds,
    onApplyDiffSuggestion: handleApplyDiffSuggestion,
    onRevertDiffSuggestion: handleRevertDiffSuggestion,
    onApplyAllDiffSuggestions: handleApplyAllDiffSuggestions,
    onRevertAllDiffSuggestions: handleRevertAllDiffSuggestions,
    browserUrl,
    onNavigateBrowser: setBrowserUrl,
    terminalEntries,
    onRunTerminalCommand: handleRunTerminalCommand,
    onStopTerminalJob: handleStopTerminalJob,
    onClearTerminal: (sessionId?: string) =>
      updateConvTerminal(activeTerminalKey, (prev) =>
        sessionId ? prev.filter((e) => !e.id.includes(`::tab:${sessionId}::`)) : [],
      ),
    onRestartSandbox: handleRestartSandboxReal,
    connectors,
    onToggleConnector: handleToggleConnector,
    onOpenConnectors: (view: "overview" | "browse" = "overview") =>
      setConnectorsModal({ open: true, view }),
    onOpenShip: (tab: ShipModalTab = "git") => setShipModal({ open: true, tab }),
    onOpenSharePreview: () => setShareModalOpen(true),
    models,
    activeModelId,
    onSelectModel: (id: string) => {
      setActiveModelId(id);
      const found = models.find((m) => m.id === id);
      if (found) notify(`Switched model to ${found.label}`);
    },
    onUpdateModelEffort: handleUpdateModelEffort,
    onRemoveModel: handleRemoveModel,
    onOpenModelManager: () => setModelModalOpen(true),
    questionFlow,
    onUpdateQuestionFlow: handleUpdateQuestionFlow,
    onSubmitQuestionFlow: handleSubmitQuestionFlow,
    onAnswerQuestion: handleAnswerQuestion,
    onChangeQuestionPage: handleChangeQuestionPage,
    onDismissQuestionFlow: handleDismissQuestionFlow,
    onTriggerQuestionFlow: handleTriggerQuestionFlow,
    checkpoints,
    activeCheckpointId,
    onRestoreCheckpoint: handleRestoreCheckpoint,
    settings,
    onChangeSettings: (patch: Partial<PrototypeSettingsState>) =>
      setSettings((prev) => ({ ...prev, ...patch })),
    onOpenSettings: () => setSettingsOpen(true),
    onNotify: notify,
  };

  if (authPhase !== "authenticated" || workspaceBooting) {
    return (
      <GyraPreBootScreen
        label={
          authPhase === "unauthenticated"
            ? "Redirecting to Vinsin sign-in…"
            : authPhase === "checking"
              ? "Syncing your Vinsin account…"
              : "Booting your workspace…"
        }
        sublabel={
          authPhase === "unauthenticated"
            ? "Sign in with your Vinsin account to access isolated coding sandboxes and live previews."
            : "Loading isolated project files, saved chat history, and runtime status"
        }
      />
    );
  }

  return (
    <div className="flex h-dvh w-full max-w-[100vw] flex-col overflow-hidden overflow-x-hidden bg-[#0A0B0E] text-white">
      {/* Incoming Shared Workspace Handoff Banner (when opened via emailed handoff link) */}
      {(incomingShare || incomingShareError) && (
        <div
          role="region"
          aria-label="Shared workspace handoff"
          className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-xs ${
            incomingShareError
              ? "border-rose-500/30 bg-rose-950/50 text-rose-200"
              : "border-sky-500/30 bg-[#0D1726] text-sky-100"
          }`}
        >
          {incomingShareError ? (
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span className="truncate">{incomingShareError}</span>
            </div>
          ) : incomingShare ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 flex-1">
              <span className="inline-flex items-center gap-1.5 font-semibold text-sky-300">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {incomingShare.senderName
                    ? `Shared by ${incomingShare.senderName}`
                    : "Shared Developer Workspace"}
                </span>
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10.5px] text-white">
                {incomingShare.projectSlug}
              </span>
              <span className="text-[11px] text-sky-200/80">
                {incomingShare.accessMode === "fork" ? "Clone Handoff" : "Live Access"}
              </span>
              {incomingShare.note && (
                <span className="truncate text-[11.5px] text-zinc-300">
                  — &ldquo;{incomingShare.note}&rdquo;
                </span>
              )}
            </div>
          ) : null}

          <div className="flex shrink-0 items-center gap-1.5">
            {incomingShare && (
              <button
                type="button"
                onClick={() => void handleCloneIncomingShare()}
                disabled={cloningShare}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
              >
                {cloningShare ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitFork className="h-3.5 w-3.5" />
                )}
                <span>{cloningShare ? "Cloning…" : "Clone to My Workspace"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setIncomingShare(null);
                setIncomingShareError(null);
              }}
              aria-label="Dismiss handoff banner"
              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Full-Viewport Production Vinsin Coding Workspace */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ForgeDirection {...sharedProps} />
      </div>

      {/* Unified Settings Modal */}
      <UnifiedSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={sharedProps.onChangeSettings}
        runs={runs}
        conversations={conversations}
        files={files}
        models={models}
        activeModelId={activeModelId}
        onSelectModel={sharedProps.onSelectModel}
        onOpenModelManager={sharedProps.onOpenModelManager}
        connectors={connectors}
        onToggleConnector={handleToggleConnector}
        onOpenConnectors={sharedProps.onOpenConnectors}
        checkpoints={checkpoints}
        activeProject={activeProject}
        projectRootFolder={projectRootFolder}
        appliedDiffIds={appliedDiffIds}
      />

      {/* Connectors & MCP Directory Modal */}
      <ConnectorsModal
        key={`conn-${connectorsModal.view}-${connectorsModal.open}`}
        open={connectorsModal.open}
        initialView={connectorsModal.view}
        dark={settings.theme === "dark"}
        projectSlug={activeProject.slug}
        connectors={connectors}
        connectorDiscovery={settings.connectorDiscovery}
        onToggleDiscovery={(next) =>
          sharedProps.onChangeSettings({ connectorDiscovery: next })
        }
        onToggleConnector={handleToggleConnector}
        onAddCustomMcp={handleAddCustomMcp}
        onNotify={notify}
        onClose={() => setConnectorsModal((prev) => ({ ...prev, open: false }))}
      />

      {/* Push, Deploy & Upload Project Modal */}
      <ShipProjectModal
        key={`ship-${shipModal.tab}-${shipModal.open}`}
        open={shipModal.open}
        initialTab={shipModal.tab}
        dark={settings.theme === "dark"}
        project={activeProject}
        files={files}
        connectors={connectors}
        onUploadFiles={handleUploadFiles}
        onProjectCloned={(clonedSlug) => void hydrateVpsWorkspace(clonedSlug)}
        onOpenConnectors={() => setConnectorsModal({ open: true, view: "overview" })}
        onNotify={notify}
        onClose={() => setShipModal((prev) => ({ ...prev, open: false }))}
      />

      {/* Share Workspace by Email Modal (Developer Handoff) */}
      <ShareWorkspaceModal
        open={shareModalOpen}
        dark={settings.theme === "dark"}
        project={activeProject}
        files={files}
        onNotify={notify}
        onClose={() => setShareModalOpen(false)}
      />

      {/* Bring Your Own Model & Compatible AI Endpoint Modal */}
      <ModelEndpointModal
        open={modelModalOpen}
        dark={settings.theme === "dark"}
        models={models}
        activeModelId={activeModelId}
        onSelectModel={(id) => {
          setActiveModelId(id);
          const found = models.find((m) => m.id === id);
          if (found) notify(`Switched model to ${found.label}`);
        }}
        onAddModel={handleAddModel}
        onRemoveModel={handleRemoveModel}
        onClose={() => setModelModalOpen(false)}
      />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl border border-white/15 bg-[#12151C] px-3.5 py-2.5 text-xs font-medium text-white shadow-xl"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
