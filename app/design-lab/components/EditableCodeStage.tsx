"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpLeft,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FileDiff,
  FilePlus2,
  Folder,
  FolderLock,
  FolderOpen,
  FolderPlus,
  PanelLeft,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import { CodeMirrorSurface } from "./CodeMirrorSurface";
import { GyraSelect } from "./GyraSelect";
import { IdeFolderTree } from "./IdeFolderTree";
import { ResizableSplitDivider } from "./ResizableSplitDivider";
import {
  buildRawWorkspaceUrl,
  classifyWorkspaceFileMedia,
  WorkspaceHtmlPreviewPane,
  WorkspaceMarkdownPreviewPane,
  WorkspaceMediaViewer,
} from "./WorkspaceMediaAndHtmlStage";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import {
  clampEdgeSplit,
  computeUnifiedDiff,
  getDirectoryBreadcrumbs,
  getFolderBreadcrumbs,
  getFolderEntriesAtPath,
  getFolderSummary,
  type BreadcrumbSegment,
  type CodeInlineComment,
  type ConversationFolderFile,
  type ConversationFolderManifest,
  type IsolatedProjectTemplate,
  type PrototypeProject,
  type WorkspaceFile,
} from "../data/prototypeEngine";

export function EditableCodeStage({
  dark,
  files,
  directories = [],
  gitStatus = {},
  openTabs: controlledOpenTabs,
  onCloseTab,
  activeFilePath,
  focusedFolderPath,
  browsingFolderPath,
  onBrowseFolder,
  onFocusFolder,
  onSelectFile,
  onUpdateFile,
  onSaveFile,
  onCreateFile,
  onCreateFolder,
  onRenamePath,
  onDuplicatePath,
  onDeletePath,
  onRevertFile,
  onNotify,
  showSidebarTree = false,
  defaultDiffView = false,
  projects,
  activeProject,
  projectRootFolder,
  onSelectProject,
  onCreateIsolatedProject,
  conversationFolder,
  folderScope = "workspace",
  onChangeFolderScope,
  onRunAgentPrompt,
  onInsertToComposer,
  onRefreshWorkspace,
  externalJumpTarget,
}: {
  dark: boolean;
  files: Record<string, WorkspaceFile>;
  directories?: string[];
  gitStatus?: Record<string, "M" | "A" | "U" | "D">;
  openTabs?: string[];
  onCloseTab?: (path: string) => void;
  activeFilePath: string;
  focusedFolderPath?: string | null;
  /** When non-null ("" = project root, "src", "src/lib", etc.), displays the interactive folder directory browser directly in the stage. */
  browsingFolderPath?: string | null;
  onBrowseFolder?: (folderPath: string | null) => void;
  onFocusFolder?: (folderPath: string | null) => void;
  onSelectFile: (path: string) => void;
  onUpdateFile: (path: string, content: string) => void;
  onSaveFile?: (path: string, content: string) => void;
  onCreateFile: (path: string) => void;
  onCreateFolder?: (path: string) => void;
  onRenamePath?: (oldPath: string, newPath: string) => void;
  onDuplicatePath?: (path: string) => void;
  onDeletePath?: (path: string) => void;
  onRevertFile: (path: string) => void;
  onNotify: (msg: string) => void;
  showSidebarTree?: boolean;
  defaultDiffView?: boolean;
  projects?: PrototypeProject[];
  activeProject?: PrototypeProject;
  projectRootFolder?: string;
  onSelectProject?: (projectId: string) => void;
  onCreateIsolatedProject?: (name: string, template: IsolatedProjectTemplate) => void;
  conversationFolder?: ConversationFolderManifest | null;
  folderScope?: "workspace" | "conversation";
  onChangeFolderScope?: (scope: "workspace" | "conversation") => void;
  onRunAgentPrompt?: (prompt: string) => void;
  onInsertToComposer?: (snippet: string) => void;
  onRefreshWorkspace?: () => void;
  externalJumpTarget?: { path: string; startLine: number; endLine?: number; nonce: number } | null;
}) {
  const [diffView, setDiffView] = useState(defaultDiffView);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creatingKind, setCreatingKind] = useState<"file" | "folder">("file");
  const [newPath, setNewPath] = useState("");
  const [renamingTarget, setRenamingTarget] = useState<{ oldPath: string; kind: "file" | "folder"; draft: string } | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<{ path: string; kind: "file" | "folder" } | null>(null);
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);
  const [explorerMode, setExplorerMode] = useState<"tree" | "search">("tree");
  const [treeFilterQuery, setTreeFilterQuery] = useState("");
  const [contentSearchQuery, setContentSearchQuery] = useState("");
  const [contentSearchHits, setContentSearchHits] = useState<
    Array<{ file: string; line: number; column: number; text: string }>
  >([]);
  const [searchingContent, setSearchingContent] = useState(false);
  const [jumpToLine, setJumpToLine] = useState<{
    line: number;
    endLine?: number;
    column?: number;
    nonce: number;
  } | null>(null);
  const [editorFindOpen, setEditorFindOpen] = useState(false);
  const [htmlStageView, setHtmlStageView] = useState<"code" | "split" | "preview">("preview");
  // Previewable files (.html, .svg, .md) default directly to real rendered preview unless the user switches to Code/Split or jumps to an edited line.
  const [previewSourceOverridePath, setPreviewSourceOverridePath] = useState<string | null>(null);
  const [inlineComments, setInlineComments] = useState<CodeInlineComment[]>([]);
  const mediaUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [internalOpenTabs, setInternalOpenTabs] = useState<string[]>([]);
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectTemplate, setNewProjectTemplate] = useState<IsolatedProjectTemplate>("web_app");
  const [internalScope, setInternalScope] = useState<"workspace" | "conversation">(folderScope);
  const [selectedConvFileName, setSelectedConvFileName] = useState<string | null>(null);
  const activeScope = onChangeFolderScope ? folderScope : internalScope;
  const setActiveScope = (next: "workspace" | "conversation") => {
    if (onChangeFolderScope) onChangeFolderScope(next);
    else setInternalScope(next);
  };
  const activeConvFile: ConversationFolderFile | null =
    activeScope === "conversation" && conversationFolder
      ? conversationFolder.files.find((f) => f.name === selectedConvFileName) ??
        conversationFolder.files[0] ??
        null
      : null;

  // Support either parent-controlled browsingFolderPath or internal folder navigation
  const [internalBrowsingFolder, setInternalBrowsingFolder] = useState<string | null>(null);
  const activeBrowseFolder =
    browsingFolderPath !== undefined ? browsingFolderPath : internalBrowsingFolder;

  const setActiveBrowseFolder = (next: string | null) => {
    if (onBrowseFolder) onBrowseFolder(next);
    else setInternalBrowsingFolder(next);
    onFocusFolder?.(next);
  };

  // Resizable inner Explorer tree width (wall-free extendable split)
  const [treeWidth, setTreeWidth] = useState(216);
  const [splitCodeFilePath, setSplitCodeFilePath] = useState<string | null>(null);

  // Manual Save shortcut (⌘S / Ctrl+S) so disabling auto-save still allows instant disk persistence
  useEffect(() => {
    const onSaveKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        const cur = files[activeFilePath];
        if (cur && !cur.isBinary && onSaveFile) {
          e.preventDefault();
          onSaveFile(cur.path, cur.content);
        }
      }
    };
    window.addEventListener("keydown", onSaveKey);
    return () => window.removeEventListener("keydown", onSaveKey);
  }, [activeFilePath, files, onSaveFile]);

  // Dropdown only for switching isolated workspace projects (clicking workspace_root)
  // or switching sibling files (clicking the active filename segment)
  const [openMenuKind, setOpenMenuKind] = useState<"projects" | "siblings" | null>(null);
  const breadcrumbBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (breadcrumbBarRef.current && !breadcrumbBarRef.current.contains(e.target as Node)) {
        setOpenMenuKind(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuKind(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const file = files[activeFilePath] ?? Object.values(files)[0];
  const fileCount = Object.keys(files).length;
  const projectSlug = activeProject?.slug || "gyra-starter";
  const activeMediaKind = useMemo(
    () => (file ? classifyWorkspaceFileMedia(file.path, file) : "code"),
    [file],
  );

  const isRichPreviewable =
    activeMediaKind === "html" || activeMediaKind === "svg" || activeMediaKind === "markdown";

  // Previewable files (.html, .svg, .md) render their real live preview by default unless explicitly switched to Code/Split or jumping to edited lines
  const effectiveStageView: "code" | "split" | "preview" = isRichPreviewable
    ? previewSourceOverridePath === file?.path
      ? htmlStageView
      : "preview"
    : "code";

  const handleDownloadWorkspacePath = useCallback(
    async (targetPath: string, kind: "file" | "folder") => {
      const cleanRel = targetPath.replace(/^\/+/, "");
      const params = new URLSearchParams({
        project: projectSlug,
        format: kind === "folder" ? "zip" : "file",
      });
      if (cleanRel) params.set("path", cleanRel);
      const fallbackName =
        kind === "folder"
          ? `${(cleanRel ? cleanRel.split("/").pop() : projectSlug) || projectSlug}.zip`
          : cleanRel.split("/").pop() || "file.txt";
      try {
        const res = await fetch(`/api/coding/live/download?${params.toString()}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        });
        if (!res.ok) {
          const errInfo = (await res.json().catch(() => ({}))) as { error?: string };
          onNotify(errInfo.error || `Download failed (HTTP ${res.status})`);
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fallbackName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        onNotify(`Downloaded ${fallbackName}`);
      } catch {
        onNotify(`Could not download ${fallbackName}`);
      }
    },
    [onNotify, projectSlug],
  );

  // Persist per-project inline review comments in localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(`gyra_inline_comments_${projectSlug}`);
      if (raw) {
        const parsed = JSON.parse(raw) as CodeInlineComment[];
        setInlineComments(Array.isArray(parsed) ? parsed : []);
      } else {
        setInlineComments([]);
      }
    } catch {
      setInlineComments([]);
    }
  }, [projectSlug]);

  const persistComments = useCallback(
    (next: CodeInlineComment[]) => {
      setInlineComments(next);
      try {
        window.localStorage.setItem(`gyra_inline_comments_${projectSlug}`, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
    },
    [projectSlug],
  );

  const handleAddInlineComment = useCallback(
    (draft: Omit<CodeInlineComment, "id" | "createdAt">) => {
      const entry: CodeInlineComment = {
        ...draft,
        id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      persistComments([...inlineComments, entry]);
      onNotify(`Added inline comment on ${draft.filePath}:L${draft.startLine}`);
    },
    [inlineComments, onNotify, persistComments],
  );

  const handleResolveInlineComment = useCallback(
    (id: string) => {
      persistComments(
        inlineComments.map((c) => (c.id === id ? { ...c, resolved: !c.resolved } : c)),
      );
    },
    [inlineComments, persistComments],
  );

  const handleDeleteInlineComment = useCallback(
    (id: string) => {
      persistComments(inlineComments.filter((c) => c.id !== id));
    },
    [inlineComments, persistComments],
  );

  const openProjectComments = useMemo(
    () => inlineComments.filter((c) => !c.resolved),
    [inlineComments],
  );

  const activeFileComments = useMemo(
    () => (file ? inlineComments.filter((c) => c.filePath === file.path) : []),
    [file, inlineComments],
  );

  const handleAskAgentSelection = useCallback(
    (payload: {
      filePath: string;
      startLine: number;
      endLine: number;
      selectedText: string;
      instruction: string;
    }) => {
      const lineSpan =
        payload.startLine === payload.endLine
          ? `line ${payload.startLine}`
          : `lines ${payload.startLine}–${payload.endLine}`;
      const prompt = [
        `In @${payload.filePath} (${lineSpan}): ${payload.instruction}`,
        "```",
        payload.selectedText.slice(0, 1800),
        "```",
      ].join("\n");
      if (onRunAgentPrompt) {
        onRunAgentPrompt(prompt);
        onNotify(`Dispatched agent on ${payload.filePath} (${lineSpan})`);
      } else if (onInsertToComposer) {
        onInsertToComposer(prompt);
        onNotify(`Pinned ${payload.filePath} (${lineSpan}) to chat prompt`);
      }
    },
    [onInsertToComposer, onNotify, onRunAgentPrompt],
  );

  const handleSendAllCommentsToAgent = useCallback(() => {
    if (openProjectComments.length === 0) return;
    const formatted = [
      `Address the following ${openProjectComments.length} inline code review comment(s) in project "${projectSlug}":`,
      ...openProjectComments.map((c, idx) => {
        const span = c.startLine === c.endLine ? `L${c.startLine}` : `L${c.startLine}-L${c.endLine}`;
        return `${idx + 1}. @${c.filePath}:${span} — "${c.body}"\n\`\`\`\n${c.selectedSnippet.slice(0, 500)}\n\`\`\``;
      }),
    ].join("\n\n");
    if (onRunAgentPrompt) {
      onRunAgentPrompt(formatted);
      onNotify(`Sent ${openProjectComments.length} inline code comment(s) to Vinsin Agent`);
    } else if (onInsertToComposer) {
      onInsertToComposer(formatted);
    }
  }, [onInsertToComposer, onNotify, onRunAgentPrompt, openProjectComments, projectSlug]);

  const handleBinaryMediaUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(e.target.files ?? []);
      e.target.value = "";
      if (picked.length === 0) return;
      const baseDir =
        activeBrowseFolder !== null && activeBrowseFolder !== undefined && activeBrowseFolder !== ""
          ? `${activeBrowseFolder.replace(/^\/+|\/+$/g, "")}/`
          : "";
      let uploadedLast = "";
      for (const f of picked) {
        const cleanName = f.name.replace(/[^a-zA-Z0-9._-]/g, "-");
        const relDest = `${baseDir}${cleanName}`;
        const url = buildRawWorkspaceUrl(projectSlug, relDest);
        const res = await fetch(url, {
          method: "POST",
          headers: workspaceClientHeaders({
            "Content-Type": f.type || "application/octet-stream",
          }),
          body: await f.arrayBuffer(),
        });
        if (res.ok) {
          uploadedLast = relDest;
        }
      }
      if (uploadedLast) {
        onNotify(`Uploaded ${picked.length} file(s) into ${projectSlug}`);
        onRefreshWorkspace?.();
        window.setTimeout(() => onSelectFile(uploadedLast), 350);
      } else {
        onNotify("Upload failed. Check file size (<60 MB).");
      }
    },
    [activeBrowseFolder, onNotify, onRefreshWorkspace, onSelectFile, projectSlug],
  );

  useEffect(() => {
    if (file?.path) {
      setInternalOpenTabs((prev) => (prev.includes(file.path) ? prev : [...prev, file.path]));
    }
  }, [file?.path]);

  // Apply external jump-to-edited-line requests (from clicking edited file rows, ledger items, or chat chips)
  const lastAppliedJumpNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!file?.path) return;
    if (!externalJumpTarget || externalJumpTarget.path !== file.path) {
      setJumpToLine(null);
      if (previewSourceOverridePath && previewSourceOverridePath !== file.path) {
        setPreviewSourceOverridePath(null);
      }
      return;
    }
    if (lastAppliedJumpNonceRef.current === externalJumpTarget.nonce) return;
    lastAppliedJumpNonceRef.current = externalJumpTarget.nonce;

    setDiffView(false);
    if (activeBrowseFolder !== null) {
      if (onBrowseFolder) onBrowseFolder(null);
      else setInternalBrowsingFolder(null);
      onFocusFolder?.(null);
    }
    if (activeMediaKind === "svg" || activeMediaKind === "html" || activeMediaKind === "markdown") {
      setPreviewSourceOverridePath(file.path);
      setHtmlStageView("code");
    }
    setJumpToLine({
      line: Math.max(1, externalJumpTarget.startLine),
      endLine: externalJumpTarget.endLine,
      nonce: externalJumpTarget.nonce,
    });
  }, [
    activeBrowseFolder,
    activeMediaKind,
    externalJumpTarget,
    file?.path,
    onBrowseFolder,
    onFocusFolder,
  ]);

  const effectiveOpenTabs = useMemo(() => {
    const raw = controlledOpenTabs ?? internalOpenTabs;
    const valid = raw.filter((p) => Boolean(files[p]));
    if (file?.path && !valid.includes(file.path)) {
      return [...valid, file.path];
    }
    return valid;
  }, [controlledOpenTabs, file?.path, files, internalOpenTabs]);

  const handleCloseTab = useCallback(
    (tabPath: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (onCloseTab) {
        onCloseTab(tabPath);
        return;
      }
      setInternalOpenTabs((prev) => {
        const next = prev.filter((t) => t !== tabPath);
        if (tabPath === file?.path) {
          const fallback = next[next.length - 1] ?? Object.keys(files).find((k) => k !== tabPath) ?? "";
          if (fallback) onSelectFile(fallback);
        }
        return next;
      });
    },
    [file?.path, files, onCloseTab, onSelectFile],
  );

  const runProjectContentSearch = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) {
        setContentSearchHits([]);
        return;
      }
      if (!activeProject?.slug) {
        // Fallback client search over loaded files
        const needle = trimmed.toLowerCase();
        const hits: Array<{ file: string; line: number; column: number; text: string }> = [];
        for (const [fp, f] of Object.entries(files)) {
          const lines = f.content.split("\n");
          for (let i = 0; i < lines.length && hits.length < 60; i++) {
            const col = lines[i].toLowerCase().indexOf(needle);
            if (col >= 0) {
              hits.push({ file: fp, line: i + 1, column: col + 1, text: lines[i].slice(0, 180) });
            }
          }
        }
        setContentSearchHits(hits);
        return;
      }
      setSearchingContent(true);
      try {
        const res = await fetch("/api/coding/live/workspace", {
          method: "POST",
          headers: workspaceClientHeaders(),
          body: JSON.stringify({
            action: "search_workspace",
            project: activeProject.slug,
            query: trimmed,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          matches?: Array<{ file: string; line: number; column: number; text: string }>;
        };
        setContentSearchHits(Array.isArray(data.matches) ? data.matches : []);
      } catch {
        setContentSearchHits([]);
      } finally {
        setSearchingContent(false);
      }
    },
    [activeProject?.slug, files],
  );
  const diff = useMemo(
    () => (file ? computeUnifiedDiff(file.originalContent, file.content) : { lines: [], additions: 0, deletions: 0 }),
    [file],
  );
  const isDirty = file ? file.content !== file.originalContent : false;

  const isDirectoryView = activeBrowseFolder !== null;

  const breadcrumbs = useMemo(() => {
    if (isDirectoryView) {
      return getDirectoryBreadcrumbs(projectRootFolder ?? "", activeBrowseFolder ?? "");
    }
    return file ? getFolderBreadcrumbs(projectRootFolder ?? "", file.path) : [];
  }, [activeBrowseFolder, file, isDirectoryView, projectRootFolder]);

  const currentFolderEntries = useMemo(() => {
    if (!isDirectoryView) return { folders: [], files: [] };
    return getFolderEntriesAtPath(files, activeBrowseFolder ?? "");
  }, [activeBrowseFolder, files, isDirectoryView]);

  const activeFileParentDir = useMemo(() => {
    if (!file) return "";
    const parts = file.path.split("/");
    parts.pop();
    return parts.join("/");
  }, [file]);

  const siblingEntries = useMemo(
    () => getFolderEntriesAtPath(files, activeFileParentDir),
    [activeFileParentDir, files],
  );

  const muted = dark ? "text-[#8E939F]" : "text-zinc-500";
  const subtleDivider = dark ? "border-white/[0.06]" : "border-black/[0.06]";
  const barBg = dark ? "bg-[#0D0D10]" : "bg-[#F9F9FA]";
  const popoverBg = dark
    ? "bg-[#151519] border-white/[0.11] text-[#F4F4F6] shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
    : "bg-white border-zinc-200 text-zinc-900 shadow-xl";
  const rowHover = dark ? "hover:bg-white/[0.055]" : "hover:bg-black/[0.045]";

  const handleCopy = () => {
    if (!file) return;
    navigator.clipboard?.writeText(file.content).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
    onNotify(`Copied ${file.path.split("/").pop() ?? file.path}`);
  };

  const handleSubmitNewFile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPath.trim().replace(/^\/+|\/+$/g, "");
    if (!cleaned) return;
    if (creatingKind === "folder") {
      if (onCreateFolder) {
        onCreateFolder(cleaned);
      } else {
        onCreateFile(`${cleaned}/.gitkeep`);
      }
    } else {
      onCreateFile(cleaned);
      setActiveBrowseFolder(null);
    }
    setNewPath("");
    setCreating(false);
  };

  /**
   * Clicking a breadcrumb segment ALWAYS performs the expected direct navigation:
   * - workspace_root ("workspaces") -> switches isolated projects
   * - project_root or any folder -> navigates directly into that folder & displays its contents
   * - file -> toggles quick sibling-file jump menu
   */
  const handleClickBreadcrumb = (seg: BreadcrumbSegment) => {
    if (seg.kind === "workspace_root") {
      setOpenMenuKind((prev) => (prev === "projects" ? null : "projects"));
      return;
    }
    if (seg.kind === "project_root" || seg.kind === "folder") {
      setOpenMenuKind(null);
      setActiveBrowseFolder(seg.folderPath);
      return;
    }
    setOpenMenuKind((prev) => (prev === "siblings" ? null : "siblings"));
  };

  const handleOpenFileDirect = (path: string) => {
    setOpenMenuKind(null);
    setActiveBrowseFolder(null);
    onSelectFile(path);
  };

  const handleStartNewFileInFolder = (folderPath: string) => {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    const prefix = clean ? `${clean}/` : "";
    setCreatingKind("file");
    setNewPath(prefix);
    setCreating(true);
    setOpenMenuKind(null);
    if (clean) onFocusFolder?.(clean);
  };

  const handleStartNewFolderInFolder = (folderPath: string) => {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    const prefix = clean ? `${clean}/` : "";
    setCreatingKind("folder");
    setNewPath(prefix);
    setCreating(true);
    setOpenMenuKind(null);
    if (clean) onFocusFolder?.(clean);
  };

  const parentOfBrowsingFolder = useMemo(() => {
    if (!activeBrowseFolder) return null;
    if (!activeBrowseFolder.includes("/")) return "";
    return activeBrowseFolder.slice(0, activeBrowseFolder.lastIndexOf("/"));
  }, [activeBrowseFolder]);

  const currentFolderLabel = useMemo(() => {
    if (!activeBrowseFolder) return activeProject?.name ?? "Workspace Root";
    return activeBrowseFolder.split("/").pop() ?? activeBrowseFolder;
  }, [activeBrowseFolder, activeProject?.name]);

  const currentFolderStats = useMemo(
    () => (isDirectoryView ? getFolderSummary(files, activeBrowseFolder ?? "") : null),
    [activeBrowseFolder, files, isDirectoryView],
  );

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Multi-Tab Open File Strip */}
      {!isDirectoryView && effectiveOpenTabs.length > 0 && (
        <div
          role="tablist"
          aria-label="Open editor tabs"
          className={`flex h-8.5 shrink-0 items-center gap-0.5 overflow-x-auto border-b px-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${subtleDivider} ${
            dark ? "bg-[#0B0C10]" : "bg-[#F3F4F6]"
          }`}
        >
          {effectiveOpenTabs.map((tabPath) => {
            const tabFile = files[tabPath];
            const isTabActive = tabPath === file?.path;
            const tabDirty = tabFile ? tabFile.content !== tabFile.originalContent : false;
            const tabName = tabPath.split("/").pop() ?? tabPath;
            return (
              <div
                key={tabPath}
                role="tab"
                aria-selected={isTabActive}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    handleCloseTab(tabPath);
                  }
                }}
                className={`group flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 font-mono text-[11.5px] transition-colors ${
                  isTabActive
                    ? dark
                      ? "border-white/[0.11] bg-[#13141A] text-white font-medium"
                      : "border-black/[0.1] bg-white text-zinc-950 font-medium shadow-2xs"
                    : dark
                      ? "border-transparent text-[#949AA7] hover:bg-white/[0.045] hover:text-[#E4E4E7]"
                      : "border-transparent text-zinc-600 hover:bg-black/[0.04] hover:text-zinc-900"
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleOpenFileDirect(tabPath)}
                  title={tabPath}
                  className="flex items-center gap-1.5 cursor-pointer"
                >
                  <FileTypeIcon path={tabPath} size={12} dark={dark} />
                  <span className="max-w-[148px] truncate">{tabName}</span>
                </button>
                {tabDirty && (
                  <span
                    title="Modified in workspace"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                  />
                )}
                {effectiveOpenTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => handleCloseTab(tabPath, e)}
                    aria-label={`Close ${tabName}`}
                    className={`rounded p-0.5 opacity-60 group-hover:opacity-100 cursor-pointer ${
                      dark ? "hover:bg-white/10 hover:text-white" : "hover:bg-black/10 hover:text-zinc-950"
                    }`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setCreatingKind("file");
              setNewPath(activeFileParentDir ? `${activeFileParentDir}/` : "");
              setCreating(true);
            }}
            title="New file"
            aria-label="New file tab"
            className={`ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer ${
              dark ? "text-zinc-400 hover:bg-white/[0.07] hover:text-white" : "text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"
            }`}
          >
            <FilePlus2 className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Top Clean Slash-Free Clickable Breadcrumb Bar + Editor Actions */}
      <div className={`relative flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 ${subtleDivider} ${barBg}`}>
        <div
          ref={breadcrumbBarRef}
          className="relative flex min-w-0 flex-1 items-center gap-1"
        >
          <button
            type="button"
            onClick={() => setMobileExplorerOpen((v) => !v)}
            title="Toggle file explorer"
            aria-label="Toggle file explorer"
            className={`sm:hidden flex h-7 w-7 shrink-0 items-center justify-center rounded-md cursor-pointer ${
              mobileExplorerOpen
                ? dark
                  ? "bg-white/[0.12] text-white"
                  : "bg-black/[0.08] text-zinc-950"
                : dark
                  ? "text-zinc-400 hover:bg-white/[0.06]"
                  : "text-zinc-600 hover:bg-black/[0.05]"
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
          <nav
            aria-label="Code file path breadcrumbs"
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto no-scrollbar py-0.5"
          >
            {breadcrumbs.map((seg, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              const isMenuOpen =
                (seg.kind === "workspace_root" && openMenuKind === "projects") ||
                (seg.kind === "file" && openMenuKind === "siblings");
              return (
                <div key={seg.id} className="flex shrink-0 items-center gap-0.5">
                  {idx > 0 && (
                    <ChevronRight className={`h-3 w-3 shrink-0 opacity-40 ${muted}`} />
                  )}
                  <button
                    type="button"
                    onClick={() => handleClickBreadcrumb(seg)}
                    title={
                      seg.kind === "workspace_root"
                        ? "Switch isolated workspace"
                        : seg.kind === "file"
                          ? "Switch file in this folder"
                          : `Open ${seg.label} folder`
                    }
                    className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-[11.5px] cursor-pointer transition-colors whitespace-nowrap ${
                      isMenuOpen
                        ? dark
                          ? "bg-white/[0.12] text-white"
                          : "bg-black/[0.08] text-zinc-950"
                        : isLast
                          ? dark
                            ? "text-[#F4F4F6] font-medium hover:bg-white/[0.07]"
                            : "text-zinc-950 font-medium hover:bg-black/[0.05]"
                          : dark
                            ? "text-[#9CA2B0] hover:bg-white/[0.06] hover:text-white"
                            : "text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-950"
                    }`}
                  >
                    {seg.kind === "workspace_root" ? (
                      <FolderLock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : seg.kind === "project_root" || seg.kind === "folder" ? (
                      isLast && isDirectoryView ? (
                        <FolderOpen className="h-3 w-3 shrink-0 text-sky-400" />
                      ) : (
                        <Folder className={`h-3 w-3 shrink-0 ${muted}`} />
                      )
                    ) : (
                      <FileTypeIcon path={file?.path ?? "index.ts"} size={13} dark={dark} />
                    )}
                    {seg.kind === "workspace_root" ? (
                      <span className="sr-only">{seg.label}</span>
                    ) : (
                      <span>{seg.label}</span>
                    )}
                  </button>
                </div>
              );
            })}

            {!isDirectoryView && isDirty && (
              <span className="ml-1.5 shrink-0 font-mono text-[10.5px] tabular-nums text-emerald-400">
                +{diff.additions} -{diff.deletions}
              </span>
            )}
          </nav>

          {/* Compact Project Switcher Popover (when clicking workspace root) */}
          {openMenuKind === "projects" && projects && onSelectProject && (
            <div
              role="menu"
              aria-label="Switch isolated workspace"
              className={`absolute left-0 top-[calc(100%+6px)] z-50 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border py-1.5 ${popoverBg}`}
            >
              <div className={`px-3 py-1.5 text-[10.5px] font-medium ${muted}`}>
                Isolated Workspaces ({projects.length})
              </div>
              <div className="max-h-60 overflow-y-auto p-1 space-y-0.5">
                {projects.map((p) => {
                  const active = p.id === activeProject?.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectProject(p.id);
                        setOpenMenuKind(null);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] cursor-pointer transition-colors ${rowHover}`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FolderLock
                          className={`h-3.5 w-3.5 shrink-0 ${active ? "text-emerald-400" : muted}`}
                        />
                        <span className="truncate font-medium">{p.name}</span>
                      </span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact Sibling Files Popover (when clicking the active filename) */}
          {openMenuKind === "siblings" && (
            <div
              role="menu"
              aria-label="Files in current folder"
              className={`absolute left-0 top-[calc(100%+6px)] z-50 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border py-1.5 ${popoverBg}`}
            >
              <div className="flex items-center justify-between px-3 py-1">
                <span className={`text-[10.5px] font-medium ${muted}`}>
                  In {activeFileParentDir.split("/").pop() || activeProject?.name || "root"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuKind(null);
                    setActiveBrowseFolder(activeFileParentDir);
                  }}
                  className={`text-[10.5px] font-medium cursor-pointer ${
                    dark ? "text-sky-400 hover:text-sky-300" : "text-[#134A6B] hover:underline"
                  }`}
                >
                  Open folder
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto p-1 space-y-0.5">
                {siblingEntries.files.map((fp) => {
                  const name = fp.split("/").pop() ?? fp;
                  const active = fp === file?.path;
                  return (
                    <button
                      key={fp}
                      type="button"
                      onClick={() => handleOpenFileDirect(fp)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-[12px] cursor-pointer transition-colors ${
                        active ? (dark ? "bg-white/[0.1] text-white" : "bg-black/[0.06] text-zinc-950") : rowHover
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileTypeIcon path={fp} size={13} dark={dark} />
                        <span className="truncate">{name}</span>
                      </span>
                      {active && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Clean Action Controls */}
        <div className="flex shrink-0 items-center gap-1">
          <input
            ref={mediaUploadInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,.pdf,.svg,.html,.htm,.css,.js,.ts,.tsx,.json,.md,.py,.sql"
            onChange={(ev) => void handleBinaryMediaUpload(ev)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => mediaUploadInputRef.current?.click()}
            title="Upload image, video, HTML, or source file into workspace"
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
              dark
                ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                : "text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-900"
            }`}
          >
            <Upload className="h-3 w-3" />
            <span className="hidden md:inline">Upload</span>
          </button>

          {openProjectComments.length > 0 && (onRunAgentPrompt || onInsertToComposer) && (
            <button
              type="button"
              onClick={handleSendAllCommentsToAgent}
              title="Send all open inline code comments to Vinsin Agent"
              className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-500 cursor-pointer"
            >
              <Sparkles className="h-3 w-3" />
              <span>Run {openProjectComments.length} Comment{openProjectComments.length === 1 ? "" : "s"}</span>
            </button>
          )}

          {!isDirectoryView && isRichPreviewable && (
            <div className="inline-flex items-center gap-1.5">
              <div
                className={`inline-flex items-center rounded-md border p-0.5 text-[10.5px] font-medium ${
                  dark ? "border-white/10 bg-black/40" : "border-zinc-200 bg-zinc-100"
                }`}
              >
                {(["preview", "split", "code"] as const).map((modeId) => (
                  <button
                    key={modeId}
                    type="button"
                    data-testid={`stage-view-mode-${modeId}`}
                    onClick={() => {
                      setDiffView(false);
                      setHtmlStageView(modeId);
                      if (file) {
                        setPreviewSourceOverridePath(modeId === "preview" ? null : file.path);
                      }
                    }}
                    className={`rounded px-2 py-0.5 capitalize cursor-pointer transition-colors ${
                      effectiveStageView === modeId && !diffView
                        ? dark
                          ? "bg-sky-500/20 text-sky-300 font-semibold"
                          : "bg-white text-zinc-900 shadow-xs font-semibold"
                        : muted
                    }`}
                  >
                    {modeId === "preview"
                      ? activeMediaKind === "html"
                        ? "Preview"
                        : activeMediaKind === "svg"
                          ? "Preview SVG"
                          : "Preview"
                      : modeId}
                  </button>
                ))}
              </div>
              {file && (activeMediaKind === "html" || activeMediaKind === "svg") && (
                <a
                  href={buildRawWorkspaceUrl(projectSlug, file.path)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="toolbar-open-in-browser-btn"
                  title="Open file directly in Chrome / external browser"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                    dark
                      ? "border-white/12 bg-white/[0.04] text-[#9CC0E6] hover:bg-white/[0.09]"
                      : "border-zinc-200 bg-white text-[#1E4F85] hover:bg-zinc-100"
                  }`}
                >
                  <ExternalLink className="h-3 w-3" />
                  <span className="hidden sm:inline">Open</span>
                </a>
              )}
            </div>
          )}

          {!isDirectoryView && !file?.isBinary && (
            <>
              <button
                type="button"
                onClick={() => setEditorFindOpen((v) => !v)}
                title="Find and replace in file (⌘F)"
                aria-label="Find in file"
                className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                  editorFindOpen
                    ? dark
                      ? "bg-sky-500/15 text-sky-300"
                      : "bg-sky-100 text-[#1D4ED8]"
                    : dark
                      ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                      : "text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900"
                }`}
              >
                <Search className="h-3 w-3" />
              </button>

              {onSaveFile && file && (
                <button
                  type="button"
                  onClick={() => onSaveFile(file.path, file.content)}
                  title="Save file to workspace (⌘S)"
                  aria-label="Save file"
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    isDirty
                      ? dark
                        ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                        : "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                      : dark
                        ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                        : "text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-900"
                  }`}
                >
                  <Save className="h-3 w-3" />
                  <span className="hidden sm:inline">Save</span>
                </button>
              )}

              {file && (
                <button
                  type="button"
                  onClick={() => {
                    let formatted = file.content;
                    if (file.path.endsWith(".json")) {
                      try {
                        formatted = JSON.stringify(JSON.parse(file.content), null, 2) + "\n";
                      } catch {
                        onNotify("JSON has syntax errors — fix syntax before formatting.");
                        return;
                      }
                    } else {
                      formatted = file.content
                        .replace(/\r\n/g, "\n")
                        .split("\n")
                        .map((l) => l.replace(/[ \t]+$/g, ""))
                        .join("\n");
                      if (!formatted.endsWith("\n")) formatted += "\n";
                    }
                    if (formatted !== file.content) {
                      onUpdateFile(file.path, formatted);
                      onNotify(`Formatted ${file.path.split("/").pop()}`);
                    } else {
                      onNotify("Already cleanly formatted");
                    }
                  }}
                  title="Format document (Shift+Alt+F)"
                  aria-label="Format document"
                  className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                    dark
                      ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                      : "text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900"
                  }`}
                >
                  <Wand2 className="h-3 w-3" />
                </button>
              )}

              {file && Object.keys(files).length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const allPaths = Object.keys(files);
                    setSplitCodeFilePath((prev) => {
                      if (prev) return null;
                      const other =
                        (controlledOpenTabs ?? []).find((p: string) => p !== file.path && files[p] && !files[p].isBinary) ??
                        allPaths.find((p: string) => p !== file.path && files[p] && !files[p].isBinary) ??
                        file.path;
                      return other;
                    });
                  }}
                  title={splitCodeFilePath ? "Close split editor" : "Split editor side-by-side"}
                  aria-label={splitCodeFilePath ? "Close split editor" : "Split editor side-by-side"}
                  className={`hidden md:inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    splitCodeFilePath
                      ? dark
                        ? "bg-white/[0.12] text-white"
                        : "bg-black/[0.08] text-zinc-950"
                      : dark
                        ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                        : "text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-900"
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  <span>Split</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setDiffView((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  diffView
                    ? dark
                      ? "bg-sky-500/15 text-sky-300"
                      : "bg-[#1B587A]/12 text-[#1B587A]"
                    : dark
                      ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                      : "text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-900"
                }`}
              >
                <FileDiff className="h-3 w-3" />
                <span>{diffView ? "Editor" : "Diff"}</span>
              </button>

              {isDirty && file && (
                <button
                  type="button"
                  onClick={() => onRevertFile(file.path)}
                  title="Revert changes"
                  aria-label="Revert changes"
                  className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                    dark ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white" : "text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900"
                  }`}
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}

              <button
                type="button"
                onClick={handleCopy}
                title="Copy file"
                aria-label="Copy file content"
                className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                  dark ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white" : "text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900"
                }`}
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!file) return;
                  void handleDownloadWorkspacePath(file.path, "file");
                }}
                title={`Download ${file?.path.split("/").pop() ?? "file"}`}
                aria-label="Download file"
                className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                  dark ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white" : "text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900"
                }`}
              >
                <Download className="h-3 w-3" />
              </button>
            </>
          )}

          {!isDirectoryView && file?.isBinary && (
            <button
              type="button"
              onClick={() => void handleDownloadWorkspacePath(file.path, "file")}
              title={`Download ${file.path.split("/").pop() ?? "media"}`}
              aria-label="Download media file"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                dark ? "text-zinc-300 hover:bg-white/[0.06] hover:text-white" : "text-zinc-700 hover:bg-black/[0.05] hover:text-zinc-900"
              }`}
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">Download</span>
            </button>
          )}

          {isDirectoryView && (
            <button
              type="button"
              onClick={() => void handleDownloadWorkspacePath(activeBrowseFolder ?? "", "folder")}
              title={`Download ${activeBrowseFolder ? activeBrowseFolder.split("/").pop() : projectSlug}.zip`}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                dark
                  ? "text-sky-300 hover:bg-sky-500/15 hover:text-sky-200"
                  : "text-[#1D4ED8] hover:bg-sky-50"
              }`}
            >
              <Download className="h-3 w-3" />
              <span>ZIP</span>
            </button>
          )}

          {isDirectoryView && (
            <button
              type="button"
              onClick={() => handleStartNewFileInFolder(activeBrowseFolder ?? "")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                dark
                  ? "bg-white/[0.07] text-[#F4F4F6] hover:bg-white/[0.12]"
                  : "bg-black/[0.06] text-zinc-900 hover:bg-black/[0.1]"
              }`}
            >
              <FilePlus2 className="h-3 w-3" />
              <span>New file</span>
            </button>
          )}
        </div>
      </div>

      {/* Main area: Resizable IDE Folder Tree + Directory Browser / Editor */}
      <div className="relative flex min-h-0 flex-1">
        {(showSidebarTree || mobileExplorerOpen) && (
          <>
            {mobileExplorerOpen && (
              <button
                type="button"
                aria-label="Close mobile explorer"
                onClick={() => setMobileExplorerOpen(false)}
                className="fixed inset-0 z-20 bg-black/45 sm:hidden"
              />
            )}
            <aside
              style={{ width: `${treeWidth}px` }}
              className={`${
                mobileExplorerOpen
                  ? "absolute inset-y-0 left-0 z-30 flex shadow-2xl border-r"
                  : "hidden sm:flex"
              } shrink-0 flex-col overflow-hidden ${subtleDivider} ${dark ? "bg-[#0D0D10]" : "bg-[#FAF9F7]"}`}
            >
              {/* Clean Isolated Workspace Switcher (zero raw slashes) */}
              {projects && activeProject && onSelectProject && (
                <div className={`border-b p-2 space-y-1.5 ${subtleDivider}`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className={`inline-flex items-center gap-1 text-[10.5px] font-medium ${muted}`}>
                      <FolderLock className="h-3 w-3 text-emerald-500" />
                      <span>Workspace</span>
                    </span>
                    {onCreateIsolatedProject && (
                      <button
                        type="button"
                        onClick={() => setCreatingProject((v) => !v)}
                        title="Create new isolated workspace"
                        aria-label="New isolated project folder"
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                          dark
                            ? "text-sky-300 hover:bg-white/[0.08]"
                            : "text-[#1B587A] hover:bg-black/[0.05]"
                        }`}
                      >
                        <FolderPlus className="h-3 w-3" />
                        <span>New</span>
                      </button>
                    )}
                  </div>

                  <GyraSelect
                    dark={dark}
                    size="xs"
                    ariaLabel="Switch project sandbox"
                    value={activeProject.id}
                    onChange={(nextId) => {
                      onSelectProject(nextId);
                      setActiveBrowseFolder(null);
                    }}
                    options={projects.map((p) => ({
                      value: p.id,
                      label: p.name,
                      subtitle: p.slug,
                      statusDot: p.status === "active" ? "emerald" : "amber",
                    }))}
                  />

                  {creatingProject && onCreateIsolatedProject && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newProjectName.trim()) return;
                        onCreateIsolatedProject(newProjectName.trim(), newProjectTemplate);
                        setNewProjectName("");
                        setCreatingProject(false);
                      }}
                      className={`rounded-lg p-2 space-y-1.5 ${
                        dark ? "bg-white/[0.04]" : "bg-black/[0.03]"
                      }`}
                    >
                      <input
                        type="text"
                        value={newProjectName}
                        onChange={(e) => setNewProjectName(e.target.value)}
                        placeholder="Project name (e.g. CRM App)"
                        autoFocus
                        className={`w-full rounded px-2 py-1 text-[11px] outline-none ${
                          dark ? "bg-[#0B0B0D] text-white" : "bg-white text-zinc-900"
                        }`}
                      />
                      <GyraSelect
                        dark={dark}
                        size="xs"
                        ariaLabel="Starter template"
                        value={newProjectTemplate}
                        onChange={(next) =>
                          setNewProjectTemplate(next as IsolatedProjectTemplate)
                        }
                        options={[
                          { value: "web_app", label: "Web App", subtitle: "Next.js + TSX" },
                          { value: "api_service", label: "API Service", subtitle: "Node + SQL" },
                          { value: "crawler_bot", label: "Crawler Bot", subtitle: "Python + JSON" },
                        ]}
                      />
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setCreatingProject(false)}
                          className={`px-2 py-0.5 text-[10px] cursor-pointer ${muted}`}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded bg-[#2563EB] px-2 py-0.5 text-[10px] font-medium text-white cursor-pointer"
                        >
                          Create
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Namespace Switcher: Shared Project Workspace vs Isolated Conversation Folder */}
              {conversationFolder && (
                <div className="px-2 pt-2">
                  <div
                    role="tablist"
                    aria-label="Sandbox folder namespace"
                    className={`grid grid-cols-2 rounded-lg p-0.5 text-[10.5px] font-medium ${
                      dark ? "bg-white/[0.05]" : "bg-black/[0.05]"
                    }`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeScope === "workspace"}
                      onClick={() => setActiveScope("workspace")}
                      className={`rounded-md py-1 cursor-pointer transition-colors ${
                        activeScope === "workspace"
                          ? dark
                            ? "bg-white/[0.12] text-white"
                            : "bg-white text-zinc-950 shadow-xs"
                          : muted
                      }`}
                    >
                      Project ({fileCount})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeScope === "conversation"}
                      onClick={() => setActiveScope("conversation")}
                      className={`rounded-md py-1 cursor-pointer transition-colors ${
                        activeScope === "conversation"
                          ? dark
                            ? "bg-white/[0.12] text-white"
                            : "bg-white text-zinc-950 shadow-xs"
                          : muted
                      }`}
                    >
                      Thread ({conversationFolder.files.length})
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between px-2.5 pt-2 pb-1">
                {activeScope === "conversation" && conversationFolder ? (
                  <span className={`text-[10.5px] font-medium uppercase tracking-wider ${muted}`}>
                    Thread ({conversationFolder.files.length})
                  </span>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setExplorerMode("tree")}
                        className={`text-[10.5px] font-medium uppercase tracking-wider cursor-pointer transition-colors ${
                          explorerMode === "tree" ? (dark ? "text-white" : "text-zinc-950") : `${muted} hover:text-current`
                        }`}
                      >
                        Files ({fileCount})
                      </button>
                      <span className={`text-[10px] opacity-35 ${muted}`}>|</span>
                      <button
                        type="button"
                        onClick={() => setExplorerMode("search")}
                        className={`inline-flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wider cursor-pointer transition-colors ${
                          explorerMode === "search" ? "text-sky-400" : `${muted} hover:text-current`
                        }`}
                      >
                        <Search className="h-2.5 w-2.5" />
                        <span>Search</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => void handleDownloadWorkspacePath("", "folder")}
                        title={`Download entire ${projectSlug} project as .zip`}
                        aria-label={`Download ${projectSlug} as ZIP`}
                        data-testid="download-project-zip-btn"
                        className={`rounded p-1 cursor-pointer ${dark ? "text-zinc-400 hover:bg-white/[0.06] hover:text-sky-300" : "text-zinc-500 hover:bg-black/[0.06] hover:text-[#1D4ED8]"}`}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingKind("file");
                          setNewPath("");
                          setCreating((v) => !v);
                        }}
                        title="New file"
                        aria-label="New workspace file"
                        className={`rounded p-1 cursor-pointer ${dark ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white" : "text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"}`}
                      >
                        <FilePlus2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingKind("folder");
                          setNewPath("");
                          setCreating((v) => !v);
                        }}
                        title="New folder"
                        aria-label="New workspace folder"
                        className={`rounded p-1 cursor-pointer ${dark ? "text-zinc-400 hover:bg-white/[0.06] hover:text-white" : "text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"}`}
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>

              {activeScope !== "conversation" && explorerMode === "tree" && (
                <div className="px-2 pb-1.5">
                  <input
                    type="text"
                    value={treeFilterQuery}
                    onChange={(e) => setTreeFilterQuery(e.target.value)}
                    placeholder="Filter files…"
                    className={`w-full rounded-md border px-2 py-1 font-mono text-[11px] outline-none ${subtleDivider} ${
                      dark
                        ? "bg-white/[0.04] text-white placeholder:text-zinc-500"
                        : "bg-white text-zinc-900 placeholder:text-zinc-400"
                    }`}
                  />
                </div>
              )}

              {activeScope !== "conversation" && explorerMode === "search" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runProjectContentSearch(contentSearchQuery);
                  }}
                  className="px-2 pb-1.5 space-y-1"
                >
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={contentSearchQuery}
                      onChange={(e) => setContentSearchQuery(e.target.value)}
                      placeholder="Search project code…"
                      autoFocus
                      className={`min-w-0 flex-1 rounded-md border px-2 py-1 font-mono text-[11px] outline-none ${subtleDivider} ${
                        dark
                          ? "bg-white/[0.05] text-white placeholder:text-zinc-500"
                          : "bg-white text-zinc-900 placeholder:text-zinc-400"
                      }`}
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-[#2563EB] px-2 py-1 text-[10.5px] font-medium text-white cursor-pointer"
                    >
                      Go
                    </button>
                  </div>
                </form>
              )}

              {creating && (
                <form onSubmit={handleSubmitNewFile} className="px-2 pb-2 space-y-1.5">
                  <div className={`text-[10px] font-medium uppercase tracking-wider ${muted}`}>
                    New {creatingKind}
                  </div>
                  <input
                    type="text"
                    value={newPath}
                    onChange={(e) => setNewPath(e.target.value)}
                    placeholder={creatingKind === "folder" ? "src/components" : "src/lib/retry.ts"}
                    autoFocus
                    className={`w-full rounded-md px-2 py-1 font-mono text-[11px] outline-none ${
                      dark ? "bg-white/[0.07] text-white" : "bg-black/[0.05] text-zinc-900"
                    }`}
                  />
                  <div className="flex justify-end gap-1">
                    <button type="button" onClick={() => setCreating(false)} className={`px-2 py-0.5 text-[10px] cursor-pointer ${muted}`}>
                      Cancel
                    </button>
                    <button type="submit" className="rounded bg-[#2563EB] px-2 py-0.5 text-[10px] font-medium text-white cursor-pointer">
                      Create
                    </button>
                  </div>
                </form>
              )}

              {renamingTarget && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const nextRel = renamingTarget.draft.trim().replace(/^\/+|\/+$/g, "");
                    if (nextRel && nextRel !== renamingTarget.oldPath) {
                      onRenamePath?.(renamingTarget.oldPath, nextRel);
                    }
                    setRenamingTarget(null);
                  }}
                  className={`mx-2 mb-2 rounded-lg border p-2 space-y-1.5 ${subtleDivider} ${
                    dark ? "bg-white/[0.05]" : "bg-white"
                  }`}
                >
                  <div className={`text-[10px] font-medium ${muted}`}>
                    Move / Rename {renamingTarget.kind}
                  </div>
                  <input
                    type="text"
                    value={renamingTarget.draft}
                    onChange={(e) =>
                      setRenamingTarget((prev) => (prev ? { ...prev, draft: e.target.value } : null))
                    }
                    autoFocus
                    className={`w-full rounded px-2 py-1 font-mono text-[11px] outline-none ${
                      dark ? "bg-[#0B0B0D] text-white" : "bg-zinc-100 text-zinc-900"
                    }`}
                  />
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setRenamingTarget(null)}
                      className={`px-2 py-0.5 text-[10px] cursor-pointer ${muted}`}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded bg-[#2563EB] px-2 py-0.5 text-[10px] font-medium text-white cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}

              <div className="flex-1 overflow-y-auto px-1.5">
                {activeScope === "conversation" && conversationFolder ? (
                  <div className="space-y-1 py-1">
                    <div className={`px-2 pb-1 text-[10.5px] font-mono truncate ${muted}`}>
                      {conversationFolder.folderSlug}
                    </div>
                    {conversationFolder.files.map((cf) => {
                      const isSel = activeConvFile?.name === cf.name;
                      return (
                        <button
                          key={cf.relativePath}
                          type="button"
                          onClick={() => setSelectedConvFileName(cf.name)}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] cursor-pointer transition-colors ${
                            isSel
                              ? dark
                                ? "bg-white/[0.1] text-white font-medium"
                                : "bg-black/[0.07] text-zinc-950 font-medium"
                              : dark
                                ? "text-[#B4B9C6] hover:bg-white/[0.05] hover:text-white"
                                : "text-zinc-700 hover:bg-black/[0.04]"
                          }`}
                        >
                          <span className="truncate font-mono">{cf.name}</span>
                          <span className={`shrink-0 font-mono text-[10px] ${muted}`}>
                            {cf.sizeLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : explorerMode === "search" ? (
                  <div className="space-y-1 py-1">
                    {searchingContent ? (
                      <div className={`px-2 py-3 text-center font-mono text-[11px] ${muted}`}>
                        Searching workspace…
                      </div>
                    ) : contentSearchHits.length === 0 ? (
                      <div className={`px-2 py-3 text-center font-mono text-[11px] ${muted}`}>
                        {contentSearchQuery.trim() ? "0 matches found" : "Type query & press Go"}
                      </div>
                    ) : (
                      contentSearchHits.map((hit, idx) => (
                        <button
                          key={`${hit.file}-${hit.line}-${idx}`}
                          type="button"
                          onClick={() => {
                            handleOpenFileDirect(hit.file);
                            setJumpToLine({ line: hit.line, column: hit.column, nonce: Date.now() });
                            setMobileExplorerOpen(false);
                          }}
                          className={`w-full rounded-md px-2 py-1.5 text-left cursor-pointer transition-colors ${rowHover}`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                            <span className="truncate font-medium text-sky-400">
                              {hit.file.split("/").pop()}
                            </span>
                            <span className={`shrink-0 text-[10px] tabular-nums ${muted}`}>
                              L{hit.line}
                            </span>
                          </div>
                          <div className={`truncate font-mono text-[10.5px] ${muted}`}>
                            {hit.text.trim()}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                ) : (
                  <IdeFolderTree
                    files={files}
                    directories={directories}
                    gitStatus={gitStatus}
                    filterQuery={treeFilterQuery}
                    activeFilePath={file?.path ?? ""}
                    focusedFolderPath={isDirectoryView ? activeBrowseFolder : focusedFolderPath ?? null}
                    dark={dark}
                    onSelectFile={(p) => {
                      handleOpenFileDirect(p);
                      setMobileExplorerOpen(false);
                    }}
                    onSelectFolder={(folder) => setActiveBrowseFolder(folder)}
                    onCreateFileInFolder={handleStartNewFileInFolder}
                    onCreateSubfolder={handleStartNewFolderInFolder}
                    onRenameOrMove={
                      onRenamePath
                        ? (oldPath, kind) => setRenamingTarget({ oldPath, kind, draft: oldPath })
                        : undefined
                    }
                    onDuplicatePath={
                      onDuplicatePath
                        ? (srcPath) => onDuplicatePath(srcPath)
                        : undefined
                    }
                    onDeletePath={
                      onDeletePath ? (path, kind) => setDeletingTarget({ path, kind }) : undefined
                    }
                    onDropMove={
                      onRenamePath
                        ? (srcPath, destFolder) => {
                            const base = srcPath.split("/").pop() ?? srcPath;
                            const nextDest = destFolder ? `${destFolder}/${base}` : base;
                            if (nextDest !== srcPath) onRenamePath(srcPath, nextDest);
                          }
                        : undefined
                    }
                    onCopyPath={(p) => {
                      navigator.clipboard?.writeText(p).catch(() => {});
                      onNotify(`Copied path ${p}`);
                    }}
                    onDownloadPath={(p, kind) => {
                      void handleDownloadWorkspacePath(p, kind);
                    }}
                  />
                )}
              </div>
            </aside>

            {/* Extendable full-edge split divider between Explorer Tree and Editor */}
            <ResizableSplitDivider
              orientation="vertical"
              dark={dark}
              ariaLabel="Resize file explorer width"
              collapsedEdge={treeWidth === 0 ? "start" : null}
              onDelta={(dx) => setTreeWidth((w) => clampEdgeSplit(w + dx, 460, 24))}
              onReset={() => setTreeWidth(216)}
              className="hidden sm:block"
            />
          </>
        )}

        {/* Right Content: Conversation Folder File Preview OR Interactive Folder Directory View OR Editable Code / Diff View */}
        <div className={`min-w-0 flex-1 overflow-auto ${dark ? "bg-[#0B0B0D]" : "bg-white"}`}>
          {activeScope === "conversation" && conversationFolder && activeConvFile ? (
            <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className={`flex flex-wrap items-center gap-1.5 font-mono text-[11px] ${muted}`}>
                    <span>{conversationFolder.projectSlug}</span>
                    <ChevronRight className="h-3 w-3 opacity-60" />
                    <span>conversations</span>
                    <ChevronRight className="h-3 w-3 opacity-60" />
                    <span className="truncate">{conversationFolder.folderSlug}</span>
                  </div>
                  <h3 className="mt-1 font-mono text-[14px] font-semibold">
                    {activeConvFile.name}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[10.5px] uppercase ${
                      dark ? "bg-white/[0.06] text-sky-300" : "bg-sky-50 text-[#1D4ED8]"
                    }`}
                  >
                    {activeConvFile.kind}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(activeConvFile.previewContent);
                      onNotify(`Copied ${activeConvFile.name}`);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      dark
                        ? "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                        : "border-black/[0.1] bg-white text-zinc-700 hover:bg-black/[0.04]"
                    }`}
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
              <pre
                className={`overflow-x-auto rounded-xl border p-4 font-mono text-[12px] leading-relaxed ${
                  dark
                    ? "border-white/[0.08] bg-[#111217] text-[#DCE0EA]"
                    : "border-black/[0.08] bg-[#FAF9F7] text-[#181B22]"
                }`}
              >
                {activeConvFile.previewContent}
              </pre>
            </div>
          ) : isDirectoryView ? (
            <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8 sm:py-7 space-y-5">
              {/* Folder Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      dark ? "bg-white/[0.06] text-sky-400" : "bg-sky-50 text-[#134A6B]"
                    }`}
                  >
                    <FolderOpen className="h-4.5 w-4.5" strokeWidth={1.7} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-semibold tracking-tight">
                      {currentFolderLabel}
                    </h2>
                    <div className={`flex items-center gap-2 text-[11.5px] ${muted}`}>
                      <span>
                        {currentFolderEntries.folders.length}{" "}
                        {currentFolderEntries.folders.length === 1 ? "folder" : "folders"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {currentFolderStats?.fileCount ?? 0}{" "}
                        {currentFolderStats?.fileCount === 1 ? "file" : "files"}
                      </span>
                      {(currentFolderStats?.modifiedCount ?? 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={dark ? "text-amber-400" : "text-amber-700"}>
                            {currentFolderStats?.modifiedCount} modified
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDownloadWorkspacePath(activeBrowseFolder ?? "", "folder")}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer transition-colors ${subtleDivider} ${rowHover}`}
                  >
                    <Download className="h-3.5 w-3.5 text-sky-400" />
                    <span>Download ZIP</span>
                  </button>
                  {parentOfBrowsingFolder !== null && (
                    <button
                      type="button"
                      onClick={() => setActiveBrowseFolder(parentOfBrowsingFolder)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium cursor-pointer transition-colors ${rowHover} ${muted} hover:text-current`}
                    >
                      <ArrowUpLeft className="h-3.5 w-3.5" />
                      <span>Up to {parentOfBrowsingFolder.split("/").pop() || activeProject?.name || "root"}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Inline New File form if opened inside this folder */}
              {creating && !showSidebarTree && (
                <form
                  onSubmit={handleSubmitNewFile}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 ${
                    dark ? "bg-white/[0.04]" : "bg-black/[0.03]"
                  }`}
                >
                  <input
                    type="text"
                    value={newPath}
                    onChange={(e) => setNewPath(e.target.value)}
                    placeholder="filename.ts"
                    autoFocus
                    className="min-w-0 flex-1 bg-transparent font-mono text-[12px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className={`px-2 py-1 text-[11.5px] cursor-pointer ${muted}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#2563EB] px-3 py-1 text-[11.5px] font-medium text-white cursor-pointer"
                  >
                    Create
                  </button>
                </form>
              )}

              {/* Clean Wall-Free Directory Contents List */}
              <div className="space-y-0.5">
                {parentOfBrowsingFolder !== null && (
                  <button
                    type="button"
                    onClick={() => setActiveBrowseFolder(parentOfBrowsingFolder)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] cursor-pointer transition-colors ${rowHover} ${muted}`}
                  >
                    <ArrowUpLeft className="h-4 w-4 shrink-0 opacity-75" />
                    <span className="font-mono text-[12.5px]">..</span>
                    <span className="ml-auto text-[11px] opacity-75">Parent folder</span>
                  </button>
                )}

                {currentFolderEntries.folders.map((folderPath) => {
                  const name = folderPath.split("/").pop() ?? folderPath;
                  const summary = getFolderSummary(files, folderPath);
                  return (
                    <button
                      key={folderPath}
                      type="button"
                      onClick={() => setActiveBrowseFolder(folderPath)}
                      className={`group flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left cursor-pointer transition-colors ${rowHover}`}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Folder
                          className="h-4 w-4 shrink-0 text-sky-400"
                          strokeWidth={1.7}
                        />
                        <span className="truncate text-[13px] font-medium">{name}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5">
                        {summary.modifiedCount > 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Contains modified files" />
                        )}
                        <span className={`font-mono text-[11px] tabular-nums ${muted}`}>
                          {summary.fileCount} {summary.fileCount === 1 ? "file" : "files"}
                        </span>
                        <ChevronRight className={`h-3.5 w-3.5 opacity-50 transition-transform group-hover:translate-x-0.5 ${muted}`} />
                      </span>
                    </button>
                  );
                })}

                {currentFolderEntries.files.map((fp) => {
                  const name = fp.split("/").pop() ?? fp;
                  const entry = files[fp];
                  const modified = entry && entry.content !== entry.originalContent;
                  const entryDiff = modified
                    ? computeUnifiedDiff(entry.originalContent, entry.content)
                    : null;
                  const lines = entry ? entry.content.split("\n").length : 0;

                  return (
                    <button
                      key={fp}
                      type="button"
                      onClick={() => handleOpenFileDirect(fp)}
                      className={`group flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left cursor-pointer transition-colors ${rowHover}`}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <FileTypeIcon path={fp} size={15} dark={dark} />
                        <span className="truncate font-mono text-[12.5px] font-medium">
                          {name}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums">
                        {entryDiff && (
                          <span className="space-x-1">
                            <span className={dark ? "text-emerald-400" : "text-emerald-700"}>
                              +{entryDiff.additions}
                            </span>
                            <span className={dark ? "text-rose-400" : "text-rose-700"}>
                              -{entryDiff.deletions}
                            </span>
                          </span>
                        )}
                        <span className={muted}>{lines} lines</span>
                      </span>
                    </button>
                  );
                })}

                {currentFolderEntries.folders.length === 0 && currentFolderEntries.files.length === 0 && (
                  <div className={`py-10 text-center text-[12.5px] ${muted}`}>
                    This folder is empty.
                  </div>
                )}
              </div>
            </div>
          ) : file &&
            (activeMediaKind === "image" ||
              activeMediaKind === "video" ||
              activeMediaKind === "audio" ||
              activeMediaKind === "pdf") ? (
            <WorkspaceMediaViewer
              dark={dark}
              projectSlug={projectSlug}
              file={file}
              kind={activeMediaKind}
              onAskAgent={onRunAgentPrompt ?? onInsertToComposer}
            />
          ) : file && diffView ? (
            <div className="font-mono text-[12px] leading-6 py-2">
              {diff.lines.map((line, idx) => (
                <div
                  key={idx}
                  className={`flex px-3 ${
                    line.type === "add"
                      ? dark
                        ? "bg-emerald-500/12 text-emerald-300"
                        : "bg-emerald-50 text-emerald-900"
                      : line.type === "del"
                        ? dark
                          ? "bg-rose-500/12 text-rose-300"
                          : "bg-rose-50 text-rose-900"
                        : dark
                          ? "text-zinc-400"
                          : "text-zinc-600"
                  }`}
                >
                  <span className={`w-8 shrink-0 select-none text-right pr-2 tabular-nums ${muted}`}>
                    {line.oldLine ?? ""}
                  </span>
                  <span className={`w-8 shrink-0 select-none text-right pr-3 tabular-nums ${muted}`}>
                    {line.newLine ?? ""}
                  </span>
                  <span className="w-4 shrink-0 select-none font-semibold">
                    {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}
                  </span>
                  <span className="whitespace-pre">{line.content}</span>
                </div>
              ))}
            </div>
          ) : file && activeMediaKind === "html" && effectiveStageView === "preview" ? (
            <WorkspaceHtmlPreviewPane
              dark={dark}
              projectSlug={projectSlug}
              file={file}
              isDirty={isDirty}
            />
          ) : file && activeMediaKind === "svg" && effectiveStageView === "preview" ? (
            <WorkspaceMediaViewer
              dark={dark}
              projectSlug={projectSlug}
              file={file}
              kind="svg"
              onAskAgent={onRunAgentPrompt ?? onInsertToComposer}
            />
          ) : file && activeMediaKind === "markdown" && effectiveStageView === "preview" ? (
            <WorkspaceMarkdownPreviewPane
              dark={dark}
              projectSlug={projectSlug}
              file={file}
            />
          ) : file && isRichPreviewable && effectiveStageView === "split" ? (
            <div className="grid h-full min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
              <div className="min-h-0 flex flex-col overflow-hidden">
                <CodeMirrorSurface
                  filePath={file.path}
                  value={file.content}
                  dark={dark}
                  jumpToLine={jumpToLine}
                  externalFindOpen={editorFindOpen}
                  onToggleFind={setEditorFindOpen}
                  comments={activeFileComments}
                  allProjectCommentCount={openProjectComments.length}
                  onAddComment={handleAddInlineComment}
                  onResolveComment={handleResolveInlineComment}
                  onDeleteComment={handleDeleteInlineComment}
                  onAskAgentSelection={handleAskAgentSelection}
                  onPinSelectionToChat={onInsertToComposer}
                  onSendAllCommentsToAgent={handleSendAllCommentsToAgent}
                  onChange={(next) => onUpdateFile(file.path, next)}
                />
              </div>
              <div className="min-h-0 flex flex-col overflow-hidden">
                {activeMediaKind === "html" ? (
                  <WorkspaceHtmlPreviewPane
                    dark={dark}
                    projectSlug={projectSlug}
                    file={file}
                    isDirty={isDirty}
                  />
                ) : activeMediaKind === "markdown" ? (
                  <WorkspaceMarkdownPreviewPane
                    dark={dark}
                    projectSlug={projectSlug}
                    file={file}
                  />
                ) : (
                  <WorkspaceMediaViewer
                    dark={dark}
                    projectSlug={projectSlug}
                    file={file}
                    kind="svg"
                    onAskAgent={onRunAgentPrompt ?? onInsertToComposer}
                  />
                )}
              </div>
            </div>
          ) : file && splitCodeFilePath && files[splitCodeFilePath] && !files[splitCodeFilePath].isBinary ? (
            <div className="grid h-full min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
              <div className="min-h-0 flex flex-col overflow-hidden">
                <CodeMirrorSurface
                  filePath={file.path}
                  value={file.content}
                  dark={dark}
                  jumpToLine={jumpToLine}
                  externalFindOpen={editorFindOpen}
                  onToggleFind={setEditorFindOpen}
                  comments={activeFileComments}
                  allProjectCommentCount={openProjectComments.length}
                  onAddComment={handleAddInlineComment}
                  onResolveComment={handleResolveInlineComment}
                  onDeleteComment={handleDeleteInlineComment}
                  onAskAgentSelection={handleAskAgentSelection}
                  onPinSelectionToChat={onInsertToComposer}
                  onSendAllCommentsToAgent={handleSendAllCommentsToAgent}
                  onChange={(next) => onUpdateFile(file.path, next)}
                />
              </div>
              <div className="min-h-0 flex flex-col overflow-hidden">
                <div
                  className={`flex h-8 shrink-0 items-center justify-between gap-2 border-b px-2.5 text-[11px] ${
                    dark ? "border-white/[0.08] bg-[#101218] text-zinc-300" : "border-zinc-200 bg-zinc-50 text-zinc-700"
                  }`}
                >
                  <select
                    aria-label="Select right split file"
                    value={splitCodeFilePath}
                    onChange={(e) => setSplitCodeFilePath(e.target.value)}
                    className={`min-w-0 max-w-[240px] truncate rounded border px-1.5 py-0.5 font-mono text-[11px] outline-none cursor-pointer ${
                      dark ? "border-white/10 bg-[#0B0C0F] text-zinc-200" : "border-zinc-300 bg-white text-zinc-800"
                    }`}
                  >
                    {Object.keys(files)
                      .filter((p: string) => files[p] && !files[p].isBinary)
                      .map((p: string) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setSplitCodeFilePath(null)}
                    aria-label="Close split editor"
                    className="rounded p-1 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <CodeMirrorSurface
                  filePath={files[splitCodeFilePath].path}
                  value={files[splitCodeFilePath].content}
                  dark={dark}
                  onChange={(next) => onUpdateFile(splitCodeFilePath, next)}
                />
              </div>
            </div>
          ) : file ? (
            <CodeMirrorSurface
              filePath={file.path}
              value={file.content}
              dark={dark}
              jumpToLine={jumpToLine}
              externalFindOpen={editorFindOpen}
              onToggleFind={setEditorFindOpen}
              comments={activeFileComments}
              allProjectCommentCount={openProjectComments.length}
              onAddComment={handleAddInlineComment}
              onResolveComment={handleResolveInlineComment}
              onDeleteComment={handleDeleteInlineComment}
              onAskAgentSelection={handleAskAgentSelection}
              onPinSelectionToChat={onInsertToComposer}
              onSendAllCommentsToAgent={handleSendAllCommentsToAgent}
              onChange={(next) => onUpdateFile(file.path, next)}
            />
          ) : null}
        </div>
      </div>

      {/* Delete Safeguard Confirmation Modal */}
      {deletingTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete"
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 space-y-3 shadow-2xl ${
              dark
                ? "border-white/[0.12] bg-[#14151B] text-white"
                : "border-zinc-200 bg-white text-zinc-900"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="min-w-0">
                <h3 className="text-[13.5px] font-semibold">
                  Delete {deletingTarget.kind === "folder" ? "folder" : "file"}?
                </h3>
                <p className={`mt-1 text-[12px] leading-relaxed ${muted}`}>
                  This permanently removes{" "}
                  <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px]">
                    {deletingTarget.path}
                  </code>{" "}
                  from the isolated workspace.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingTarget(null)}
                className={`rounded-lg px-3 py-1.5 text-[12px] font-medium cursor-pointer ${
                  dark ? "bg-white/[0.07] hover:bg-white/[0.12]" : "bg-zinc-100 hover:bg-zinc-200"
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = deletingTarget.path;
                  setDeletingTarget(null);
                  onDeletePath?.(target);
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
