"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Globe,
  KeyRound,
  Loader2,
  Rocket,
  Upload,
  X,
} from "lucide-react";
import { BrandLogo, FileTypeIcon } from "./BrandFileIcons";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import {
  getChangedFiles,
  type ConnectorItem,
  type PrototypeProject,
  type ShipModalTab,
  type WorkspaceFile,
} from "../data/prototypeEngine";

interface ShipProjectModalProps {
  open: boolean;
  initialTab: ShipModalTab;
  dark: boolean;
  project: PrototypeProject;
  files: Record<string, WorkspaceFile>;
  connectors: ConnectorItem[];
  onUploadFiles: (uploads: Array<{ name: string; content: string }>) => string[];
  onProjectCloned?: (clonedSlug: string) => void;
  onOpenConnectors: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export function ShipProjectModal({
  open,
  initialTab,
  dark,
  project,
  files,
  onUploadFiles,
  onProjectCloned,
  onNotify,
  onClose,
}: ShipProjectModalProps) {
  const [tab, setTab] = useState<ShipModalTab>(initialTab);
  const [ghToken, setGhToken] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return window.sessionStorage.getItem("gyra_gh_pat") || "";
  });
  const [ghAccount, setGhAccount] = useState<string | null>(null);
  const [gitInfo, setGitInfo] = useState<{ branch: string | null; dirtyCount: number } | null>(null);
  const [repoName, setRepoName] = useState("");
  const [branch, setBranch] = useState(`feat/${project.slug}`);
  const [commitMsg, setCommitMsg] = useState(`feat(${project.slug}): workspace updates`);
  const [openPrAfterPush, setOpenPrAfterPush] = useState(true);
  const [pushState, setPushState] = useState<"idle" | "pushing" | "pushed">("idle");
  const [pushResult, setPushResult] = useState<{ commitSha?: string; prUrl?: string; prNumber?: number } | null>(null);
  const [gitError, setGitError] = useState<string | null>(null);

  const [deployState, setDeployState] = useState<"idle" | "deploying" | "live">("idle");
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [importUrl, setImportUrl] = useState("");
  const [importingRepo, setImportingRepo] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const loadGitHubStatus = useCallback(
    async (tokenOverride?: string) => {
      const tok = (tokenOverride ?? ghToken).trim();
      try {
        const res = await fetch(
          `/api/coding/devpack/github?project=${encodeURIComponent(project.slug)}`,
          {
            headers: workspaceClientHeaders(tok ? { "x-github-token": tok } : undefined),
          },
        );
        const data = (await res.json()) as {
          connected?: boolean;
          account?: { login?: string };
          repos?: Array<{ fullName: string }>;
          gitStatus?: { branch: string | null; changes: unknown[] };
          error?: string;
        };
        if (data.gitStatus) {
          setGitInfo({
            branch: data.gitStatus.branch,
            dirtyCount: Array.isArray(data.gitStatus.changes) ? data.gitStatus.changes.length : 0,
          });
        }
        if (data.connected && data.account?.login) {
          setGhAccount(data.account.login);
          if (!repoName && data.repos?.[0]?.fullName) {
            setRepoName(data.repos[0].fullName);
          }
          setGitError(null);
        } else {
          setGhAccount(null);
          if (data.error) setGitError(data.error);
        }
      } catch {
        // ignore offline check
      }
    },
    [ghToken, project.slug, repoName],
  );

  useEffect(() => {
    if (open) {
      void loadGitHubStatus();
    }
  }, [open, loadGitHubStatus]);

  if (!open) return null;

  const changedFiles = getChangedFiles(files);
  const panelBg = dark
    ? "bg-[#14161B] text-[#F3F4F6] border-white/10"
    : "bg-white text-[#141517] border-zinc-200";
  const cardBg = dark
    ? "bg-[#1B1E25] border-white/[0.08]"
    : "bg-[#F7F6F3] border-zinc-200/90";
  const inputBg = dark
    ? "bg-[#0F1116] border-white/[0.1] text-white"
    : "bg-white border-zinc-200 text-zinc-900";
  const subtleBorder = dark ? "border-white/[0.08]" : "border-zinc-200";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";

  const handleSaveToken = (next: string) => {
    setGhToken(next);
    if (typeof window !== "undefined") {
      if (next.trim()) window.sessionStorage.setItem("gyra_gh_pat", next.trim());
      else window.sessionStorage.removeItem("gyra_gh_pat");
    }
  };

  const handlePushPr = async () => {
    setGitError(null);
    if (!repoName.trim() || !repoName.includes("/")) {
      setGitError("Enter a valid GitHub repository in owner/repo format.");
      return;
    }
    setPushState("pushing");
    try {
      const headers = workspaceClientHeaders(
        ghToken.trim() ? { "x-github-token": ghToken.trim() } : undefined,
      );
      const pushRes = await fetch("/api/coding/devpack/github", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "commit_push",
          project: project.slug,
          repo: repoName.trim(),
          branch: branch.trim() || "main",
          message: commitMsg.trim() || `Update ${project.slug}`,
        }),
      });
      const pushData = (await pushRes.json()) as {
        ok?: boolean;
        commitSha?: string;
        branch?: string;
        error?: string;
      };
      if (!pushRes.ok || !pushData.ok) {
        setGitError(pushData.error || `Git push failed (HTTP ${pushRes.status}).`);
        setPushState("idle");
        return;
      }

      let prUrl: string | undefined;
      let prNumber: number | undefined;

      if (openPrAfterPush && (branch.trim() || "main") !== "main") {
        const prRes = await fetch("/api/coding/devpack/github", {
          method: "POST",
          headers,
          body: JSON.stringify({
            action: "create_pr",
            project: project.slug,
            repo: repoName.trim(),
            branch: branch.trim(),
            title: commitMsg.trim().split("\n")[0] || `Updates from Gyra (${project.slug})`,
            prBody: `Automated workspace changes from Gyra workspace \`/workspace/${project.slug}\`.`,
          }),
        });
        const prData = (await prRes.json()) as {
          ok?: boolean;
          url?: string;
          htmlUrl?: string;
          number?: number;
        };
        if (prRes.ok && prData.ok) {
          prUrl = prData.url ?? prData.htmlUrl;
          prNumber = prData.number;
        }
      }

      setPushResult({ commitSha: pushData.commitSha, prUrl, prNumber });
      setPushState("pushed");
      onNotify(
        prNumber
          ? `Pushed ${pushData.commitSha} & opened PR #${prNumber}`
          : `Pushed commit ${pushData.commitSha} to ${repoName.trim()}#${branch.trim()}`,
      );
    } catch (err) {
      setGitError(err instanceof Error ? err.message : "GitHub push failed.");
      setPushState("idle");
    }
  };

  const handleStartLiveDeploy = async () => {
    setDeployError(null);
    setDeployState("deploying");
    try {
      const res = await fetch("/api/coding/live/preview", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          project: project.slug,
          action: "start",
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        preview?: { proxyPath?: string; httpStatus?: number; port?: number };
      };
      if (!res.ok || !data.ok || !data.preview?.proxyPath) {
        setDeployError(data.error || "Preview server failed readiness probe.");
        setDeployState("idle");
        return;
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const url = `${origin}${data.preview.proxyPath}`;
      setLivePreviewUrl(url);
      setDeployState("live");
      onNotify(`Live workspace preview running (HTTP ${data.preview.httpStatus ?? 200}).`);
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : "Failed to start live preview.");
      setDeployState("idle");
    }
  };

  const handleFilePick = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const uploads: Array<{ name: string; content: string }> = [];
    for (const file of Array.from(fileList)) {
      try {
        const text = await file.text();
        uploads.push({ name: file.name, content: text });
      } catch {
        // skip unreadable binary
      }
    }
    const added = onUploadFiles(uploads);
    if (added.length > 0) {
      onNotify(`Uploaded ${added.length} file${added.length > 1 ? "s" : ""} into workspace.`);
    }
  };

  const handleImportRepo = async () => {
    const clean = importUrl.trim();
    if (!clean) return;
    setGitError(null);
    setImportingRepo(true);
    try {
      const repoMatch = /github\.com\/([^/]+\/[^/.]+)(?:\.git)?/i.exec(clean);
      const ownerRepo = repoMatch ? repoMatch[1] : clean.replace(/^\/+|\/+$/g, "");
      const res = await fetch("/api/coding/devpack/github", {
        method: "POST",
        headers: workspaceClientHeaders(
          ghToken.trim() ? { "x-github-token": ghToken.trim() } : undefined,
        ),
        body: JSON.stringify({
          action: "clone",
          repo: ownerRepo,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        slug?: string;
        fileCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.slug) {
        setGitError(data.error || "Repository clone failed.");
        onNotify(data.error || "Repository clone failed.");
        return;
      }
      onNotify(`Cloned ${ownerRepo} into workspace "${data.slug}" (${data.fileCount ?? 0} files).`);
      setImportUrl("");
      onProjectCloned?.(data.slug);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Clone failed";
      setGitError(msg);
      onNotify(msg);
    } finally {
      setImportingRepo(false);
    }
  };

  const handleExportZip = async () => {
    setExportingZip(true);
    try {
      const zip = new JSZip();
      for (const f of Object.values(files)) {
        zip.file(f.path, f.content);
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project.slug}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`Downloaded ${project.slug}.zip (${Object.keys(files).length} files).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "ZIP export failed.");
    } finally {
      setExportingZip(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Push, preview, and upload project"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full sm:max-w-[580px] flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px] border shadow-2xl ${panelBg}`}
      >
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className={`h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        </div>

        {/* Header */}
        <div className={`flex items-center justify-between border-b px-5 py-3.5 ${subtleBorder}`}>
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">GitHub Push, Live Server &amp; Export</h2>
            <p className={`text-[11.5px] ${muted}`}>
              /workspace/{project.slug} · {Object.keys(files).length} workspace files
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className={`flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer transition-colors ${
              dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Workflow Tabs */}
        <div className={`grid grid-cols-3 gap-1 border-b p-2 ${subtleBorder}`}>
          {(
            [
              ["git", "Git Push & PR", GitPullRequest],
              ["deploy", "Live Preview URL", Rocket],
              ["upload", "Import & ZIP", CloudUpload],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-medium cursor-pointer transition-colors ${
                  active
                    ? dark
                      ? "bg-white text-zinc-950"
                      : "bg-zinc-950 text-white"
                    : `${muted} hover:text-current`
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {gitError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{gitError}</span>
            </div>
          )}

          {/* TAB 1: REAL GIT PUSH & PR */}
          {tab === "git" && (
            <>
              <div className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5">
                    <BrandLogo brand="github" size={17} dark={dark} />
                    <div>
                      <div className="font-semibold">
                        {ghAccount ? `Connected as @${ghAccount}` : "GitHub Personal Access Token"}
                      </div>
                      <div className={`text-[11px] ${muted}`}>
                        {gitInfo?.branch
                          ? `Local git branch: ${gitInfo.branch} (${gitInfo.dirtyCount} uncommitted)`
                          : "Session-scoped token (repo & pull_request scopes)"}
                      </div>
                    </div>
                  </div>
                  {ghToken && (
                    <button
                      type="button"
                      onClick={() => void loadGitHubStatus()}
                      className="text-xs font-medium text-sky-400 hover:underline cursor-pointer"
                    >
                      Verify
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <KeyRound className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  <input
                    type="password"
                    value={ghToken}
                    onChange={(e) => handleSaveToken(e.target.value)}
                    onBlur={() => void loadGitHubStatus()}
                    placeholder="ghp_... or github_pat_... (session memory)"
                    className={`flex-1 rounded-xl border px-3 py-1.5 font-mono text-xs outline-none ${inputBg}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs">
                  <span className={`font-medium ${muted}`}>Repository (owner/repo)</span>
                  <input
                    type="text"
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                    placeholder="owner/repository"
                    className={`w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className={`font-medium ${muted}`}>Target Branch</span>
                  <div className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 ${inputBg}`}>
                    <GitBranch className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      className="w-full bg-transparent font-mono text-xs outline-none"
                    />
                  </div>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className={`font-medium ${muted}`}>Commit &amp; Pull Request Title</span>
                <textarea
                  rows={2}
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  className={`w-full resize-none rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none ${inputBg}`}
                />
              </label>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={openPrAfterPush}
                  onChange={(e) => setOpenPrAfterPush(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span>Open GitHub Pull Request automatically if branch is not main</span>
              </label>

              {changedFiles.length > 0 && (
                <div className={`rounded-2xl border p-3.5 space-y-2 ${cardBg}`}>
                  <div className="text-xs font-semibold">
                    Modified in editor ({changedFiles.length} {changedFiles.length === 1 ? "file" : "files"})
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {changedFiles.slice(0, 6).map((entry) => (
                      <div key={entry.file.path} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate">
                          <FileTypeIcon path={entry.file.path} size={13} dark={dark} />
                          <span className="truncate">{entry.file.path}</span>
                        </span>
                        <span className="shrink-0 tabular-nums space-x-1">
                          <span className="text-emerald-500">+{entry.additions}</span>
                          <span className="text-rose-500">-{entry.deletions}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pushState === "pushed" && pushResult ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        {pushResult.prNumber
                          ? `Pull Request #${pushResult.prNumber} opened`
                          : `Pushed commit ${pushResult.commitSha}`}
                      </div>
                      <div className={`font-mono text-[11px] ${muted}`}>
                        {pushResult.prUrl || `${repoName}#${branch}`}
                      </div>
                    </div>
                  </div>
                  {pushResult.prUrl && (
                    <a
                      href={pushResult.prUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      <span>Open PR</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePushPr()}
                  disabled={pushState === "pushing" || (!ghAccount && !ghToken.trim())}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-45 cursor-pointer"
                >
                  {pushState === "pushing" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Committing &amp; pushing to GitHub…</span>
                    </>
                  ) : (
                    <>
                      <GitPullRequest className="h-4 w-4" />
                      <span>Commit, Push &amp; Open Pull Request</span>
                    </>
                  )}
                </button>
              )}
            </>
          )}

          {/* TAB 2: REAL WORKSPACE LIVE PREVIEW SERVER */}
          {tab === "deploy" && (
            <>
              <div className={`rounded-2xl border p-4 space-y-2 text-xs ${cardBg}`}>
                <div className="font-semibold">Gyra Hosted Workspace Preview</div>
                <p className={`leading-relaxed ${muted}`}>
                  Starts your project&apos;s real HTTP/dev server on an isolated workspace port and exposes an authenticated HTTPS preview endpoint.
                </p>
              </div>

              {deployError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                  {deployError}
                </div>
              )}

              {deployState === "live" && livePreviewUrl ? (
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                      <Globe className="h-4 w-4" />
                      <span>Workspace Server Live</span>
                    </div>
                    <a
                      href={livePreviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:underline"
                    >
                      <span>Open in New Tab</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                  <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 font-mono text-[11.5px] ${inputBg}`}>
                    <span className="truncate">{livePreviewUrl}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(livePreviewUrl);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 1500);
                        onNotify("Copied live preview URL");
                      }}
                      className="inline-flex shrink-0 items-center gap-1 text-sky-400 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedUrl ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartLiveDeploy()}
                  disabled={deployState === "deploying"}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-45 cursor-pointer"
                >
                  {deployState === "deploying" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Starting server &amp; verifying HTTP readiness…</span>
                    </>
                  ) : (
                    <>
                      <Rocket className="h-4 w-4" />
                      <span>Start &amp; Publish Live Preview Server</span>
                    </>
                  )}
                </button>
              )}
            </>
          )}

          {/* TAB 3: UPLOAD, REAL GIT CLONE & REAL JSZIP EXPORT */}
          {tab === "upload" && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => void handleFilePick(e.target.files)}
                className="hidden"
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
                }}
                className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-5 py-7 text-center cursor-pointer transition-colors ${subtleBorder} ${
                  dark ? "hover:border-sky-400/50 hover:bg-white/[0.03]" : "hover:border-sky-500/50 hover:bg-black/[0.02]"
                }`}
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-500">
                  <Upload className="h-5 w-5" />
                </div>
                <div className="text-[13px] font-semibold">Upload source files into workspace</div>
                <p className={`text-[11.5px] max-w-xs ${muted}`}>
                  Select code, Markdown, JSON, or HTML files from your device to save directly into `/workspace/{project.slug}`.
                </p>
              </div>

              <div className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <FolderGit2 className="h-4 w-4 text-sky-500" />
                  <span>Clone GitHub repository into isolated workspace</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    placeholder="owner/repo or https://github.com/owner/repo"
                    className={`flex-1 rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleImportRepo()}
                    disabled={importingRepo || !importUrl.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-45 cursor-pointer hover:bg-[#1D4ED8]"
                  >
                    {importingRepo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
                    <span>Clone</span>
                  </button>
                </div>
              </div>

              <div className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${cardBg}`}>
                <div>
                  <div className="text-xs font-semibold">Export full project archive</div>
                  <div className={`text-[11px] ${muted}`}>
                    Download all {Object.keys(files).length} workspace files as `{project.slug}.zip`
                  </div>
                </div>
                <button
                  type="button"
                  disabled={exportingZip}
                  onClick={() => void handleExportZip()}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer ${subtleBorder} ${
                    dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                  }`}
                >
                  {exportingZip ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>Export ZIP</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
