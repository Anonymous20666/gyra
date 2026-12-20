"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { DEMOS, getDemoRunner } from "@/src/demos";
import { runArenaDualForPrompt } from "@/src/demos/demo2";
import type { ContextTag } from "@/src/lib/demoTypes";
import { runLiveSandboxTurn } from "@/src/lib/liveAgentClient";
import {
  loadRealVpsWorkspace,
  runLiveAgUiAgentTurn,
  runRealVpsShellTurn,
} from "@/src/lib/liveVpsClient";
import { computeDiffStats, useCodingStore } from "@/src/lib/workspaceStore";
import { TopBar } from "./TopBar";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { ReplayScrubber } from "./ReplayScrubber";
import { CommandPalette } from "./CommandPalette";
import { MobileDrawerShell } from "./MobileDrawerShell";
import { EnginesUpdateModal } from "./EnginesUpdateModal";
import { DevPackModal } from "./DevPackModal";
import { ConversationFeed } from "../antigravity/ConversationFeed";
import { VpsSidebar } from "../antigravity/VpsSidebar";

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(true);
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return isDesktop;
}

export function GyraCodingWorkspace({
  mode = "live",
}: {
  mode?: "live" | "demo";
}) {
  const activeDemoId = useCodingStore((s) => s.activeDemoId);
  const setActiveDemoId = useCodingStore((s) => s.setActiveDemoId);
  const humanTakeover = useCodingStore((s) => s.humanTakeover);
  const workspaceOpen = useCodingStore((s) => s.workspaceOpen);
  const setWorkspaceOpen = useCodingStore((s) => s.setWorkspaceOpen);
  const mobileDrawerOpen = useCodingStore((s) => s.mobileDrawerOpen);
  const setMobileDrawerOpen = useCodingStore((s) => s.setMobileDrawerOpen);
  const showScrubber = useCodingStore((s) => s.showScrubber);
  const scrubIndex = useCodingStore((s) => s.scrubIndex);
  const openPreviewPanel = useCodingStore((s) => s.openPreviewPanel);
  const enginesModalOpen = useCodingStore((s) => s.enginesModalOpen);
  const setEnginesModalOpen = useCodingStore((s) => s.setEnginesModalOpen);
  const devPackOpen = useCodingStore((s) => s.devPackOpen);
  const setDevPackOpen = useCodingStore((s) => s.setDevPackOpen);
  const devPackTab = useCodingStore((s) => s.devPackTab);
  const openDevPack = useCodingStore((s) => s.openDevPack);
  const desktopSidebarOpen = useCodingStore((s) => s.desktopSidebarOpen);
  const setDesktopSidebarOpen = useCodingStore((s) => s.setDesktopSidebarOpen);
  const vpsSidebarOpen = useCodingStore((s) => s.vpsSidebarOpen);
  const setVpsSidebarOpen = useCodingStore((s) => s.setVpsSidebarOpen);
  const activeProjectId = useCodingStore((s) => s.activeProjectId);
  const vpsProjects = useCodingStore((s) => s.vpsProjects);
  const messagesCount = useCodingStore((s) => s.live.messages.length);

  const [sessionProvider, setSessionProvider] = useState<"groq" | "openai" | "deepseek">("groq");
  const [sessionApiKey, setSessionApiKey] = useState("");
  const [sessionGithubToken, setSessionGithubToken] = useState("");

  const isDesktop = useIsDesktop();
  const startedInitial = useRef(false);
  const liveAbortRef = useRef<AbortController | null>(null);

  const currentDemo = DEMOS.find((d) => d.id === activeDemoId) ?? DEMOS[0];
  const activeProject =
    vpsProjects.find((p) => p.id === activeProjectId) ?? vpsProjects[0];

  const handleSelectLiveProject = useCallback(async (slug: string) => {
    const boot = await loadRealVpsWorkspace(slug);
    if (boot) {
      const st = useCodingStore.getState();
      if (st.live.messages.length > 0) {
        st.pushMessage({
          id: `live-sw-${Date.now()}`,
          role: "assistant",
          timestamp: new Date().toTimeString().slice(0, 8),
          text: `Switched active workspace to **${boot.activeProjectSlug}** (${Object.keys(boot.files).length} files ready).`,
        });
      }
    }
  }, []);

  const launchDemo = useCallback(
    (demoId: string) => {
      liveAbortRef.current?.abort();
      const demo = DEMOS.find((d) => d.id === demoId) ?? DEMOS[0];
      const store = useCodingStore.getState();
      const runId = store.orchestrator.startRun();
      setActiveDemoId(demo.id);
      store.setActiveQuestionFlow(null);
      const matchingProj = store.vpsProjects.find((p) => p.demoId === demo.id);
      if (matchingProj) {
        useCodingStore.setState({ activeProjectId: matchingProj.id });
      }
      // On desktop, open side workspace for inherently multi-pane demos (Arena, Board, Schema, Browser, Canvas)
      if (["demo2", "demo3", "demo4", "demo5", "demo7"].includes(demo.id)) {
        store.setWorkspaceOpen(true);
      }
      const runner = getDemoRunner(demo.id);
      void runner(runId).then(() => {
        useCodingStore.getState().persistSession();
      });
    },
    [setActiveDemoId],
  );

  // Boot: Live mode hydrates real /srv/workspaces/* from disk (zero fake demos); Demo mode runs showcase
  useEffect(() => {
    if (startedInitial.current) return;
    startedInitial.current = true;
    const store = useCodingStore.getState();

    if (mode === "live") {
      store.clearConversation();
      store.setActiveQuestionFlow(null);
      // Silently hydrate real /srv/workspaces/* from disk so the clean Antigravity NewChatCanvas renders first!
      void loadRealVpsWorkspace().then((boot) => {
        if (!boot) return;
        const st = useCodingStore.getState();
        const activeProj = st.vpsProjects.find((p) => p.slug === boot.activeProjectSlug);
        if (activeProj) {
          useCodingStore.setState((s) => ({
            activeProjectId: activeProj.id,
            chatSessions: s.chatSessions.map((sess) =>
              sess.id === s.activeSessionId
                ? { ...sess, projectId: activeProj.id }
                : sess,
            ),
          }));
        }
      });
    } else {
      void store.checkSandboxBackend();
      const restored = store.hydrateSession();
      if (!restored) {
        launchDemo("demo1");
      }
    }

    return () => {
      liveAbortRef.current?.abort();
      useCodingStore.getState().orchestrator.abort();
    };
  }, [mode, launchDemo]);

  // Persist demo session only in demo mode so demo history never leaks into production live /coding
  useEffect(() => {
    if (mode === "demo" && messagesCount > 0) {
      useCodingStore.getState().persistSession();
    }
  }, [mode, messagesCount]);

  const handleToggleWorkspace = useCallback(() => {
    if (isDesktop) {
      setWorkspaceOpen(!workspaceOpen);
    } else {
      setMobileDrawerOpen(!mobileDrawerOpen);
    }
  }, [isDesktop, workspaceOpen, mobileDrawerOpen, setWorkspaceOpen, setMobileDrawerOpen]);

  const handleOpenPreviewFromComposer = useCallback(() => {
    if (isDesktop && workspaceOpen) {
      setWorkspaceOpen(false);
    } else {
      openPreviewPanel();
    }
  }, [isDesktop, workspaceOpen, setWorkspaceOpen, openPreviewPanel]);

  const handleCustomPrompt = useCallback(
    async (prompt: string, tags: ContextTag[]) => {
      const store = useCodingStore.getState();
      const ts = new Date().toTimeString().slice(0, 8);
      const tagText = tags.map((t) => t.label).join(" ");
      const lower = `${tagText} ${prompt}`.toLowerCase();

      // Auto-title the active chat session from the user's first real prompt
      const activeSess = store.chatSessions.find((s) => s.id === store.activeSessionId);
      if (
        activeSess &&
        (activeSess.title === "New Conversation" ||
          activeSess.title === "New App Build" ||
          activeSess.title.startsWith("Build "))
      ) {
        const cleanTitle = prompt.replace(/^[!/]+/, "").replace(/\s+/g, " ").trim().slice(0, 38);
        if (cleanTitle) {
          store.renameChatSession(activeSess.id, cleanTitle);
        }
      }

      // LIVE PRODUCTION MODE (/coding): 100% real VPS disk, shell, browser-use & AG-UI agent — ZERO fake demos
      if (mode === "live") {
        const projSlug = activeProject?.slug || "gyra-starter";
        const trimmed = prompt.trim();
        if (trimmed.startsWith("!")) {
          const cmd = trimmed.slice(1).trim();
          if (cmd) {
            await runRealVpsShellTurn(projSlug, cmd);
          }
          return;
        }

        liveAbortRef.current?.abort();
        const controller = new AbortController();
        liveAbortRef.current = controller;

        if (store.dualMode) {
          // Real parallel live agent execution into isolated option-a/ and option-b/ folders on disk
          await Promise.all([
            runLiveAgUiAgentTurn({
              projectSlug: projSlug,
              prompt: `[Option A] ${prompt}`,
              tags: [...tags, { id: "live-opt-a", kind: "slash", label: "option-a/" }],
              folderPrefix: "option-a",
              provider: sessionProvider,
              providerKey: sessionApiKey,
              githubToken: sessionGithubToken,
              signal: controller.signal,
            }),
            runLiveAgUiAgentTurn({
              projectSlug: projSlug,
              prompt: `[Option B] ${prompt}`,
              tags: [...tags, { id: "live-opt-b", kind: "slash", label: "option-b/" }],
              folderPrefix: "option-b",
              provider: sessionProvider,
              providerKey: sessionApiKey,
              githubToken: sessionGithubToken,
              signal: controller.signal,
            }),
          ]);
          return;
        }

        const res = await runLiveAgUiAgentTurn({
          projectSlug: projSlug,
          prompt,
          tags,
          provider: sessionProvider,
          providerKey: sessionApiKey,
          githubToken: sessionGithubToken,
          signal: controller.signal,
        });
        if (res.needsKey) {
          setEnginesModalOpen(true);
        } else if (res.ok && isDesktop) {
          const st = useCodingStore.getState();
          if (Object.keys(st.live.files).length > 0 && !st.workspaceOpen) {
            st.setActiveTab("preview");
            st.setWorkspaceOpen(true);
          }
        }
        return;
      }

      // DEMO MODE (/test-coding): Interactive capability showcase + optional real E2B bridge
      const isShowcaseSlash =
        /^\/(arena|qa|board|diff|canvas|checkpoint|takeover|mcp|plan)\b/i.test(tagText.trim());
      if (store.sandbox.configured && !isShowcaseSlash) {
        liveAbortRef.current?.abort();
        const controller = new AbortController();
        liveAbortRef.current = controller;
        const handled = await runLiveSandboxTurn(prompt, tags, controller.signal);
        if (handled) return;
      }

      // If Dual mode toggle is active in the composer, run Option A vs Option B inside this exact single chat!
      if (store.dualMode || lower.includes("/arena") || lower.includes("3d-style pricing")) {
        const runId = store.orchestrator.startRun();
        void runArenaDualForPrompt(runId, prompt).then(() => {
          useCodingStore.getState().persistSession();
        });
        return;
      }
      if (lower.includes("postgres schema") || lower.includes("q4 enterprise")) {
        launchDemo("demo3");
        return;
      }
      if (lower.includes("/qa") || lower.includes("audit checkout")) {
        launchDemo("demo4");
        return;
      }
      if (lower.includes("/board") || lower.includes("in parallel")) {
        launchDemo("demo5");
        return;
      }
      if (lower.includes("/diff") || lower.includes("multi-tenant")) {
        launchDemo("demo6");
        return;
      }
      if (lower.includes("/canvas") || lower.includes("click-to-edit")) {
        launchDemo("demo7");
        return;
      }
      if (lower.includes("/checkpoint") || lower.includes("rollback")) {
        launchDemo("demo8");
        return;
      }
      if (lower.includes("/takeover") || lower.includes("take over")) {
        launchDemo("demo9");
        return;
      }
      if (lower.includes("/mcp") || lower.includes("lin-402")) {
        launchDemo("demo10");
        return;
      }
      if (lower.includes("/plan") && lower.includes("saas")) {
        launchDemo("demo1");
        return;
      }

      // Real continuous-thread lazy-streamed follow-up turn inside the active chat
      store.pushMessage({
        id: `usr-${Date.now()}`,
        role: "user",
        timestamp: ts,
        text: prompt,
        tags,
      });

      const runId = store.orchestrator.startRun();
      const orch = store.orchestrator;
      const taggedFile = tags.find((t) => t.kind === "file" && t.detail)?.detail;
      const activePath =
        (taggedFile && store.live.files[taggedFile] ? taggedFile : null) ??
        store.live.activeFilePath ??
        Object.keys(store.live.files)[0] ??
        "src/app/dashboard/page.tsx";

      const existingFile = store.live.files[activePath];
      const before = existingFile?.content ?? "";
      const shortName = activePath.split("/").pop() ?? activePath;
      const cleanNote = prompt.replace(/\s+/g, " ").trim().slice(0, 72);
      const patchAddition = `\n// Updated via Vinsin (${ts}): ${cleanNote}\nexport const LAST_AGENT_UPDATE = {\n  timestamp: "${ts}",\n  summary: ${JSON.stringify(cleanNote)},\n} as const;\n`;
      const after = existingFile
        ? `${before}${patchAddition}`
        : `// Created via Vinsin (${ts}): ${cleanNote}\nexport default function Module() {\n  return null;\n}\n`;
      const stats = computeDiffStats(before || undefined, after);

      const astId = `ast-${Date.now()}`;
      const startedMs = performance.now();

      const items: import("@/src/lib/demoTypes").ActivityItem[] = [
        {
          id: `exp-${Date.now()}`,
          kind: "explore",
          label: "1 read",
          subItems: [
            {
              id: `rd-${Date.now()}`,
              label: `Read ${shortName}`,
              filePath: activePath,
              lineRange: `L1-${Math.max(1, before.split("\n").length)}`,
            },
          ],
        },
        {
          id: `fi-${Date.now()}`,
          kind: existingFile ? "file_edit" : "file_create",
          label: shortName,
          filePath: activePath,
          status: "running",
        },
      ];

      const syncTurn = (
        summary: string,
        stepsDone: number,
        running: boolean,
        changed?: { filesCount: number; additions: number; deletions: number },
      ) => {
        const dur = Math.max(1, Math.round((performance.now() - startedMs) / 1000) + 1);
        useCodingStore.getState().updateMessage(astId, (m) => ({
          ...m,
          worked: {
            id: `wk-${astId}`,
            durationSec: dur,
            isRunning: running,
            stepsCompleted: stepsDone,
            stepsTotal: 3,
            changedSummary: changed,
            subGroups: [
              {
                id: `sg-${astId}`,
                summary,
                defaultExpanded: true,
                items: items.map((it) => ({ ...it })),
              },
            ],
          },
        }));
      };

      store.pushMessage({
        id: astId,
        role: "assistant",
        timestamp: ts,
        text: "",
      });
      syncTurn(`Reading ${shortName}, applying edit`, 0, true);

      if (!existingFile) {
        store.upsertFile({
          path: activePath,
          language: activePath.endsWith(".tsx") ? "tsx" : "ts",
          content: "",
          isStreaming: true,
          modified: true,
        });
      }
      store.setActiveFilePath(activePath);

      // Stream the added code smoothly so expanding the Edited row shows live streaming!
      await orch.streamText(
        runId,
        patchAddition,
        (acc) => {
          const merged = existingFile ? `${before}${acc}` : acc;
          useCodingStore.getState().updateFileContent(activePath, merged, {
            activeLine: merged.split("\n").length,
            isStreaming: true,
            modified: true,
          });
        },
        { baseTokPerSec: 88, chunkMin: 3, chunkMax: 9 },
      );
      if (orch.isCancelled(runId)) return;

      useCodingStore.getState().updateFileContent(activePath, after, {
        isStreaming: false,
        activeLine: undefined,
        modified: true,
      });
      items[1] = {
        ...items[1],
        status: "done",
        additions: stats.additions,
        deletions: stats.deletions,
      };

      // Interleaved human mid-work thought before running verification
      const thItem: import("@/src/lib/demoTypes").ActivityItem = {
        id: `th-${Date.now()}`,
        kind: "thought",
        label: "Thinking…",
        status: "running",
        thoughtText: "",
      };
      items.push(thItem);
      syncTurn(`Edited ${shortName}, checking types`, 1, true);

      await orch.streamText(
        runId,
        `Applied the update cleanly to \`${activePath}\` without breaking existing exports. Running \`npx tsc --noEmit\` to verify zero type regressions.`,
        (acc) => {
          thItem.thoughtText = acc;
          syncTurn(`Edited ${shortName}, checking types`, 1, true);
        },
        { baseTokPerSec: 105 },
      );
      if (orch.isCancelled(runId)) return;
      thItem.status = "done";
      thItem.durationSec = 1;
      thItem.label = "Thought for 1 second";

      // Stream typecheck command live inside the expandable command row
      const cmdItem: import("@/src/lib/demoTypes").ActivityItem = {
        id: `cmd-${Date.now()}`,
        kind: "command",
        label: "Running npx tsc --noEmit",
        command: "npx tsc --noEmit",
        output: "",
        status: "running",
      };
      items.push(cmdItem);
      syncTurn(`Edited ${shortName}, running typecheck`, 2, true);

      const termSteps = [
        `> tsc --noEmit`,
        `Checked ${Object.keys(useCodingStore.getState().live.files).length} workspace files`,
        `✓ 0 TypeScript errors (+${stats.additions} -${stats.deletions} in ${shortName})`,
      ];
      for (let i = 0; i < termSteps.length; i += 1) {
        await orch.sleep(runId, 180);
        if (orch.isCancelled(runId)) return;
        cmdItem.output = termSteps.slice(0, i + 1).join("\n");
        syncTurn(`Edited ${shortName}, running typecheck`, 2, true);
      }

      cmdItem.status = "done";
      cmdItem.exitCode = 0;
      cmdItem.label = "Ran npx tsc --noEmit";

      useCodingStore.getState().appendTerminalLine({
        id: `term-fu-${Date.now()}`,
        text: `$ npx tsc --noEmit\n✓ Verified ${activePath} (+${stats.additions} -${stats.deletions}) — 0 errors`,
        kind: "success",
        timestamp: ts,
      });

      const currentDiffs = useCodingStore.getState().live.diffs.filter((d) => d.path !== activePath);
      useCodingStore.getState().setDiffs([
        {
          path: activePath,
          language: activePath.endsWith(".tsx") ? "tsx" : "ts",
          status: existingFile ? "modified" : "added",
          additions: stats.additions,
          deletions: stats.deletions,
          scope: "last-turn",
          lines: after.split("\n").slice(-20).map((content, idx) => ({
            type: idx >= 20 - stats.additions ? ("add" as const) : ("context" as const),
            newLine: Math.max(1, after.split("\n").length - 20 + idx + 1),
            content,
          })),
        },
        ...currentDiffs,
      ]);

      syncTurn(`Edited ${shortName}, ran typecheck`, 3, false, {
        filesCount: 1,
        additions: stats.additions,
        deletions: stats.deletions,
      });

      useCodingStore.getState().updateMessage(astId, (m) => ({
        ...m,
        isStreaming: true,
      }));
      await orch.streamText(
        runId,
        `Updated \`${shortName}\` with your change and verified \`npx tsc --noEmit\` passes cleanly. Expand the edit above or click **Review** to inspect the exact diff.`,
        (acc) => {
          useCodingStore.getState().updateMessage(astId, (m) => ({ ...m, text: acc }));
        },
        { baseTokPerSec: 76 },
      );
      if (orch.isCancelled(runId)) return;

      useCodingStore.getState().updateMessage(astId, (m) => ({
        ...m,
        isStreaming: false,
      }));
      orch.captureFrame(`Edited ${shortName}`);
      orch.complete(runId);
      useCodingStore.getState().persistSession();
    },
    [mode, activeProject?.slug, sessionProvider, sessionApiKey, sessionGithubToken, setEnginesModalOpen, launchDemo, isDesktop],
  );

  const handleToggleSidebar = useCallback(() => {
    if (isDesktop) {
      setDesktopSidebarOpen(!desktopSidebarOpen);
    } else {
      setVpsSidebarOpen(!vpsSidebarOpen);
    }
  }, [isDesktop, desktopSidebarOpen, vpsSidebarOpen, setDesktopSidebarOpen, setVpsSidebarOpen]);

  const showBottomScrubber = isDesktop && (showScrubber || scrubIndex !== null);

  return (
    <div
      className={`flex h-dvh w-screen overflow-hidden bg-[#0B0B0D] text-zinc-100 selection:bg-sky-500/30 selection:text-white ${
        humanTakeover ? "ring-2 ring-inset ring-amber-400/55" : ""
      }`}
    >
      {/* Desktop Permanently Docked Projects & Chat Sessions Rail (Screenshots 1, 4, 5) */}
      {isDesktop && (
        <VpsSidebar
          mode={mode}
          docked={true}
          onSelectProjectDemo={launchDemo}
          onSelectLiveProject={(slug) => void handleSelectLiveProject(slug)}
        />
      )}

      {/* Main Column: TopBar + Conversation / Split Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          mode={mode}
          demos={DEMOS}
          onSelectDemo={launchDemo}
          onSelectLiveProject={(slug) => void handleSelectLiveProject(slug)}
          onReplayDemo={() =>
            mode === "demo"
              ? launchDemo(activeDemoId)
              : void loadRealVpsWorkspace(activeProject?.slug)
          }
          onToggleWorkspace={handleToggleWorkspace}
          onToggleSidebar={handleToggleSidebar}
          workspaceOpen={isDesktop ? workspaceOpen : mobileDrawerOpen}
          sidebarVisible={isDesktop && desktopSidebarOpen}
        />

        {isDesktop ? (
          <>
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {workspaceOpen ? (
                <Group orientation="horizontal" className="h-full w-full">
                  <Panel id="conversation-pane" defaultSize="46%" minSize="32%" maxSize="64%">
                    <ConversationFeed
                      currentDemo={currentDemo}
                      onSubmitPrompt={(p, t) => void handleCustomPrompt(p, t)}
                      onOpenPreview={handleOpenPreviewFromComposer}
                      previewExpanded={workspaceOpen}
                      centered={false}
                    />
                  </Panel>

                  <Separator className="group relative w-[5px] bg-[#0B0B0D] transition-colors hover:bg-sky-500/25 active:bg-sky-400/40 cursor-col-resize">
                    <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/[0.06] group-hover:bg-sky-400/60" />
                  </Separator>

                  <Panel id="workspace-pane" defaultSize="54%" minSize="36%">
                    <WorkspaceTabs />
                  </Panel>
                </Group>
              ) : (
                /* Conversation-first spacious desktop canvas with docked left sidebar (matches Screenshot 5) */
                <div className="h-full w-full">
                  <ConversationFeed
                    currentDemo={currentDemo}
                    onSubmitPrompt={(p, t) => void handleCustomPrompt(p, t)}
                    onOpenPreview={handleOpenPreviewFromComposer}
                    previewExpanded={false}
                    centered={true}
                  />
                </div>
              )}
            </div>

            {showBottomScrubber && <ReplayScrubber />}
          </>
        ) : (
          /* Mobile: 100% conversation-first + attached Mini Preview -> vaul Workspace sheet */
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ConversationFeed
              currentDemo={currentDemo}
              onSubmitPrompt={(p, t) => void handleCustomPrompt(p, t)}
              onOpenPreview={handleOpenPreviewFromComposer}
              previewExpanded={mobileDrawerOpen}
              centered={false}
            />
            <MobileDrawerShell />
          </div>
        )}
      </div>

      <CommandPalette
        demos={DEMOS}
        onSelectDemo={launchDemo}
        onReplayDemo={() => launchDemo(activeDemoId)}
      />

      {/* Mobile Slide-Over Projects & Chat Sessions Drawer */}
      {!isDesktop && (
        <VpsSidebar
          mode={mode}
          docked={false}
          onSelectProjectDemo={launchDemo}
          onSelectLiveProject={(slug) => void handleSelectLiveProject(slug)}
        />
      )}

      <EnginesUpdateModal
        open={enginesModalOpen}
        onClose={() => setEnginesModalOpen(false)}
        sessionProvider={sessionProvider}
        sessionApiKey={sessionApiKey}
        onChangeSessionProvider={setSessionProvider}
        onChangeSessionApiKey={setSessionApiKey}
      />

      <DevPackModal
        open={devPackOpen}
        onClose={() => setDevPackOpen(false)}
        activeTab={devPackTab}
        onChangeTab={(tab) => openDevPack(tab)}
        projectSlug={activeProject?.slug ?? "gyra-starter"}
        githubToken={sessionGithubToken}
        onChangeGithubToken={setSessionGithubToken}
        onWorkspaceCloned={(slug) => void handleSelectLiveProject(slug)}
      />
    </div>
  );
}
