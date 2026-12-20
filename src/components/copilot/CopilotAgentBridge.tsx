"use client";

import { useEffect } from "react";
import {
  CopilotKit,
  useCopilotAction,
  useCopilotReadable,
} from "@copilotkit/react-core";
import { EventType, gyraAgUi } from "@/src/lib/agUiProtocol";
import { useCodingStore } from "@/src/lib/workspaceStore";

function CopilotWorkspaceBindings() {
  const activeProjectId = useCodingStore((s) => s.activeProjectId);
  const vpsProjects = useCodingStore((s) => s.vpsProjects);
  const files = useCodingStore((s) => s.live.files);
  const activeFilePath = useCodingStore((s) => s.live.activeFilePath);
  const activeTab = useCodingStore((s) => s.live.activeTab);
  const dualMode = useCodingStore((s) => s.dualMode);
  const openFileInEditor = useCodingStore((s) => s.openFileInEditor);
  const setDualMode = useCodingStore((s) => s.setDualMode);
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const setWorkspaceOpen = useCodingStore((s) => s.setWorkspaceOpen);
  const deployActiveProject = useCodingStore((s) => s.deployActiveProject);

  const activeProject =
    vpsProjects.find((p) => p.id === activeProjectId) ?? vpsProjects[0];

  // Expose live VPS workspace context cleanly to CopilotKit + AG-UI runtime
  useCopilotReadable({
    description: "Active Vinsin isolated VPS workspace, mounted files, and Dual mode status",
    value: {
      project: activeProject?.name,
      rootPath: activeProject?.rootPath,
      port: activeProject?.port,
      activeFilePath,
      activeTab,
      dualMode,
      files: Object.keys(files).sort(),
    },
  });

  // Frontend tool: open any file in the VPS IDE editor
  useCopilotAction({
    name: "openVpsFile",
    description: "Open a specific file path inside Vinsin's CodeMirror VPS editor.",
    parameters: [
      {
        name: "filePath",
        type: "string",
        description: "Workspace-relative file path to open",
        required: true,
      },
    ],
    handler: async ({ filePath }) => {
      gyraAgUi.emit(EventType.TOOL_CALL_START, {
        summary: `openVpsFile(${filePath})`,
      });
      openFileInEditor(filePath);
      gyraAgUi.emit(EventType.TOOL_CALL_END, {
        summary: `Opened ${filePath}`,
      });
      return `Opened ${filePath} in editor.`;
    },
  });

  // Frontend tool: toggle Arena Dual Option A / Option B generation mode
  useCopilotAction({
    name: "setDualGenerationMode",
    description: "Enable or disable Dual Option A vs Option B parallel generation mode.",
    parameters: [
      {
        name: "enabled",
        type: "boolean",
        description: "Whether Dual Option A/B mode should be active",
        required: true,
      },
    ],
    handler: async ({ enabled }) => {
      setDualMode(Boolean(enabled));
      return `Dual mode ${enabled ? "enabled" : "disabled"}.`;
    },
  });

  // Frontend tool: navigate live browser-use Chromium CDP session
  useCopilotAction({
    name: "navigateBrowserUse",
    description: "Navigate Vinsin's live browser-use Chromium CDP browser to a URL.",
    parameters: [
      {
        name: "url",
        type: "string",
        description: "Target http(s) URL to open in browser-use",
        required: true,
      },
    ],
    handler: async ({ url }) => {
      setActiveTab("browser");
      setWorkspaceOpen(true);
      const res = await fetch("/api/coding/browser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "navigate", url }),
      });
      return res.ok ? `Navigated live browser-use session to ${url}` : "Navigation failed";
    },
  });

  // Frontend tool: deploy active isolated VPS workspace
  useCopilotAction({
    name: "deployIsolatedVpsProject",
    description: "Deploy the active isolated VPS workspace independently without affecting other projects.",
    parameters: [],
    handler: async () => {
      const url = deployActiveProject();
      return `Deployed active workspace to ${url}`;
    },
  });

  useEffect(() => {
    gyraAgUi.emit(EventType.STATE_SNAPSHOT, {
      summary: `Workspace synced (${activeProject?.name ?? "gyra"})`,
      payload: {
        project: activeProject?.name,
        fileCount: Object.keys(files).length,
      },
    });
  }, [activeProject?.name, files]);

  return null;
}

/**
 * Custom headless CopilotKit + AG-UI provider wrapping /coding.
 * Keeps Vinsin's bespoke matte obsidian UI 100% intact (zero generic default bubbles)
 * while wiring real CopilotKit runtime actions, readable context, and AG-UI events.
 */
export function CopilotAgentProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CopilotKit runtimeUrl="/api/copilotkit" showDevConsole={false}>
      <CopilotWorkspaceBindings />
      {children}
    </CopilotKit>
  );
}
