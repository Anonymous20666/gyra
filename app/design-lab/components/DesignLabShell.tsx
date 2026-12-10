"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, GitFork, Loader2, Mail, X } from "lucide-react";
import GyraMark from "@/app/components/GyraMark";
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
  type ConnectorItem,
  type ConversationThread,
  type DiffSuggestion,
  type ExecutionMode,
  type IsolatedProjectTemplate,
  type ModelEndpoint,
  type ProjectWorkspaceBucket,
  type PrototypeProject,
  type PrototypeSettingsState,
  type ShipModalTab,
  type StageTab,
  type TerminalEntry,
  type ViewSurface,
  type WorkspaceFile,
} from "../data/prototypeEngine";
import { ForgeDirection } from "../directions/ForgeDirection";
import type { SyncedGyraAccount } from "../directions/directionTypes";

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

  // Strict Main-Project Login Sync: require Gyra authentication whenever Supabase is configured (gyra.ng)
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
          (user.email ? user.email.split("@")[0] : "Gyra Developer");

        let isSuper = false;
        let planLabel = "Free";
        try {
          const subRes = await fetch("/api/v1/subscription/status", {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          if (subRes.ok) {
            const sub = (await subRes.json()) as { isSuperGyra?: boolean; plan?: string };
            isSuper = Boolean(sub?.isSuperGyra);
            planLabel = isSuper ? "SuperGyra" : "Free";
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

        // Sync main Gyra Project (/projects/[id] -> /coding?projectId=<uuid>) + user's main Gyra projects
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
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>(
    initialLive.terminalEntries,
  );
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
  const [models, setModels] = useState<ModelEndpoint[]>(INITIAL_MODEL_ENDPOINTS);
  const [activeModelId, setActiveModelId] = useState<string>(INITIAL_MODEL_ENDPOINTS[0].id);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [questionFlow, setQuestionFlow] = useState<ActiveQuestionFlow | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [settings, setSettings] = useState<PrototypeSettingsState>({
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
  });

  const [appliedDiffIds, setAppliedDiffIds] = useState<Record<string, boolean>>({});
  const diffPreviousContentRef = useRef<Record<string, string>>({});
  const abortControllerRef = useRef<AbortController | null>(null);
  const saveDebounceRef = useRef<Record<string, number>>({});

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

  const hydrateVpsWorkspace = useCallback(
    async (requestedSlug?: string) => {
      try {
        const sessRes = await fetch("/api/coding/live/session", {
          method: "POST",
          headers: workspaceClientHeaders(),
        }).catch(() => null);
        if (sessRes && sessRes.status === 401 && isSupabaseConfigured) {
          redirectToMainLogin();
          return null;
        }

        const query = requestedSlug ? `?project=${encodeURIComponent(requestedSlug)}` : "";
        const res = await fetch(`/api/coding/live/workspace${query}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        });
        if (res.status === 401 && isSupabaseConfigured) {
          redirectToMainLogin();
          return null;
        }
        if (!res.ok) return null;
        const data = (await res.json()) as VpsWorkspaceBootstrap;
        if (!data.ok || !Array.isArray(data.projects) || data.projects.length === 0) return null;

        const mappedFiles = mapVpsFilesToWorkspaceFiles(data.files);
        const fileCount = Object.keys(mappedFiles).length;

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

        // Restore persisted conversation threads & settings for this project
        const threadsRes = await fetch(
          `/api/coding/live/threads?project=${encodeURIComponent(data.activeProjectSlug)}`,
          { headers: workspaceClientHeaders(), cache: "no-store" },
        ).catch(() => null);
        if (threadsRes && threadsRes.ok) {
          const td = (await threadsRes.json()) as {
            conversations?: ConversationThread[] | null;
            settings?: Partial<PrototypeSettingsState> | null;
          };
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
            setConversations(enrichedConvs);
            const targetPid = `vps-${data.activeProjectSlug}`;
            const projConvs = enrichedConvs.filter(
              (c) => c.projectId === targetPid || c.projectIds?.includes(targetPid),
            );
            const firstConv = projConvs[0] ?? enrichedConvs[0];
            if (firstConv) {
              setActiveConversationId(firstConv.id);
              setRuns(firstConv.runs ?? []);
            }
          } else {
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
          }
          if (td.settings && !threadsHydratedRef.current) {
            setSettings((prev) => ({ ...prev, ...td.settings }));
          }
          threadsHydratedRef.current = true;
        }

        return data;
      } catch {
        return null;
      }
    },
    [redirectToMainLogin],
  );

  // Persist conversations & settings automatically once streaming finishes (never serialize mid-stream)
  useEffect(() => {
    if (!threadsHydratedRef.current) return;
    if (runs.some((r) => r.status === "running")) return;

    const timer = window.setTimeout(() => {
      const activeConv = conversations.find((c) => c.id === activeConversationId);
      const targetSlugs = new Set<string>([activeProject.slug]);
      if (activeConv?.projectIds) {
        for (const pid of activeConv.projectIds) {
          const clean = pid.replace(/^vps-/, "");
          if (clean) targetSlugs.add(clean);
        }
      }
      for (const slug of targetSlugs) {
        void fetch("/api/coding/live/threads", {
          method: "POST",
          headers: workspaceClientHeaders(),
          body: JSON.stringify({
            project: slug,
            conversations,
            settings,
          }),
        }).catch(() => null);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [activeConversationId, activeProject.slug, conversations, runs, settings]);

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
        if (proj) void hydrateVpsWorkspace(proj.slug);
      }
      setRuns(target.runs);
      setActiveRunId(target.runs[0]?.id ?? "");
      if (target.unread) {
        setConversations((prev) =>
          prev.map((c) => (c.id === target.id ? { ...c, unread: false } : c)),
        );
      }
    },
    [activeProjectId, conversations, hydrateVpsWorkspace, projects],
  );

  const handleNewConversation = useCallback(
    (projectId?: string) => {
      abortControllerRef.current?.abort();
      const targetProjectId = projectId ?? activeProjectId;
      if (targetProjectId !== activeProjectId) {
        setActiveProjectId(targetProjectId);
        const proj = projects.find((p) => p.id === targetProjectId);
        if (proj) void hydrateVpsWorkspace(proj.slug);
      }
      const created = createNewConversation(targetProjectId);
      setConversations((prev) => [created, ...prev]);
      setActiveConversationId(created.id);
      setRuns([]);
      setActiveRunId("");
      setQuestionFlow(null);
      notify("Started a new conversation");
    },
    [activeProjectId, hydrateVpsWorkspace, notify, projects],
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

  const handleRunTerminalCommand = useCallback(
    (rawCmd: string) => {
      const cmd = rawCmd.trim();
      if (!cmd) return;
      if (cmd === "clear") {
        setTerminalEntries([]);
        return;
      }

      const ts = new Date().toTimeString().slice(0, 8);
      const cmdEntryId = `term-cmd-${Date.now()}`;
      setTerminalEntries((prev) => [
        ...prev,
        { id: cmdEntryId, kind: "cmd", text: `$ ${cmd}`, timestamp: ts },
      ]);

      void (async () => {
        const outEntryId = `term-out-${Date.now()}`;
        try {
          const streamRes = await fetch("/api/coding/live/terminal", {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              project: activeProject.slug,
              command: cmd,
            }),
          });

          if (!streamRes.ok || !streamRes.body) {
            const errJson = (await streamRes.json().catch(() => ({}))) as { error?: string };
            setTerminalEntries((prev) => [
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

          setTerminalEntries((prev) => [
            ...prev,
            {
              id: outEntryId,
              kind: "info",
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
                  text?: string;
                  exitCode?: number;
                  durationMs?: number;
                };
                if (ev.type === "chunk" && typeof ev.text === "string") {
                  accumulated += ev.text;
                  const currentSnap = accumulated.trimEnd() || "…";
                  setTerminalEntries((prev) =>
                    prev.map((e) => (e.id === outEntryId ? { ...e, text: currentSnap } : e)),
                  );
                } else if (ev.type === "exit") {
                  const code = ev.exitCode ?? 0;
                  const finalOut = accumulated.trim() || `(exit ${code} · ${ev.durationMs ?? 0}ms)`;
                  setTerminalEntries((prev) =>
                    prev.map((e) =>
                      e.id === outEntryId
                        ? {
                            ...e,
                            kind: code === 0 ? "success" : "error",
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
            `/api/coding/live/workspace?project=${encodeURIComponent(activeProject.slug)}`,
            { headers: workspaceClientHeaders(), cache: "no-store" },
          ).catch(() => null);
          if (wsRes && wsRes.ok) {
            const wsData = (await wsRes.json()) as { files?: Record<string, VpsFileRecord> };
            if (wsData.files) {
              const mapped = mapVpsFilesToWorkspaceFiles(wsData.files);
              setProjectBuckets((prev) => {
                const bucket = prev[activeProject.id];
                if (!bucket) return prev;
                return {
                  ...prev,
                  [activeProject.id]: {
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
                  p.id === activeProject.id ? { ...p, fileCount: Object.keys(mapped).length } : p,
                ),
              );
            }
          }
        } catch (err) {
          setTerminalEntries((prev) => [
            ...prev,
            {
              id: `term-err-${Date.now()}`,
              kind: "error",
              text: err instanceof Error ? err.message : "Failed to execute command.",
              timestamp: new Date().toTimeString().slice(0, 8),
            },
          ]);
        }
      })();
    },
    [activeProject.id, activeProject.slug],
  );

  const handleSubmitPrompt = useCallback(
    (prompt: string, mode: ExecutionMode, resumeRunId?: string) => {
      const trimmed = prompt.trim();
      if (!trimmed) return;

      // Explicit Guided Q&A slash trigger
      if (!resumeRunId && /^\/ask\b/i.test(trimmed)) {
        setQuestionFlow(INITIAL_QUESTION_FLOW);
        notify("Opened Guided Q&A — pick your choices and I will build it.");
        return;
      }

      const currentModel = models.find((m) => m.id === activeModelId) ?? models[0];
      const runId = resumeRunId || `run-${Date.now()}`;
      const convId = activeConversationId;

      const pendingRun = createPendingLiveAgentRun({
        id: runId,
        prompt: trimmed,
        mode,
        modelLabel: currentModel?.label ?? "Gyra",
      });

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

            setTerminalEntries((prev) => [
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

      // Live streaming AI coding agent (/api/coding/live/agent)
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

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
      const resumedPartialContext =
        existingResumeRun && (existingResumeRun.steps.length > 0 || existingResumeRun.summary.trim().length > 0)
          ? [
              { role: "user", content: existingResumeRun.prompt },
              { role: "assistant", content: formatHistoricalAssistantTurn(existingResumeRun) },
              {
                role: "user",
                content:
                  "Continue and complete the remaining work cleanly from where the previous run was interrupted, without repeating already completed steps.",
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

      setRuns((prev) => {
        const next = resumeRunId
          ? prev.map((r) =>
              r.id === resumeRunId
                ? {
                    ...r,
                    status: "running" as const,
                    errorMessage: undefined,
                    timelineItems: (r.timelineItems ?? []).filter((it) => it.kind !== "error"),
                  }
                : r,
            )
          : [pendingRun, ...prev];
        syncConversationRuns(convId, next, resumeRunId ? undefined : trimmed);
        return next;
      });
      setActiveRunId(runId);

      void (async () => {
        try {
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

          const res = await fetch("/api/coding/live/agent", {
            method: "POST",
            headers: resolveLiveProviderHeaders(currentModel),
            signal: controller.signal,
            body: JSON.stringify({
              project: activeProject.slug,
              conversationId: convId,
              mode: effectiveMode,
              autonomy: apiAutonomy,
              modelId: currentModel?.modelId,
              messages: historyMessages,
            }),
          });

          if (res.status === 401 && isSupabaseConfigured) {
            redirectToMainLogin();
            return;
          }

          if (res.status === 503) {
            const info = (await res.json().catch(() => ({}))) as { error?: string };
            const msg =
              info.error ||
              "Live AI execution needs an active model API key. Click Model Manager in the prompt bar or Settings to add your Groq, OpenAI, DeepSeek, or OpenRouter key — or run shell commands directly with !command (e.g. !ls -la).";
            setRuns((prev) => {
              const next = prev.map((r) =>
                r.id === runId
                  ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: msg }, activeProject.slug)
                  : r,
              );
              syncConversationRuns(convId, next);
              return next;
            });
            notify("Connect an AI model key in Model Manager to enable live AI runs.");
            return;
          }

          if (!res.ok || !res.body) {
            const errText = await res.text().catch(() => "Live agent request failed.");
            const msg = `Live agent error (${res.status}): ${errText}`;
            setRuns((prev) => {
              const next = prev.map((r) =>
                r.id === runId
                  ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: msg }, activeProject.slug)
                  : r,
              );
              syncConversationRuns(convId, next);
              return next;
            });
            return;
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const { events, remainder } = parseAgUiSseEvents(buffer);
            buffer = remainder;

            if (events.length === 0) continue;

            for (const ev of events) {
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
                    runtime: "Gyra Cloud Runtime",
                    status: "active",
                    fileCount: Object.keys(pv.files ?? {}).length,
                    port: pv.project.port,
                    updatedAt: "live",
                    lastRunTitle: "Created by Gyra Agent",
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
                            projectIds: Array.from(
                              new Set([...(c.projectIds ?? [c.projectId]), newProj.id]),
                            ),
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
                  const targetProjId = dv.project ? `vps-${dv.project}` : activeProject.id;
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

              if (ev.type === "CUSTOM" && ev.name === "gyra:file_updated" && ev.value && typeof ev.value === "object") {
                const fv = ev.value as { project?: string; path?: string; content?: string };
                if (fv.path && typeof fv.content === "string") {
                  const targetProjId = fv.project ? `vps-${fv.project}` : activeProject.id;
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
                  const targetProjId = dv.project ? `vps-${dv.project}` : activeProject.id;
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
                  questions?: ActiveQuestionFlow["questions"];
                };
                if (Array.isArray(qv.questions) && qv.questions.length > 0) {
                  setQuestionFlow({
                    id: qv.id || `qflow-${Date.now()}`,
                    title: qv.title || "Quick clarification",
                    questions: qv.questions,
                    currentIndex: 0,
                    answers: {},
                  });
                }
              }

              if (ev.type === "CUSTOM" && ev.name === "gyra:browser_frame" && ev.value && typeof ev.value === "object") {
                const bv = ev.value as { url?: string };
                if (bv.url) setBrowserUrl(bv.url);
              }

              if (ev.type === "STATE_SNAPSHOT" && ev.files && typeof ev.files === "object") {
                const snapSlug = typeof ev.project === "string" && ev.project ? ev.project : activeProject.slug;
                const snapProjId = `vps-${snapSlug}`;
                const mapped = mapVpsFilesToWorkspaceFiles(
                  ev.files as Record<string, VpsFileRecord>,
                );
                setProjectBuckets((prevBuckets) => {
                  const bucket = prevBuckets[snapProjId];
                  if (!bucket) return prevBuckets;
                  const nextFiles: Record<string, WorkspaceFile> = {};
                  for (const [p, f] of Object.entries(mapped)) {
                    nextFiles[p] = {
                      ...f,
                      // Preserve baseline originalContent so Review diff tab continues showing session deltas!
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
                setProjects((prevProjects) =>
                  prevProjects.map((p) =>
                    p.id === snapProjId
                      ? { ...p, fileCount: Object.keys(mapped).length }
                      : p,
                  ),
                );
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
                setTerminalEntries((prev) => [
                  ...prev,
                  {
                    id: `term-ag-${Date.now()}`,
                    kind: exitCode === 0 ? "success" : "error",
                    text: `$ ${cmdStr}\n${outStr || "(no output)"}`,
                    timestamp: new Date().toTimeString().slice(0, 8),
                  },
                ]);
              }
            }

            setRuns((prev) => {
              const next = prev.map((r) => {
                if (r.id !== runId) return r;
                let updated = r;
                for (const ev of events) {
                  updated = applyAgUiEventToRun(updated, ev, activeProject.slug);
                }
                return updated;
              });
              syncConversationRuns(convId, next);
              return next;
            });
          }

          setRuns((prev) => {
            const next = prev.map((r) =>
              r.id === runId && r.status === "running"
                ? applyAgUiEventToRun(r, { type: "RUN_FINISHED" }, activeProject.slug)
                : r,
            );
            syncConversationRuns(convId, next);
            return next;
          });
        } catch (err) {
          const isAbort = (err as Error)?.name === "AbortError";
          const msg = isAbort
            ? "Stopped."
            : err instanceof Error
              ? err.message
              : "Connection interrupted.";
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
    },
    [
      activeConversationId,
      activeModelId,
      activeProject.id,
      activeProject.slug,
      models,
      notify,
      runs,
      syncConversationRuns,
    ],
  );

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
      abortControllerRef.current?.abort();
      setRuns((prev) => {
        const next = prev.map((r) =>
          r.id === runId
            ? applyAgUiEventToRun(r, { type: "RUN_ERROR", message: "Stopped." }, activeProject.slug)
            : r,
        );
        syncConversationRuns(activeConversationId, next);
        return next;
      });
      notify("Stopped active agent run.");
    },
    [activeConversationId, activeProject.slug, notify, syncConversationRuns],
  );

  const handleRetryRun = useCallback(
    (runId: string) => {
      const target = runs.find((r) => r.id === runId);
      if (!target) return;
      handleSubmitPrompt(target.prompt, target.mode, runId);
    },
    [handleSubmitPrompt, runs],
  );

  const handleUpdateFile = useCallback(
    (path: string, content: string) => {
      setProjectBuckets((prev) =>
        updateIsolatedProjectFile(prev, activeProjectId, path, content),
      );
      if (saveDebounceRef.current[path]) {
        window.clearTimeout(saveDebounceRef.current[path]);
      }
      const slug = activeProject.slug;
      saveDebounceRef.current[path] = window.setTimeout(() => {
        void persistFileToVps(slug, path, content);
      }, 450);
    },
    [activeProject.slug, activeProjectId, persistFileToVps],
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

  const handleAnswerQuestion = useCallback(
    (answerText: string) => {
      if (!questionFlow) return;
      const result = advanceQuestionFlow(questionFlow, answerText);
      if (result.finished) {
        setQuestionFlow(null);
        const answerSummary = Object.values(result.answers).join(" · ");
        handleSubmitPrompt(
          `Build according to these choices: ${answerSummary}`,
          "build",
        );
      } else {
        setQuestionFlow(result.nextFlow);
      }
    },
    [handleSubmitPrompt, questionFlow],
  );

  const handleChangeQuestionPage = useCallback((nextIdx: number) => {
    setQuestionFlow((prev) => {
      if (!prev) return null;
      const clamped = Math.max(0, Math.min(prev.questions.length - 1, nextIdx));
      return { ...prev, currentIndex: clamped };
    });
  }, []);

  const handleTriggerQuestionFlow = useCallback(() => {
    setQuestionFlow(INITIAL_QUESTION_FLOW);
    notify("Opened guided Q&A spec dock above prompt.");
  }, [notify]);

  const handleRestoreCheckpoint = useCallback(
    (checkpointId: string) => {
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
    [activeProject.slug, activeProjectId, checkpoints, notify, persistFileToVps],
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
    onCreateFile: handleCreateFile,
    onCreateFolder: handleCreateFolder,
    onRenamePath: handleRenamePath,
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
    onRetryRun: handleRetryRun,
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
    onClearTerminal: () => setTerminalEntries([]),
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
    onOpenModelManager: () => setModelModalOpen(true),
    questionFlow,
    onAnswerQuestion: handleAnswerQuestion,
    onChangeQuestionPage: handleChangeQuestionPage,
    onDismissQuestionFlow: () => setQuestionFlow(null),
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

  if (authPhase !== "authenticated") {
    return (
      <div className="flex h-dvh w-full max-w-[100vw] flex-col items-center justify-center gap-3 overflow-hidden bg-[#0A0B0E] px-6 text-center text-white">
        <GyraMark size={42} />
        <div className="inline-flex items-center gap-2 text-sm font-medium text-zinc-200">
          <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
          <span>
            {authPhase === "unauthenticated"
              ? "Redirecting to Gyra sign-in…"
              : "Syncing your Gyra account & workspaces…"}
          </span>
        </div>
        <p className="max-w-xs text-xs text-zinc-500">
          Sign in with your Gyra account to access isolated coding sandboxes and live previews.
        </p>
      </div>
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

      {/* Full-Viewport Production Gyra Coding Workspace */}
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
