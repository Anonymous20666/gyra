"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import { getAncestorFolderPaths, type WorkspaceFile } from "../data/prototypeEngine";

export interface IdeTreeEntryNode {
  kind: "folder" | "file";
  name: string;
  path: string;
  modified: boolean;
  gitBadge?: "M" | "A" | "U" | "D";
  children: IdeTreeEntryNode[];
}

interface IdeFolderTreeProps {
  files: Record<string, WorkspaceFile>;
  directories?: string[];
  gitStatus?: Record<string, "M" | "A" | "U" | "D">;
  filterQuery?: string;
  activeFilePath: string;
  focusedFolderPath?: string | null;
  dark: boolean;
  onSelectFile: (path: string) => void;
  onSelectFolder?: (folderPath: string) => void;
  onCreateFileInFolder?: (folderPath: string) => void;
  onCreateSubfolder?: (parentFolderPath: string) => void;
  onRenameOrMove?: (oldPath: string, kind: "file" | "folder") => void;
  onDuplicatePath?: (path: string, kind: "file" | "folder") => void;
  onDeletePath?: (path: string, kind: "file" | "folder") => void;
  onDropMove?: (srcPath: string, destFolderPath: string) => void;
  onCopyPath?: (path: string) => void;
  onDownloadPath?: (path: string, kind: "file" | "folder") => void;
}

function buildMergedIdeTree(
  files: Record<string, WorkspaceFile>,
  directories: string[] = [],
  gitStatus: Record<string, "M" | "A" | "U" | "D"> = {},
  filterQuery = "",
): IdeTreeEntryNode[] {
  const q = filterQuery.trim().toLowerCase();
  const rootMap = new Map<string, IdeTreeEntryNode>();

  const ensureFolder = (folderPath: string): IdeTreeEntryNode => {
    const parts = folderPath.split("/").filter(Boolean);
    let currentLevel = rootMap;
    let accum = "";
    let node!: IdeTreeEntryNode;
    for (const part of parts) {
      accum = accum ? `${accum}/${part}` : part;
      const key = `dir:${accum}`;
      let existing = currentLevel.get(key);
      if (!existing) {
        existing = {
          kind: "folder",
          name: part,
          path: accum,
          modified: false,
          children: [],
        };
        currentLevel.set(key, existing);
      }
      node = existing;
      // Attach child map on node via temporary symbol-free lookup
      let childMap = (existing as unknown as { __map?: Map<string, IdeTreeEntryNode> }).__map;
      if (!childMap) {
        childMap = new Map<string, IdeTreeEntryNode>();
        (existing as unknown as { __map?: Map<string, IdeTreeEntryNode> }).__map = childMap;
      }
      currentLevel = childMap;
    }
    return node;
  };

  for (const dir of directories) {
    const clean = dir.replace(/^\/+|\/+$/g, "");
    if (!clean) continue;
    if (q && !clean.toLowerCase().includes(q)) continue;
    ensureFolder(clean);
  }

  for (const [rawPath, file] of Object.entries(files)) {
    const clean = rawPath.replace(/^\/+/, "");
    if (!clean) continue;
    if (q && !clean.toLowerCase().includes(q)) continue;

    const parts = clean.split("/").filter(Boolean);
    const fileName = parts.pop()!;
    const gitBadge = gitStatus[clean];
    const isModified = file.content !== file.originalContent || Boolean(gitBadge);

    let targetMap = rootMap;
    if (parts.length > 0) {
      const parentPath = parts.join("/");
      const parentNode = ensureFolder(parentPath);
      if (isModified) {
        // Mark ancestor folders modified
        let walk = "";
        for (const seg of parts) {
          walk = walk ? `${walk}/${seg}` : seg;
          const anc = ensureFolder(walk);
          anc.modified = true;
        }
      }
      targetMap = (parentNode as unknown as { __map: Map<string, IdeTreeEntryNode> }).__map;
    }

    targetMap.set(`file:${clean}`, {
      kind: "file",
      name: fileName,
      path: clean,
      modified: isModified,
      gitBadge: gitBadge ?? (file.content !== file.originalContent ? "M" : undefined),
      children: [],
    });
  }

  const finalize = (map: Map<string, IdeTreeEntryNode>): IdeTreeEntryNode[] => {
    const arr = Array.from(map.values());
    for (const item of arr) {
      const childMap = (item as unknown as { __map?: Map<string, IdeTreeEntryNode> }).__map;
      if (childMap) {
        item.children = finalize(childMap);
        delete (item as unknown as { __map?: Map<string, IdeTreeEntryNode> }).__map;
      }
    }
    return arr.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  };

  return finalize(rootMap);
}

export function IdeFolderTree({
  files,
  directories = [],
  gitStatus = {},
  filterQuery = "",
  activeFilePath,
  focusedFolderPath,
  dark,
  onSelectFile,
  onSelectFolder,
  onCreateFileInFolder,
  onCreateSubfolder,
  onRenameOrMove,
  onDuplicatePath,
  onDeletePath,
  onDropMove,
  onCopyPath,
  onDownloadPath,
}: IdeFolderTreeProps) {
  const tree = useMemo(
    () => buildMergedIdeTree(files, directories, gitStatus, filterQuery),
    [directories, files, filterQuery, gitStatus],
  );
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [showAllLarge, setShowAllLarge] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    path: string;
    name: string;
    kind: "file" | "folder";
    x: number;
    y: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  const forcedOpenAncestors = useMemo(() => {
    const set = new Set<string>();
    if (focusedFolderPath) {
      set.add(focusedFolderPath);
      for (const anc of getAncestorFolderPaths(`${focusedFolderPath}/_`)) {
        set.add(anc);
      }
    }
    if (activeFilePath) {
      for (const anc of getAncestorFolderPaths(activeFilePath)) {
        set.add(anc);
      }
    }
    return set;
  }, [activeFilePath, focusedFolderPath]);

  const toggleChevron = (folderPath: string) => {
    setCollapsedFolders((prev) => ({
      ...prev,
      [folderPath]: !prev[folderPath],
    }));
  };

  const navigateFolder = (folderPath: string) => {
    setCollapsedFolders((prev) => ({
      ...prev,
      [folderPath]: false,
    }));
    onSelectFolder?.(folderPath);
  };

  const openMenuAt = (
    e: React.MouseEvent,
    node: { path: string; name: string; kind: "file" | "folder" },
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const clampedX = Math.min(window.innerWidth - 196, Math.max(8, e.clientX));
    const clampedY = Math.min(window.innerHeight - 210, Math.max(8, e.clientY));
    setContextMenu({
      path: node.path,
      name: node.name,
      kind: node.kind,
      x: clampedX,
      y: clampedY,
    });
  };

  let renderedCount = 0;
  const maxNodes = showAllLarge || filterQuery.trim() ? 2000 : 280;

  const renderNodes = (nodes: IdeTreeEntryNode[], depth: number) => {
    return nodes.map((node) => {
      if (renderedCount >= maxNodes) return null;
      renderedCount += 1;

      if (node.kind === "folder") {
        const isFiltering = Boolean(filterQuery.trim());
        const userCollapsed = Boolean(collapsedFolders[node.path]);
        const isExpanded =
          isFiltering ||
          !userCollapsed ||
          (forcedOpenAncestors.has(node.path) && collapsedFolders[node.path] !== true);
        const isFocused = focusedFolderPath === node.path;
        const isDropTarget = dragOverFolder === node.path;

        return (
          <div
            key={`folder-${node.path}`}
            role="treeitem"
            aria-expanded={isExpanded}
            aria-selected={isFocused}
          >
            <div
              onContextMenu={(e) => openMenuAt(e, node)}
              onDragOver={(e) => {
                if (!onDropMove) return;
                e.preventDefault();
                setDragOverFolder(node.path);
              }}
              onDragLeave={() => {
                if (dragOverFolder === node.path) setDragOverFolder(null);
              }}
              onDrop={(e) => {
                if (!onDropMove) return;
                e.preventDefault();
                setDragOverFolder(null);
                const src = e.dataTransfer.getData("text/gyra-path");
                if (src && src !== node.path && !node.path.startsWith(`${src}/`)) {
                  onDropMove(src, node.path);
                }
              }}
              className={`group flex items-center justify-between gap-0.5 rounded-md pr-1 transition-colors ${
                isDropTarget
                  ? "ring-1 ring-sky-400 bg-sky-500/15 text-white"
                  : isFocused
                    ? dark
                      ? "bg-white/[0.09] text-white"
                      : "bg-black/[0.07] text-zinc-950"
                    : dark
                      ? "text-[#B6BBC7] hover:bg-white/[0.045] hover:text-[#F4F4F6]"
                      : "text-zinc-700 hover:bg-black/[0.04] hover:text-zinc-950"
              }`}
              style={{ paddingLeft: `${depth * 12 + 4}px` }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleChevron(node.path);
                }}
                aria-label={`${isExpanded ? "Collapse" : "Expand"} ${node.name}`}
                className="flex h-6 w-5 shrink-0 items-center justify-center rounded cursor-pointer opacity-60 hover:opacity-100"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>

              <button
                type="button"
                draggable={Boolean(onDropMove)}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/gyra-path", node.path);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => navigateFolder(node.path)}
                aria-label={`Open folder ${node.name}`}
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left font-mono text-[11.5px] cursor-pointer"
              >
                {isExpanded ? (
                  <FolderOpen
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isFocused
                        ? "text-sky-400"
                        : dark
                          ? "text-[#8E95A5]"
                          : "text-zinc-500"
                    }`}
                    strokeWidth={1.7}
                  />
                ) : (
                  <Folder
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isFocused
                        ? "text-sky-400"
                        : dark
                          ? "text-[#8E95A5]"
                          : "text-zinc-500"
                    }`}
                    strokeWidth={1.7}
                  />
                )}
                <span className="truncate font-medium">{node.name}</span>
              </button>

              <div className="flex shrink-0 items-center gap-0.5">
                {node.modified && (
                  <span
                    title="Contains modified files"
                    className="h-1.5 w-1.5 rounded-full bg-amber-400 mr-0.5"
                  />
                )}
                {onDownloadPath && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadPath(node.path, "folder");
                    }}
                    title={`Download ${node.name}.zip`}
                    aria-label={`Download ${node.name} as ZIP`}
                    className={`rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer transition-opacity ${
                      dark
                        ? "text-zinc-400 hover:bg-white/10 hover:text-white"
                        : "text-zinc-500 hover:bg-black/10 hover:text-zinc-900"
                    }`}
                  >
                    <Download className="h-3 w-3" />
                  </button>
                )}
                {onCreateFileInFolder && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCollapsedFolders((prev) => ({ ...prev, [node.path]: false }));
                      onCreateFileInFolder(node.path);
                    }}
                    title={`New file in ${node.name}`}
                    aria-label={`New file in ${node.name}`}
                    className={`rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer transition-opacity ${
                      dark
                        ? "text-zinc-400 hover:bg-white/10 hover:text-white"
                        : "text-zinc-500 hover:bg-black/10 hover:text-zinc-900"
                    }`}
                  >
                    <FilePlus2 className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => openMenuAt(e, node)}
                  title={`Actions for ${node.name}`}
                  aria-label={`Actions for ${node.name}`}
                  className={`rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer transition-opacity ${
                    dark
                      ? "text-zinc-400 hover:bg-white/10 hover:text-white"
                      : "text-zinc-500 hover:bg-black/10 hover:text-zinc-900"
                  }`}
                >
                  <MoreHorizontal className="h-3 w-3" />
                </button>
              </div>
            </div>

            {isExpanded && node.children.length > 0 && (
              <div
                role="group"
                className={`relative ml-[13px] border-l ${
                  dark ? "border-white/[0.05]" : "border-zinc-200/70"
                }`}
              >
                {renderNodes(node.children, depth + 1)}
              </div>
            )}
          </div>
        );
      }

      const active = node.path === activeFilePath && focusedFolderPath === null;
      const badgeTone =
        node.gitBadge === "A" || node.gitBadge === "U"
          ? "text-emerald-400"
          : node.gitBadge === "D"
            ? "text-rose-400"
            : "text-amber-400";

      return (
        <div
          key={`file-${node.path}`}
          role="treeitem"
          aria-selected={active}
          onContextMenu={(e) => openMenuAt(e, node)}
          draggable={Boolean(onDropMove)}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/gyra-path", node.path);
            e.dataTransfer.effectAllowed = "move";
          }}
          style={{ paddingLeft: `${depth * 12 + 22}px` }}
          className={`group flex w-full items-center justify-between gap-1 rounded-md pr-1 font-mono text-[11.5px] transition-colors ${
            active
              ? dark
                ? "bg-white/[0.1] text-white font-medium"
                : "bg-zinc-200/85 text-zinc-950 font-medium"
              : dark
                ? "text-[#9DA3B0] hover:bg-white/[0.045] hover:text-[#F4F4F6]"
                : "text-zinc-600 hover:bg-black/[0.04] hover:text-zinc-950"
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectFile(node.path)}
            title={node.path}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left cursor-pointer"
          >
            <FileTypeIcon path={node.path} size={13} dark={dark} />
            <span className="truncate">{node.name}</span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {node.gitBadge && (
              <span
                title={
                  node.gitBadge === "U"
                    ? "Untracked"
                    : node.gitBadge === "A"
                      ? "Added"
                      : node.gitBadge === "D"
                        ? "Deleted"
                        : "Modified"
                }
                className={`shrink-0 font-mono text-[10px] font-semibold ${badgeTone}`}
              >
                {node.gitBadge}
              </span>
            )}
            {onDownloadPath && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownloadPath(node.path, "file");
                }}
                title={`Download ${node.name}`}
                aria-label={`Download ${node.name}`}
                className={`rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer transition-opacity ${
                  dark
                    ? "text-zinc-400 hover:bg-white/10 hover:text-white"
                    : "text-zinc-500 hover:bg-black/10 hover:text-zinc-900"
                }`}
              >
                <Download className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => openMenuAt(e, node)}
              title={`Actions for ${node.name}`}
              aria-label={`Actions for ${node.name}`}
              className={`rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer transition-opacity ${
                dark
                  ? "text-zinc-400 hover:bg-white/10 hover:text-white"
                  : "text-zinc-500 hover:bg-black/10 hover:text-zinc-900"
              }`}
            >
              <MoreHorizontal className="h-3 w-3" />
            </button>
          </div>
        </div>
      );
    });
  };

  if (tree.length === 0) {
    return (
      <div className={`px-3 py-4 text-center font-mono text-[11px] ${dark ? "text-zinc-500" : "text-zinc-400"}`}>
        {filterQuery.trim() ? "No matching files" : "Empty workspace"}
      </div>
    );
  }

  return (
    <div
      role="tree"
      aria-label="Workspace folder tree"
      onDragOver={(e) => {
        if (!onDropMove) return;
        e.preventDefault();
      }}
      onDrop={(e) => {
        if (!onDropMove || dragOverFolder !== null) return;
        const src = e.dataTransfer.getData("text/gyra-path");
        if (src && src.includes("/")) {
          e.preventDefault();
          onDropMove(src, "");
        }
      }}
      className="relative space-y-0.5 py-1"
    >
      {renderNodes(tree, 0)}

      {renderedCount >= maxNodes && !showAllLarge && (
        <button
          type="button"
          onClick={() => setShowAllLarge(true)}
          className={`mt-1 w-full rounded-md py-1 text-center font-mono text-[10.5px] cursor-pointer ${
            dark ? "text-sky-400 hover:bg-white/[0.05]" : "text-[#2563EB] hover:bg-black/[0.04]"
          }`}
        >
          Show all files ({Object.keys(files).length})
        </button>
      )}

      {/* Floating Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${contextMenu.name}`}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className={`fixed z-50 w-48 rounded-xl border p-1 text-[11.5px] shadow-2xl ${
            dark
              ? "border-white/[0.13] bg-[#14151B] text-[#F4F4F6]"
              : "border-zinc-200 bg-white text-zinc-900"
          }`}
        >
          <div className="truncate border-b border-white/[0.06] px-2.5 py-1 font-mono text-[10.5px] opacity-65">
            {contextMenu.path}
          </div>

          {contextMenu.kind === "folder" && onCreateFileInFolder && (
            <button
              type="button"
              onClick={() => {
                const target = contextMenu.path;
                setContextMenu(null);
                onCreateFileInFolder(target);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
              }`}
            >
              <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span>New File Here</span>
            </button>
          )}

          {contextMenu.kind === "folder" && onCreateSubfolder && (
            <button
              type="button"
              onClick={() => {
                const target = contextMenu.path;
                setContextMenu(null);
                onCreateSubfolder(target);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
              }`}
            >
              <FolderPlus className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>New Subfolder</span>
            </button>
          )}

          {onRenameOrMove && (
            <button
              type="button"
              onClick={() => {
                const { path, kind } = contextMenu;
                setContextMenu(null);
                onRenameOrMove(path, kind);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
              }`}
            >
              <Pencil className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>Rename / Move…</span>
            </button>
          )}

          {onDuplicatePath && (
            <button
              type="button"
              onClick={() => {
                const { path, kind } = contextMenu;
                setContextMenu(null);
                onDuplicatePath(path, kind);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
              }`}
            >
              <Copy className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>Duplicate</span>
            </button>
          )}

          {onDownloadPath && (
            <button
              type="button"
              onClick={() => {
                const { path, kind } = contextMenu;
                setContextMenu(null);
                onDownloadPath(path, kind);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
              }`}
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span>{contextMenu.kind === "folder" ? "Download Folder (.zip)" : "Download File"}</span>
            </button>
          )}

          {onCopyPath && (
            <button
              type="button"
              onClick={() => {
                const target = contextMenu.path;
                setContextMenu(null);
                onCopyPath(target);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
              }`}
            >
              <Copy className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span>Copy Relative Path</span>
            </button>
          )}

          {onDeletePath && (
            <button
              type="button"
              onClick={() => {
                const { path, kind } = contextMenu;
                setContextMenu(null);
                onDeletePath(path, kind);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                dark ? "text-rose-300 hover:bg-rose-500/15" : "text-rose-600 hover:bg-rose-50"
              }`}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Delete {contextMenu.kind === "folder" ? "Folder" : "File"}…</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
