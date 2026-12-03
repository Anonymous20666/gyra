"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Drawer } from "vaul";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { tags } from "@lezer/highlight";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  CopyPlus,
  CornerLeftUp,
  Download,
  FileDiff,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  HardDrive,
  Link2,
  MoreVertical,
  PencilLine,
  RefreshCw,
  Search,
  Space,
  Trash2,
  UnfoldVertical,
  X,
} from "lucide-react";
import type { DiffFile, VirtualFile } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { FileTypeIcon } from "../antigravity/FileTypeIcon";

const obsidianHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: "#7DD3FC" },
  { tag: [tags.string, tags.special(tags.string)], color: "#6EE7B7" },
  { tag: [tags.number, tags.bool, tags.null], color: "#FCD34D" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#52525B", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#93C5FD" },
  { tag: [tags.typeName, tags.className, tags.tagName], color: "#FDBA74" },
  { tag: [tags.attributeName, tags.propertyName], color: "#E4E4E7" },
  { tag: [tags.operator, tags.punctuation], color: "#A1A1AA" },
]);

const obsidianTheme = EditorView.theme(
  {
    "&": {
      backgroundColor: "#0B0B0D",
      color: "#E4E4E7",
      fontFamily: 'var(--font-gyra-mono), "JetBrains Mono", monospace',
      fontSize: "12px",
      height: "100%",
    },
    ".cm-scroller": { overflow: "auto", lineHeight: "1.65" },
    ".cm-content": { padding: "12px 0", caretColor: "#38BDF8" },
    ".cm-gutters": {
      backgroundColor: "#0B0B0D",
      color: "#52525B",
      borderRight: "1px solid rgba(255,255,255,0.06)",
      paddingRight: "6px",
      minWidth: "40px",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(56, 189, 248, 0.08)",
      color: "#7DD3FC",
    },
    ".cm-activeLine": { backgroundColor: "rgba(56, 189, 248, 0.06)" },
    ".cm-streaming-line": {
      backgroundColor: "rgba(56, 189, 248, 0.14)",
      boxShadow: "inset 2px 0 0 #38BDF8",
    },
    ".cm-selectionBackground": { backgroundColor: "rgba(56, 189, 248, 0.22) !important" },
    ".cm-cursor": { borderLeftColor: "#38BDF8", borderLeftWidth: "2px" },
  },
  { dark: true },
);

function createActiveLinePlugin(targetLine?: number) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = this.build(update.view);
        }
      }
      build(view: EditorView) {
        if (!targetLine || targetLine < 1 || targetLine > view.state.doc.lines) {
          return Decoration.none;
        }
        const builder = new RangeSetBuilder<Decoration>();
        const line = view.state.doc.line(targetLine);
        builder.add(line.from, line.from, Decoration.line({ class: "cm-streaming-line" }));
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations },
  );
}

function getLangExtension(lang: VirtualFile["language"]) {
  switch (lang) {
    case "css":
      return css();
    case "json":
      return json();
    case "tsx":
      return javascript({ jsx: true, typescript: true });
    default:
      return javascript({ typescript: true });
  }
}

interface FolderNode {
  name: string;
  path: string;
  children: Map<string, FolderNode>;
  files: VirtualFile[];
}

function buildFileTree(files: VirtualFile[]): FolderNode {
  const root: FolderNode = { name: "", path: "", children: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    let node = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const dir = parts[i];
      const nextPath = node.path ? `${node.path}/${dir}` : dir;
      if (!node.children.has(dir)) {
        node.children.set(dir, { name: dir, path: nextPath, children: new Map(), files: [] });
      }
      node = node.children.get(dir)!;
    }
    node.files.push(file);
  }
  return root;
}

function TreeBranch({
  node,
  depth,
  activePath,
  forceOpen,
  onSelectFile,
  onDeleteFile,
}: {
  node: FolderNode;
  depth: number;
  activePath: string | null;
  forceOpen: boolean | null;
  onSelectFile: (p: string) => void;
  onDeleteFile: (p: string) => void;
}) {
  const [localOpen, setLocalOpen] = useState(true);
  const open = forceOpen !== null ? forceOpen : localOpen;
  const dirs = Array.from(node.children.values()).sort((a, b) => a.name.localeCompare(b.name));
  const sortedFiles = [...node.files].sort((a, b) => a.path.localeCompare(b.path));

  return (
    <div>
      {node.name && (
        <button
          type="button"
          onClick={() => setLocalOpen(!open)}
          style={{ paddingLeft: `${depth * 12 + 10}px` }}
          className="flex w-full items-center gap-1.5 py-1.5 pr-3 text-left text-[12px] text-zinc-300 hover:bg-white/[0.04] cursor-pointer"
        >
          {open ? (
            <ChevronDown className="h-3 w-3 text-zinc-500 shrink-0" />
          ) : (
            <ChevronRight className="h-3 w-3 text-zinc-500 shrink-0" />
          )}
          {open ? (
            <FolderOpen className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
          ) : (
            <Folder className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          )}
          <span className="truncate font-mono text-[11.5px]">{node.name}</span>
        </button>
      )}
      {open && (
        <>
          {dirs.map((d) => (
            <TreeBranch
              key={d.path}
              node={d}
              depth={node.name ? depth + 1 : depth}
              activePath={activePath}
              forceOpen={forceOpen}
              onSelectFile={onSelectFile}
              onDeleteFile={onDeleteFile}
            />
          ))}
          {sortedFiles.map((file) => {
            const isSelected = activePath === file.path;
            const shortName = file.path.split("/").pop() ?? file.path;
            return (
              <div
                key={file.path}
                style={{ paddingLeft: `${(node.name ? depth + 1 : depth) * 12 + 18}px` }}
                className={`group flex w-full items-center justify-between gap-1.5 py-1.5 pr-2 transition-colors ${
                  isSelected
                    ? "bg-white/[0.08] text-zinc-50"
                    : "text-zinc-400 hover:bg-white/[0.035] hover:text-zinc-200"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectFile(file.path)}
                  className="inline-flex flex-1 items-center gap-1.5 min-w-0 text-left cursor-pointer"
                >
                  <FileTypeIcon filePath={file.path} />
                  <span className="truncate font-mono text-[11.5px]">{shortName}</span>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {file.additions ? (
                    <span className="font-mono text-[10px] text-emerald-400 tabular-nums">
                      +{file.additions}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onDeleteFile(file.path)}
                    title={`Delete ${shortName}`}
                    aria-label={`Delete ${shortName}`}
                    className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

/**
 * Antigravity Single-Edit Inline Diff View with collapsible "+N more lines" hunk folds,
 * emerald/rose gutter accents, whitespace filtering, and search highlighting (Screenshots 8 & 9).
 */
function SingleEditDiffView({
  file,
  diff,
  expandAll,
  hideWhitespace,
  searchQuery,
}: {
  file: VirtualFile;
  diff?: DiffFile;
  expandAll: boolean;
  hideWhitespace: boolean;
  searchQuery: string;
}) {
  const [expandedFolds, setExpandedFolds] = useState<Record<string, boolean>>({});

  // Build unified lines with real fold gaps if full file lines exceed diff hunk
  const rows = useMemo(() => {
    const sourceLines = diff
      ? diff.lines
      : file.content.split("\n").map((content, i) => ({
          type: (file.modified && i < 6 ? "add" : "context") as "add" | "del" | "context",
          oldLine: file.modified && i < 6 ? undefined : i + 1,
          newLine: i + 1,
          content,
        }));

    const filtered = hideWhitespace
      ? sourceLines.filter((l) => l.type === "context" || l.content.trim().length > 0)
      : sourceLines;

    if (expandAll || filtered.length <= 16) {
      return filtered.map((line, idx) => ({ kind: "line" as const, id: `l-${idx}`, line }));
    }

    // Group long stretches of unchanged context into clickable "+N more lines" folds!
    const out: Array<
      | { kind: "line"; id: string; line: (typeof filtered)[number] }
      | { kind: "fold"; id: string; hidden: typeof filtered }
    > = [];
    let buffer: typeof filtered = [];

    const flushBuffer = (key: string) => {
      if (buffer.length <= 5) {
        buffer.forEach((line, idx) => out.push({ kind: "line", id: `${key}-${idx}`, line }));
      } else {
        out.push({ kind: "line", id: `${key}-head0`, line: buffer[0] });
        out.push({ kind: "line", id: `${key}-head1`, line: buffer[1] });
        const middle = buffer.slice(2, -2);
        out.push({ kind: "fold", id: `fold-${key}`, hidden: middle });
        out.push({ kind: "line", id: `${key}-tail0`, line: buffer[buffer.length - 2] });
        out.push({ kind: "line", id: `${key}-tail1`, line: buffer[buffer.length - 1] });
      }
      buffer = [];
    };

    filtered.forEach((line, idx) => {
      if (line.type === "context") {
        buffer.push(line);
      } else {
        if (buffer.length > 0) flushBuffer(`ctx-${idx}`);
        out.push({ kind: "line", id: `chg-${idx}`, line });
      }
    });
    if (buffer.length > 0) flushBuffer("ctx-end");
    return out;
  }, [diff, file, expandAll, hideWhitespace]);

  const q = searchQuery.trim().toLowerCase();

  const renderCode = (content: string) => {
    if (!q) return content;
    const idx = content.toLowerCase().indexOf(q);
    if (idx < 0) return content;
    return (
      <>
        {content.slice(0, idx)}
        <mark className="rounded bg-amber-400/35 px-0.5 text-amber-100">
          {content.slice(idx, idx + q.length)}
        </mark>
        {content.slice(idx + q.length)}
      </>
    );
  };

  return (
    <div className="h-full overflow-auto bg-[#0B0B0D] py-2 font-mono text-[12px] leading-[1.65] gyra-scroll">
      {rows.map((entry) => {
        if (entry.kind === "fold") {
          const isOpen = expandedFolds[entry.id];
          if (isOpen) {
            return entry.hidden.map((line, i) => (
              <div key={`${entry.id}-h-${i}`} className="flex px-3 text-zinc-400">
                <span className="w-9 shrink-0 select-none text-right pr-3 text-zinc-600 tabular-nums">
                  {line.newLine ?? line.oldLine ?? ""}
                </span>
                <span className="whitespace-pre">{renderCode(line.content)}</span>
              </div>
            ));
          }
          return (
            <div
              key={entry.id}
              className="my-1 flex items-center justify-center gap-2 border-y border-white/[0.06] bg-[#111114] py-1"
            >
              <button
                type="button"
                onClick={() =>
                  setExpandedFolds((prev) => ({ ...prev, [entry.id]: true }))
                }
                className="rounded-md border border-white/10 bg-[#1A1A1E] px-2.5 py-0.5 font-mono text-[10.5px] text-zinc-300 hover:border-white/25 hover:text-white cursor-pointer"
              >
                +{entry.hidden.length} more lines
              </button>
            </div>
          );
        }

        const { line } = entry;
        const isAdd = line.type === "add";
        const isDel = line.type === "del";

        return (
          <div
            key={entry.id}
            className={`flex px-3 ${
              isAdd
                ? "bg-emerald-500/[0.13] text-emerald-100 border-l-2 border-emerald-400"
                : isDel
                  ? "bg-rose-500/[0.13] text-rose-100 border-l-2 border-rose-400"
                  : "text-zinc-300 border-l-2 border-transparent"
            }`}
          >
            <span className="w-9 shrink-0 select-none text-right pr-3 text-zinc-600 tabular-nums">
              {isDel ? line.oldLine ?? "" : line.newLine ?? line.oldLine ?? ""}
            </span>
            <span className="whitespace-pre">{renderCode(line.content)}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Antigravity Professional IDE File, Single-Edit Diff & Folder Experience.
 * Matches Screenshots 6, 8, and 9 with:
 * - File tabs + Breadcrumb + Single-edit diff toggle
 * - ⋮ File Options Sheet/Menu (Expand Diffs, Hide Whitespace Changes, Copy Content, Download File, Copy Path, Search)
 * - Live inline Find-in-File bar
 * - Slide-over Nested Folder Tree with New File, New Folder, Expand/Collapse All, Delete
 */
export function CodeMirrorPane() {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const scrubIndex = useCodingStore((s) => s.scrubIndex);
  const humanTakeover = useCodingStore((s) => s.humanTakeover);
  const setActiveFilePath = useCodingStore((s) => s.setActiveFilePath);
  const updateFileContent = useCodingStore((s) => s.updateFileContent);
  const upsertFile = useCodingStore((s) => s.upsertFile);
  const deleteFile = useCodingStore((s) => s.deleteFile);
  const renameFile = useCodingStore((s) => s.renameFile);
  const duplicateFile = useCodingStore((s) => s.duplicateFile);
  const switchVpsProject = useCodingStore((s) => s.switchVpsProject);
  const vpsProjects = useCodingStore((s) => s.vpsProjects);
  const activeProjectId = useCodingStore((s) => s.activeProjectId);

  const [treeDrawerOpen, setTreeDrawerOpen] = useState(false);
  const [crumbPopoverDir, setCrumbPopoverDir] = useState<string | null>(null); // "__vps_root__" | "" (project root) | "src/app"
  const [folderViewDir, setFolderViewDir] = useState<string | null>(null); // Full-pane VPS directory view
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const crumbBarRef = useRef<HTMLDivElement | null>(null);
  const setActiveArtifactId = useCodingStore((s) => s.setActiveArtifactId);
  const artifacts = snapshot.artifacts ?? [];
  const activeArtifact =
    artifacts.find((a) => a.id === snapshot.activeArtifactId) ?? null;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [diffMode, setDiffMode] = useState(false);
  const [expandDiffs, setExpandDiffs] = useState(false);
  const [hideWhitespace, setHideWhitespace] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [isDesktopViewport, setIsDesktopViewport] = useState(true);

  // Folder explorer professional IDE creation state
  const [creatingKind, setCreatingKind] = useState<"file" | "folder" | null>(null);
  const [createDraft, setCreateDraft] = useState("");
  const [forceTreeOpen, setForceTreeOpen] = useState<boolean | null>(null);

  const optionsRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const activePathRef = useRef<string | null>(null);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktopViewport(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        optionsOpen &&
        isDesktopViewport &&
        optionsRef.current &&
        !optionsRef.current.contains(e.target as Node)
      ) {
        setOptionsOpen(false);
      }
      if (
        crumbPopoverDir !== null &&
        crumbBarRef.current &&
        !crumbBarRef.current.contains(e.target as Node)
      ) {
        setCrumbPopoverDir(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [optionsOpen, isDesktopViewport, crumbPopoverDir]);

  const activeProject =
    vpsProjects.find((p) => p.id === activeProjectId) ?? vpsProjects[0];

  const fileList = useMemo(
    () => Object.values(snapshot.files).sort((a, b) => a.path.localeCompare(b.path)),
    [snapshot.files],
  );
  const tree = useMemo(() => buildFileTree(fileList), [fileList]);

  const activeFile =
    (snapshot.activeFilePath && snapshot.files[snapshot.activeFilePath]) ||
    fileList[0] ||
    null;

  const activeDiff = useMemo(
    () => snapshot.diffs.find((d) => d.path === activeFile?.path),
    [snapshot.diffs, activeFile?.path],
  );

  const editable = humanTakeover && scrubIndex === null;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 1800);
  };

  // Match count for in-file Search bar
  const searchMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !activeFile) return 0;
    return activeFile.content
      .split("\n")
      .filter((line) => line.toLowerCase().includes(q)).length;
  }, [searchQuery, activeFile]);

  // Mount CodeMirror 6 when not in single-edit diff view, artifact view, or full-pane folder view
  useEffect(() => {
    if (diffMode || activeArtifact || folderViewDir !== null) {
      viewRef.current?.destroy();
      viewRef.current = null;
      return;
    }

    const host = containerRef.current;
    if (!host || !activeFile) return;

    const existing = viewRef.current;
    if (
      existing &&
      activePathRef.current === activeFile.path &&
      existing.state.facet(EditorView.editable) === editable &&
      !activeFile.isStreaming
    ) {
      const currentDoc = existing.state.doc.toString();
      if (currentDoc !== activeFile.content) {
        existing.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: activeFile.content },
        });
      }
      return;
    }

    if (existing) {
      existing.destroy();
      viewRef.current = null;
    }

    activePathRef.current = activeFile.path;

    const state = EditorState.create({
      doc: activeFile.content,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        getLangExtension(activeFile.language),
        syntaxHighlighting(obsidianHighlight),
        obsidianTheme,
        EditorView.editable.of(editable),
        EditorState.readOnly.of(!editable),
        createActiveLinePlugin(activeFile.activeLine),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && editable) {
            updateFileContent(activeFile.path, update.state.doc.toString(), {
              modified: true,
            });
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    if (activeFile.activeLine && activeFile.activeLine <= state.doc.lines) {
      const lineObj = state.doc.line(activeFile.activeLine);
      view.dispatch({ effects: EditorView.scrollIntoView(lineObj.from, { y: "center" }) });
    }
    viewRef.current = view;
  }, [
    diffMode,
    activeArtifact?.id,
    folderViewDir,
    activeFile?.path,
    activeFile?.language,
    activeFile?.activeLine,
    activeFile?.isStreaming,
    activeFile?.content,
    editable,
    updateFileContent,
  ]);

  useEffect(() => {
    return () => {
      viewRef.current?.destroy();
      viewRef.current = null;
    };
  }, []);

  const handleCopyContent = () => {
    if (!activeFile) return;
    void navigator.clipboard?.writeText(activeFile.content);
    setOptionsOpen(false);
    showToast("Copied file content");
  };

  const handleCopyPath = () => {
    if (!activeFile) return;
    const full = `${activeProject?.rootPath ?? "/srv/workspaces"}/${activeFile.path}`;
    void navigator.clipboard?.writeText(full);
    setOptionsOpen(false);
    showToast("Copied path");
  };

  const handleDownloadFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeFile.path.split("/").pop() ?? "file.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setOptionsOpen(false);
    showToast("Downloaded file");
  };

  const handleCreateEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = createDraft.trim().replace(/^\/+/, "");
    if (!cleaned || !creatingKind) return;
    const targetPath =
      creatingKind === "folder" ? `${cleaned.replace(/\/+$/, "")}/index.ts` : cleaned;
    const ext = targetPath.split(".").pop()?.toLowerCase();
    const lang =
      ext === "tsx" || ext === "jsx"
        ? "tsx"
        : ext === "sql"
          ? "sql"
          : ext === "css"
            ? "css"
            : ext === "json"
              ? "json"
              : ext === "md"
                ? "md"
                : "ts";
    upsertFile({
      path: targetPath,
      language: lang,
      content: `// Created in ${activeProject?.rootPath ?? "/srv/workspaces"}/${targetPath}\nexport {};\n`,
      modified: true,
      additions: 2,
    });
    setActiveFilePath(targetPath);
    setCreateDraft("");
    setCreatingKind(null);
    showToast(`Created ${targetPath}`);
  };

  const currentPathForCrumbs =
    folderViewDir !== null ? folderViewDir : activeFile?.path ?? "";
  const relativeSegments = currentPathForCrumbs.split("/").filter(Boolean);

  // Resolve direct child folders & files for any directory prefix inside this VPS workspace
  const getDirectoryEntries = (dirPrefix: string) => {
    const cleanDir = dirPrefix.replace(/^\/+|\/+$/g, "");
    const folderSet = new Set<string>();
    const directFiles: VirtualFile[] = [];

    for (const file of fileList) {
      const p = file.path.replace(/^\/+/, "");
      if (cleanDir === "") {
        const idx = p.indexOf("/");
        if (idx === -1) {
          directFiles.push(file);
        } else {
          folderSet.add(p.slice(0, idx));
        }
      } else if (p.startsWith(`${cleanDir}/`)) {
        const rest = p.slice(cleanDir.length + 1);
        const idx = rest.indexOf("/");
        if (idx === -1) {
          directFiles.push(file);
        } else {
          folderSet.add(`${cleanDir}/${rest.slice(0, idx)}`);
        }
      }
    }

    return {
      folders: Array.from(folderSet).sort(),
      files: directFiles.sort((a, b) => a.path.localeCompare(b.path)),
    };
  };

  const handleOpenInFolder = (dirPath: string, kind: "file" | "folder") => {
    setCrumbPopoverDir(null);
    setTreeDrawerOpen(true);
    setCreatingKind(kind);
    const prefix = dirPath ? `${dirPath.replace(/\/+$/, "")}/` : "";
    setCreateDraft(prefix);
  };

  const optionItems = [
    {
      id: "expand",
      label: expandDiffs ? "Collapse Diffs" : "Expand Diffs",
      Icon: UnfoldVertical,
      run: () => {
        setDiffMode(true);
        setExpandDiffs((v) => !v);
        setOptionsOpen(false);
      },
    },
    {
      id: "ws",
      label: hideWhitespace ? "Show Whitespace Changes" : "Hide Whitespace Changes",
      Icon: Space,
      run: () => {
        setDiffMode(true);
        setHideWhitespace((v) => !v);
        setOptionsOpen(false);
      },
    },
    {
      id: "copy-content",
      label: "Copy Content",
      Icon: Copy,
      run: handleCopyContent,
    },
    {
      id: "download",
      label: "Download File",
      Icon: Download,
      run: handleDownloadFile,
    },
    {
      id: "copy-path",
      label: "Copy Path",
      Icon: Link2,
      run: handleCopyPath,
    },
    {
      id: "search",
      label: "Search",
      Icon: Search,
      run: () => {
        setSearchOpen(true);
        setOptionsOpen(false);
      },
    },
  ];

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[#0B0B0D]">
      {/* Open File Tabs + Antigravity Artifact Tabs */}
      {(fileList.length > 0 || artifacts.length > 0) && (
        <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.06] bg-[#111113] px-2 gyra-scroll">
          {fileList.map((file) => {
            const isActive = !activeArtifact && activeFile?.path === file.path;
            const shortName = file.path.split("/").pop() ?? file.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => {
                  setActiveArtifactId(null);
                  setFolderViewDir(null);
                  setActiveFilePath(file.path);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#1C1C20] text-zinc-100 border border-white/10"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                <FileTypeIcon filePath={file.path} className="h-3 w-3" />
                <span>{shortName}</span>
                {diffMode && isActive && (
                  <span className="text-[10px] text-zinc-500">(single edit)</span>
                )}
              </button>
            );
          })}

          {artifacts.map((art) => {
            const isActive = activeArtifact?.id === art.id;
            return (
              <button
                key={art.id}
                type="button"
                onClick={() => setActiveArtifactId(art.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#1C1C20] text-zinc-100 border border-white/10"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                <FileText className="h-3 w-3 text-zinc-400" />
                <span>{art.title}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Real VPS Interactive Breadcrumb Path Bar + Directory Navigator Popover */}
      <div
        ref={crumbBarRef}
        className="relative flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0D0D0F] px-2.5"
      >
        <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto font-mono text-[11px] text-zinc-400 gyra-scroll">
          {/* VPS Root segment (`/srv/workspaces`) */}
          <button
            type="button"
            onClick={() =>
              setCrumbPopoverDir((cur) => (cur === "__vps_root__" ? null : "__vps_root__"))
            }
            title="Switch isolated VPS workspace directory"
            className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
              crumbPopoverDir === "__vps_root__"
                ? "bg-white/10 text-zinc-100"
                : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
            }`}
          >
            <HardDrive className="h-3 w-3 text-sky-400" />
            <span className="hidden sm:inline">/srv/workspaces</span>
          </button>

          <ChevronRight className="h-3 w-3 text-zinc-600 shrink-0" />

          {/* Active Project Root segment */}
          <button
            type="button"
            onClick={() => setCrumbPopoverDir((cur) => (cur === "" ? null : ""))}
            title="Browse project root directory"
            className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
              crumbPopoverDir === "" || folderViewDir === ""
                ? "bg-white/10 text-zinc-100 font-medium"
                : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            <span>{activeProject?.name ?? "workspace"}</span>
            <ChevronDown className="h-2.5 w-2.5 text-zinc-500" />
          </button>

          {/* Nested Path Segments (every directory & file segment is clickable!) */}
          {relativeSegments.map((seg, idx) => {
            const isLast = idx === relativeSegments.length - 1;
            const isFileSegment = isLast && folderViewDir === null && Boolean(activeFile);
            const dirPath = relativeSegments.slice(0, idx + 1).join("/");
            const parentDir = relativeSegments.slice(0, idx).join("/");
            const targetKey = isFileSegment ? parentDir : dirPath;
            const isOpen = crumbPopoverDir === targetKey && !isFileSegment;

            return (
              <span key={`${dirPath}-${idx}`} className="inline-flex items-center gap-0.5 shrink-0">
                <ChevronRight className="h-3 w-3 text-zinc-600 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (isFileSegment) {
                      setCrumbPopoverDir((cur) => (cur === parentDir ? null : parentDir));
                    } else {
                      setCrumbPopoverDir((cur) => (cur === dirPath ? null : dirPath));
                    }
                  }}
                  title={isFileSegment ? `Show sibling files in /${parentDir || ""}` : `Browse /${dirPath}`}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                    isOpen || isLast
                      ? "bg-white/[0.07] text-zinc-100 font-medium"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                  }`}
                >
                  {isFileSegment && activeFile && (
                    <FileTypeIcon filePath={activeFile.path} className="h-3 w-3" />
                  )}
                  <span>{seg}</span>
                </button>
              </span>
            );
          })}

          {diffMode && (
            <span className="ml-1 shrink-0 text-[10.5px] text-zinc-500">(single edit)</span>
          )}
        </div>

        {/* Interactive VPS Breadcrumb Popover */}
        {crumbPopoverDir !== null && (
          <div className="absolute left-2.5 top-[calc(100%+4px)] z-50 w-[min(92vw,340px)] overflow-hidden rounded-xl border border-white/12 bg-[#141418] shadow-[0_24px_60px_rgba(0,0,0,0.9)]">
            {crumbPopoverDir === "__vps_root__" ? (
              <div>
                <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#101014] px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  <span>/srv/workspaces ({vpsProjects.length} isolated)</span>
                  <button
                    type="button"
                    onClick={() => setCrumbPopoverDir(null)}
                    className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5 gyra-scroll">
                  {vpsProjects.map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        switchVpsProject(proj.id);
                        setCrumbPopoverDir(null);
                        setFolderViewDir(null);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left font-mono text-[11.5px] cursor-pointer ${
                        proj.id === activeProjectId
                          ? "bg-white/10 text-white"
                          : "text-zinc-300 hover:bg-white/[0.05]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <Folder className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">{proj.name}</span>
                      </span>
                      <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
                        :{proj.port}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              (() => {
                const entries = getDirectoryEntries(crumbPopoverDir);
                const fullVpsDir = `${activeProject?.rootPath ?? "/srv/workspaces"}${
                  crumbPopoverDir ? `/${crumbPopoverDir}` : ""
                }`;
                return (
                  <div>
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#101014] px-3 py-2">
                      <span className="truncate font-mono text-[10.5px] text-zinc-300">
                        {fullVpsDir}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(fullVpsDir);
                            showToast("Copied VPS path");
                            setCrumbPopoverDir(null);
                          }}
                          title="Copy VPS directory path"
                          className="rounded p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenInFolder(crumbPopoverDir, "file")}
                          title="New file in this folder"
                          className="rounded p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                        >
                          <FilePlus2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenInFolder(crumbPopoverDir, "folder")}
                          title="New subfolder here"
                          className="rounded p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                        >
                          <FolderPlus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5 gyra-scroll">
                      {entries.folders.map((sub) => {
                        const subName = sub.split("/").pop() ?? sub;
                        return (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => setCrumbPopoverDir(sub)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-[11.5px] text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2 truncate">
                              <Folder className="h-3.5 w-3.5 text-sky-400/90 shrink-0" />
                              <span className="truncate">{subName}/</span>
                            </span>
                            <ChevronRight className="h-3 w-3 text-zinc-500 shrink-0" />
                          </button>
                        );
                      })}

                      {entries.files.map((f) => {
                        const fname = f.path.split("/").pop() ?? f.path;
                        const active = activeFile?.path === f.path && folderViewDir === null;
                        return (
                          <button
                            key={f.path}
                            type="button"
                            onClick={() => {
                              setActiveArtifactId(null);
                              setFolderViewDir(null);
                              setActiveFilePath(f.path);
                              setCrumbPopoverDir(null);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-[11.5px] cursor-pointer ${
                              active
                                ? "bg-sky-500/15 text-sky-100"
                                : "text-zinc-300 hover:bg-white/[0.06]"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 truncate">
                              <FileTypeIcon filePath={f.path} className="h-3.5 w-3.5" />
                              <span className="truncate">{fname}</span>
                            </span>
                            <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
                              {f.content.split("\n").length}L
                            </span>
                          </button>
                        );
                      })}

                      {entries.folders.length === 0 && entries.files.length === 0 && (
                        <div className="px-2.5 py-3 text-[11px] text-zinc-500">
                          Empty directory
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between border-t border-white/[0.06] bg-[#101014] px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveArtifactId(null);
                          setFolderViewDir(crumbPopoverDir);
                          setCrumbPopoverDir(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-[10.5px] text-sky-300 hover:bg-sky-500/15 cursor-pointer"
                      >
                        <FolderOpen className="h-3 w-3" />
                        Open VPS Directory View
                      </button>
                      <button
                        type="button"
                        onClick={() => setCrumbPopoverDir(null)}
                        className="font-mono text-[10px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}

        <div className="flex items-center gap-1 shrink-0">
          {toast && (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
              <Check className="h-2.5 w-2.5" /> {toast}
            </span>
          )}

          {editable && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
              <PencilLine className="h-2.5 w-2.5" /> Edit
            </span>
          )}

          {/* ⋮ Antigravity File Options Menu */}
          <div ref={optionsRef} className="relative">
            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              aria-label="File options"
              title="File options"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
                optionsOpen
                  ? "bg-white/10 text-zinc-100"
                  : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>

            {optionsOpen && isDesktopViewport && (
              <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl border border-white/12 bg-[#141416] py-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.88)]">
                {optionItems.map(({ id, label, Icon, run }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={run}
                    className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-[12.5px] text-zinc-200 hover:bg-[#202024] transition-colors cursor-pointer"
                  >
                    <Icon className="h-3.5 w-3.5 text-zinc-400 shrink-0" strokeWidth={1.7} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Inline Single-Edit Diff Toggle */}
          <button
            type="button"
            onClick={() => setDiffMode((v) => !v)}
            aria-pressed={diffMode}
            title={diffMode ? "Switch to Code Editor" : "Toggle Single-Edit Diff View"}
            aria-label="Toggle single-edit diff view"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
              diffMode
                ? "bg-white/12 text-sky-300"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            <FileDiff className="h-3.5 w-3.5" />
          </button>

          {/* Refresh Active File */}
          <button
            type="button"
            onClick={() => showToast("Synced")}
            title="Refresh file from workspace"
            aria-label="Refresh file"
            className="hidden sm:inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          {/* Slide-Over Workspace Folder Tree */}
          <button
            type="button"
            onClick={() => setTreeDrawerOpen((v) => !v)}
            aria-pressed={treeDrawerOpen}
            title="Toggle Workspace File Tree"
            aria-label="Toggle workspace file tree"
            className={`inline-flex h-7 items-center gap-1 rounded-md px-2 font-mono text-[10.5px] transition-colors cursor-pointer ${
              treeDrawerOpen
                ? "bg-sky-500/15 text-sky-200 border border-sky-400/40"
                : "text-zinc-300 hover:bg-white/[0.06]"
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline In-File Search Bar (opened via File Options -> Search) */}
      {searchOpen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#121215] px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchOpen(false);
                setSearchQuery("");
              }
            }}
            placeholder="Find in file…"
            autoFocus
            className="flex-1 bg-transparent font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none"
          />
          <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums">
            {searchQuery.trim() ? `${searchMatchCount} lines` : ""}
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery("");
            }}
            aria-label="Close search"
            className="rounded p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Body: VPS Directory Table OR Artifact Reader OR CodeMirror 6 OR Single-Edit Diff View + Folder Tree Overlay */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {folderViewDir !== null ? (
          (() => {
            const entries = getDirectoryEntries(folderViewDir);
            const parentDir = folderViewDir.includes("/")
              ? folderViewDir.slice(0, folderViewDir.lastIndexOf("/"))
              : "";
            const fullDir = `${activeProject?.rootPath ?? "/srv/workspaces"}${
              folderViewDir ? `/${folderViewDir}` : ""
            }`;

            return (
              <div key="vps-folder-view" className="flex h-full flex-col bg-[#0B0B0D]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101014] px-4 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderOpen className="h-4 w-4 text-sky-400 shrink-0" />
                    <span className="truncate font-mono text-[12px] font-medium text-zinc-100">
                      {fullDir}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500 tabular-nums shrink-0">
                      {entries.folders.length} folders · {entries.files.length} files
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenInFolder(folderViewDir, "file")}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#17171C] px-2 py-1 font-mono text-[10.5px] text-zinc-200 hover:bg-[#1F1F26] cursor-pointer"
                    >
                      <FilePlus2 className="h-3 w-3 text-sky-400" /> New File
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenInFolder(folderViewDir, "folder")}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#17171C] px-2 py-1 font-mono text-[10.5px] text-zinc-200 hover:bg-[#1F1F26] cursor-pointer"
                    >
                      <FolderPlus className="h-3 w-3 text-sky-400" /> New Folder
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-1 gyra-scroll">
                  {folderViewDir !== "" && (
                    <button
                      type="button"
                      onClick={() => setFolderViewDir(parentDir)}
                      className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-3 py-2 text-left font-mono text-[12px] text-zinc-400 hover:border-white/[0.07] hover:bg-white/[0.04] hover:text-zinc-100 cursor-pointer"
                    >
                      <CornerLeftUp className="h-3.5 w-3.5 text-zinc-500" />
                      <span>.. (parent directory)</span>
                    </button>
                  )}

                  {entries.folders.map((sub) => {
                    const subName = sub.split("/").pop() ?? sub;
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setFolderViewDir(sub)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-[#101013] px-3 py-2 text-left font-mono text-[12px] text-zinc-200 hover:border-white/12 hover:bg-[#16161B] transition-colors cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5 truncate">
                          <Folder className="h-4 w-4 text-sky-400 shrink-0" />
                          <span className="truncate font-medium">{subName}/</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-500 shrink-0">
                          Directory <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    );
                  })}

                  {entries.files.map((f) => {
                    const fname = f.path.split("/").pop() ?? f.path;
                    const isRenaming = renamingPath === f.path;
                    return (
                      <div
                        key={f.path}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-[#0E0E11] px-3 py-2 hover:border-white/12 hover:bg-[#141418] transition-colors"
                      >
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (renameDraft.trim()) {
                                renameFile(f.path, renameDraft.trim());
                                showToast("Renamed file");
                              }
                              setRenamingPath(null);
                            }}
                            className="flex flex-1 items-center gap-2"
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              autoFocus
                              className="flex-1 rounded border border-sky-400/50 bg-[#09090B] px-2 py-0.5 font-mono text-[11.5px] text-zinc-100 outline-none"
                            />
                            <button
                              type="submit"
                              className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-zinc-950 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingPath(null)}
                              className="font-mono text-[10.5px] text-zinc-400 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setFolderViewDir(null);
                                setActiveArtifactId(null);
                                setActiveFilePath(f.path);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left font-mono text-[12px] text-zinc-200 hover:text-white cursor-pointer"
                            >
                              <FileTypeIcon filePath={f.path} className="h-3.5 w-3.5" />
                              <span className="truncate">{fname}</span>
                              <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
                                {f.content.split("\n").length} lines
                              </span>
                            </button>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingPath(f.path);
                                  setRenameDraft(f.path);
                                }}
                                title="Rename"
                                className="rounded p-1 text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                              >
                                <PencilLine className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const cp = duplicateFile(f.path);
                                  if (cp) showToast(`Duplicated to ${cp.split("/").pop()}`);
                                }}
                                title="Duplicate"
                                className="rounded p-1 text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
                              >
                                <CopyPlus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  deleteFile(f.path);
                                  showToast(`Deleted ${fname}`);
                                }}
                                title="Delete"
                                className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        ) : activeArtifact ? (
          <div key="artifact-viewer" className="h-full overflow-y-auto bg-[#0B0B0D] px-5 py-4 gyra-scroll">
            <div className="mx-auto max-w-2xl space-y-3">
              <div className="flex items-center justify-between border-b border-white/[0.07] pb-2.5">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-sky-400" />
                  <h3 className="text-[14px] font-semibold text-zinc-100">
                    {activeArtifact.title}
                  </h3>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {activeArtifact.updatedAt}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(activeArtifact.content);
                    showToast("Copied artifact");
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#141418] px-2 py-1 font-mono text-[10.5px] text-zinc-300 hover:bg-[#1B1B20] cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> Copy
                </button>
              </div>
              <div className="space-y-2 text-[13px] leading-[1.7] text-zinc-300">
                {activeArtifact.content.split("\n").map((line, i) => {
                  const renderRich = (raw: string) =>
                    raw.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((seg, idx) => {
                      if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
                        return (
                          <code
                            key={idx}
                            className="mx-0.5 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11.5px] text-zinc-100"
                          >
                            {seg.slice(1, -1)}
                          </code>
                        );
                      }
                      if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) {
                        return (
                          <strong key={idx} className="font-semibold text-zinc-100">
                            {seg.slice(2, -2)}
                          </strong>
                        );
                      }
                      return <span key={idx}>{seg}</span>;
                    });

                  if (line.startsWith("# ")) {
                    return (
                      <h4 key={i} className="pt-1 text-[16px] font-semibold text-zinc-100">
                        {line.slice(2)}
                      </h4>
                    );
                  }
                  if (line.startsWith("## ")) {
                    return (
                      <h5 key={i} className="pt-2.5 text-[13.5px] font-semibold text-zinc-200">
                        {line.slice(3)}
                      </h5>
                    );
                  }
                  if (line.startsWith("- ")) {
                    return (
                      <div key={i} className="flex items-start gap-2 pl-2 text-zinc-300">
                        <span className="mt-2 h-1 w-1 rounded-full bg-zinc-500 shrink-0" />
                        <span>{renderRich(line.slice(2))}</span>
                      </div>
                    );
                  }
                  if (/^\d+\.\s/.test(line)) {
                    const numMatch = line.match(/^(\d+\.)\s(.*)$/);
                    return (
                      <div key={i} className="flex items-start gap-2 pl-2 text-zinc-300">
                        <span className="font-mono text-[11.5px] text-zinc-500 shrink-0">
                          {numMatch?.[1]}
                        </span>
                        <span>{renderRich(numMatch?.[2] ?? line)}</span>
                      </div>
                    );
                  }
                  if (!line.trim()) return <div key={i} className="h-1" />;
                  return <p key={i}>{renderRich(line)}</p>;
                })}
              </div>
            </div>
          </div>
        ) : !activeFile ? (
          <div className="grid h-full place-items-center text-[12px] text-zinc-500">
            Select a file from the workspace folder tree to inspect or edit.
          </div>
        ) : diffMode ? (
          <SingleEditDiffView
            file={activeFile}
            diff={activeDiff}
            expandAll={expandDiffs}
            hideWhitespace={hideWhitespace}
            searchQuery={searchQuery}
          />
        ) : (
          <div key="cm-host" ref={containerRef} className="h-full w-full" />
        )}

        {/* Antigravity Right-Docked Nested Folder Explorer with Professional IDE Actions */}
        {treeDrawerOpen && (
          <div className="absolute inset-y-0 right-0 z-20 flex w-[min(84%,280px)] flex-col border-l border-white/10 bg-[#111113] shadow-2xl">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.06] px-3">
              <span className="inline-flex items-center gap-1.5 truncate font-mono text-[11px] font-medium text-zinc-200">
                <FolderOpen className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                <span className="truncate">{activeProject?.name ?? "Workspace"}</span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setCreatingKind("file")}
                  title="New File"
                  aria-label="New file"
                  className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingKind("folder")}
                  title="New Folder"
                  aria-label="New folder"
                  className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForceTreeOpen((prev) => (prev === false ? true : false))
                  }
                  title="Expand / Collapse All Folders"
                  aria-label="Expand or collapse folders"
                  className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
                >
                  {forceTreeOpen === false ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTreeDrawerOpen(false)}
                  aria-label="Close file tree"
                  className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {creatingKind && (
              <form
                onSubmit={handleCreateEntry}
                className="border-b border-white/[0.06] bg-[#0D0D0F] p-2 space-y-1.5"
              >
                <input
                  type="text"
                  value={createDraft}
                  onChange={(e) => setCreateDraft(e.target.value)}
                  placeholder={
                    creatingKind === "folder"
                      ? "src/components/billing"
                      : "src/lib/helpers.ts"
                  }
                  autoFocus
                  className="w-full rounded border border-white/12 bg-[#141417] px-2 py-1 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-sky-400/60"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingKind(null);
                      setCreateDraft("");
                    }}
                    className="rounded px-2 py-0.5 text-[10.5px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-zinc-100 px-2 py-0.5 text-[10.5px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}

            <div className="flex-1 overflow-y-auto py-1.5 gyra-scroll">
              {fileList.length === 0 ? (
                <div className="px-3 py-4 text-[11.5px] text-zinc-500">
                  No files in this VPS folder yet.
                </div>
              ) : (
                <TreeBranch
                  node={tree}
                  depth={0}
                  activePath={activeFile?.path ?? null}
                  forceOpen={forceTreeOpen}
                  onSelectFile={(p) => {
                    setActiveFilePath(p);
                    setTreeDrawerOpen(false);
                  }}
                  onDeleteFile={(p) => {
                    deleteFile(p);
                    showToast(`Deleted ${p.split("/").pop()}`);
                  }}
                />
              )}
            </div>

            <div className="shrink-0 border-t border-white/[0.06] bg-[#0D0D0F] px-3 py-1.5 font-mono text-[10px] text-zinc-500 truncate">
              {activeProject?.rootPath ?? "/srv/workspaces"}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Antigravity File Options Bottom Sheet (exact match to Screenshot 8) */}
      {!isDesktopViewport && (
        <Drawer.Root open={optionsOpen} onOpenChange={setOptionsOpen}>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-[60] bg-black/65" />
            <Drawer.Content
              className="fixed inset-x-0 bottom-0 z-[60] rounded-t-2xl border-t border-white/10 bg-[#111113] pb-4 pt-2 outline-none"
              style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
            >
              <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-zinc-700" />
              <Drawer.Title className="sr-only">File Options</Drawer.Title>
              <div className="space-y-0.5 px-1">
                {optionItems.map(({ id, label, Icon, run }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={run}
                    className="flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-left text-[14.5px] text-zinc-200 active:bg-white/[0.08] hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <Icon className="h-4 w-4 text-zinc-400 shrink-0" strokeWidth={1.7} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      )}
    </div>
  );
}
