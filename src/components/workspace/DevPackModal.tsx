"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  KeyRound,
  Loader2,
  Package,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { DevPackTab } from "@/src/lib/workspaceStore";

interface McpConnectorItem {
  id: string;
  name: string;
  url: string;
  transport: "http" | "sse";
  enabled: boolean;
  hasAuthHeader: boolean;
  lastTestedAt?: string;
  lastStatus?: "connected" | "error" | "untested";
  lastError?: string;
  tools: Array<{ name: string; description: string }>;
}

interface GitHubAccount {
  login: string;
  name: string;
  avatarUrl: string;
  htmlUrl: string;
  publicRepos: number;
  privateRepos: number;
}

interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  language: string;
  description: string;
  htmlUrl: string;
}

interface GitStatusInfo {
  initialized: boolean;
  branch: string | null;
  remoteUrl: string | null;
  repoFullName: string | null;
  changedFiles: string[];
  lastCommit: string | null;
}

interface SearchPkg {
  name: string;
  version: string;
  description: string;
}

interface MaskedEnvVar {
  key: string;
  masked: string;
  length: number;
}

const MCP_PRESETS = [
  {
    name: "Context7 Docs",
    url: "https://mcp.context7.com/mcp",
    transport: "http" as const,
    note: "Live library documentation lookup",
  },
  {
    name: "GitHub MCP",
    url: "https://api.githubcopilot.com/mcp/",
    transport: "http" as const,
    note: "Requires GitHub Bearer token",
  },
  {
    name: "Linear MCP",
    url: "https://mcp.linear.app/mcp",
    transport: "http" as const,
    note: "Issues & roadmap sync",
  },
];

const DEV_PACK_BUNDLES = [
  { id: "icons", label: "UI Icons", packages: ["lucide-react"], desc: "Crisp vector icons" },
  { id: "validation", label: "Validation", packages: ["zod"], desc: "Schema & API validation" },
  { id: "charts", label: "Charts", packages: ["recharts"], desc: "Responsive data charts" },
  { id: "forms", label: "Forms", packages: ["react-hook-form", "@hookform/resolvers"], desc: "Accessible form state" },
  { id: "dates", label: "Dates", packages: ["date-fns"], desc: "Date formatting utilities" },
  { id: "auth", label: "JWT & Crypto", packages: ["jose"], desc: "Token signing & verification" },
];

export function DevPackModal({
  open,
  onClose,
  activeTab,
  onChangeTab,
  projectSlug,
  githubToken,
  onChangeGithubToken,
  onWorkspaceCloned,
}: {
  open: boolean;
  onClose: () => void;
  activeTab: DevPackTab;
  onChangeTab: (tab: DevPackTab) => void;
  projectSlug: string;
  githubToken: string;
  onChangeGithubToken: (tok: string) => void;
  onWorkspaceCloned?: (slug: string) => void;
}) {
  // MCP state
  const [connectors, setConnectors] = useState<McpConnectorItem[]>([]);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpTransport, setMcpTransport] = useState<"http" | "sse">("http");
  const [mcpAuth, setMcpAuth] = useState("");
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);

  // GitHub state
  const [ghInput, setGhInput] = useState(githubToken);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghConnected, setGhConnected] = useState(false);
  const [ghSource, setGhSource] = useState<"session" | "server" | null>(null);
  const [ghAccount, setGhAccount] = useState<GitHubAccount | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepo[]>([]);
  const [ghRepoSearch, setGhRepoSearch] = useState("");
  const [gitStatus, setGitStatus] = useState<GitStatusInfo | null>(null);
  const [commitMsg, setCommitMsg] = useState("");
  const [pushBranch, setPushBranch] = useState("");
  const [prTitle, setPrTitle] = useState("");
  const [ghBusy, setGhBusy] = useState<string | null>(null);
  const [createdPrUrl, setCreatedPrUrl] = useState<string | null>(null);

  // Packages state
  const [pkgLoading, setPkgLoading] = useState(false);
  const [installedDeps, setInstalledDeps] = useState<Record<string, string>>({});
  const [installedDevDeps, setInstalledDevDeps] = useState<Record<string, string>>({});
  const [pkgQuery, setPkgQuery] = useState("");
  const [pkgResults, setPkgResults] = useState<SearchPkg[]>([]);
  const [pkgBusy, setPkgBusy] = useState<string | null>(null);

  // Env state
  const [envVars, setEnvVars] = useState<MaskedEnvVar[]>([]);
  const [envKey, setEnvKey] = useState("");
  const [envVal, setEnvVal] = useState("");
  const [envBusy, setEnvBusy] = useState(false);

  // Shared inline feedback
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const flash = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
  };

  const loadMcp = useCallback(async () => {
    setMcpLoading(true);
    try {
      const res = await fetch("/api/coding/devpack/mcp", { cache: "no-store" });
      const json = (await res.json()) as { connectors?: McpConnectorItem[] };
      setConnectors(json.connectors ?? []);
    } finally {
      setMcpLoading(false);
    }
  }, []);

  const loadGitHub = useCallback(
    async (tokOverride?: string, q?: string) => {
      setGhLoading(true);
      try {
        const tok = tokOverride !== undefined ? tokOverride : githubToken;
        const headers: Record<string, string> = {};
        if (tok.trim()) headers["x-gyra-github-token"] = tok.trim();
        const url = `/api/coding/devpack/github?project=${encodeURIComponent(projectSlug)}${
          q ? `&q=${encodeURIComponent(q)}` : ""
        }`;
        const res = await fetch(url, { headers, cache: "no-store" });
        const json = (await res.json()) as {
          connected?: boolean;
          tokenSource?: "session" | "server" | null;
          account?: GitHubAccount | null;
          repos?: GitHubRepo[];
          gitStatus?: GitStatusInfo | null;
          error?: string;
        };
        setGhConnected(Boolean(json.connected));
        setGhSource(json.tokenSource ?? null);
        setGhAccount(json.account ?? null);
        setGhRepos(json.repos ?? []);
        setGitStatus(json.gitStatus ?? null);
        if (!res.ok && json.error) {
          flash("err", json.error);
        }
      } finally {
        setGhLoading(false);
      }
    },
    [githubToken, projectSlug],
  );

  const loadPackages = useCallback(
    async (q = "") => {
      setPkgLoading(true);
      try {
        const url = `/api/coding/devpack/packages?project=${encodeURIComponent(projectSlug)}${
          q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""
        }`;
        const res = await fetch(url, { cache: "no-store" });
        const json = (await res.json()) as {
          installed?: {
            dependencies: Record<string, string>;
            devDependencies: Record<string, string>;
          };
          searchResults?: SearchPkg[];
        };
        setInstalledDeps(json.installed?.dependencies ?? {});
        setInstalledDevDeps(json.installed?.devDependencies ?? {});
        if (q.trim()) setPkgResults(json.searchResults ?? []);
      } finally {
        setPkgLoading(false);
      }
    },
    [projectSlug],
  );

  const loadEnv = useCallback(async () => {
    const res = await fetch(
      `/api/coding/devpack/env?project=${encodeURIComponent(projectSlug)}`,
      { cache: "no-store" },
    );
    const json = (await res.json()) as { vars?: MaskedEnvVar[] };
    setEnvVars(json.vars ?? []);
  }, [projectSlug]);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setGhInput(githubToken);
    if (activeTab === "mcp") void loadMcp();
    if (activeTab === "github") void loadGitHub();
    if (activeTab === "packages") void loadPackages();
    if (activeTab === "env") void loadEnv();
  }, [open, activeTab, githubToken, loadMcp, loadGitHub, loadPackages, loadEnv]);

  if (!open) return null;

  // --- MCP handlers ---
  const handleAddMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setMcpBusyId("add");
    try {
      const res = await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert",
          name: mcpName,
          url: mcpUrl,
          transport: mcpTransport,
          authHeader: mcpAuth,
          enabled: true,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        connected?: boolean;
        warning?: string;
        error?: string;
        connectors?: McpConnectorItem[];
      };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Could not save connector.");
      } else {
        setConnectors(json.connectors ?? []);
        setMcpName("");
        setMcpUrl("");
        setMcpAuth("");
        flash(
          json.connected ? "ok" : "err",
          json.connected
            ? "MCP connector saved and tools discovered."
            : `Saved connector, but handshake returned: ${json.warning || "unreachable"}`,
        );
      }
    } finally {
      setMcpBusyId(null);
    }
  };

  const handleMcpAction = async (
    id: string,
    action: "test" | "toggle" | "delete",
    enabled?: boolean,
  ) => {
    setNotice(null);
    setMcpBusyId(id);
    try {
      const res = await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id, enabled }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        connectors?: McpConnectorItem[];
      };
      if (json.connectors) setConnectors(json.connectors);
      if (action === "test") {
        flash(
          json.ok ? "ok" : "err",
          json.ok ? "MCP handshake succeeded and tool list refreshed." : json.error || "Connection failed.",
        );
      }
    } finally {
      setMcpBusyId(null);
    }
  };

  // --- GitHub handlers ---
  const handleConnectGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const cleaned = ghInput.trim();
    onChangeGithubToken(cleaned);
    await loadGitHub(cleaned, ghRepoSearch);
    if (cleaned) {
      flash("ok", "GitHub session token connected.");
    }
  };

  const handleCloneRepo = async (fullName: string) => {
    setNotice(null);
    setGhBusy(`clone:${fullName}`);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (githubToken.trim()) headers["x-gyra-github-token"] = githubToken.trim();
      const res = await fetch("/api/coding/devpack/github", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "clone", repo: fullName }),
      });
      const json = (await res.json()) as { ok?: boolean; slug?: string; fileCount?: number; error?: string };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Clone failed.");
      } else {
        flash("ok", `Cloned ${fullName} into workspace "${json.slug}" (${json.fileCount} files).`);
        if (json.slug) onWorkspaceCloned?.(json.slug);
        await loadGitHub();
      }
    } finally {
      setGhBusy(null);
    }
  };

  const handleCommitPush = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setGhBusy("push");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (githubToken.trim()) headers["x-gyra-github-token"] = githubToken.trim();
      const res = await fetch("/api/coding/devpack/github", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "commit_push",
          project: projectSlug,
          message: commitMsg || "Update workspace via Vinsin",
          branch: pushBranch.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; branch?: string; commitSha?: string; error?: string };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Commit & push failed.");
      } else {
        setCommitMsg("");
        flash("ok", `Pushed ${json.commitSha} to branch ${json.branch}.`);
        await loadGitHub();
      }
    } finally {
      setGhBusy(null);
    }
  };

  const handleCreatePr = async () => {
    setNotice(null);
    setGhBusy("pr");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (githubToken.trim()) headers["x-gyra-github-token"] = githubToken.trim();
      const res = await fetch("/api/coding/devpack/github", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_pr",
          project: projectSlug,
          title: prTitle.trim() || `Update from Vinsin (${gitStatus?.branch ?? "branch"})`,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; pr?: { number: number; url: string }; error?: string };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Could not create Pull Request.");
      } else if (json.pr) {
        setCreatedPrUrl(json.pr.url);
        setPrTitle("");
        flash("ok", `Opened Pull Request #${json.pr.number}.`);
      }
    } finally {
      setGhBusy(null);
    }
  };

  // --- Packages handlers ---
  const handleInstallPackages = async (packages: string[], dev = false) => {
    setNotice(null);
    setPkgBusy(packages.join(","));
    try {
      const res = await fetch("/api/coding/devpack/packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "install", project: projectSlug, packages, dev }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        packages?: { dependencies: Record<string, string>; devDependencies: Record<string, string> };
      };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Package install failed.");
      } else {
        setInstalledDeps(json.packages?.dependencies ?? {});
        setInstalledDevDeps(json.packages?.devDependencies ?? {});
        flash("ok", `Installed ${packages.join(", ")} into ${projectSlug}.`);
      }
    } finally {
      setPkgBusy(null);
    }
  };

  const handleRemovePackage = async (pkgName: string) => {
    setNotice(null);
    setPkgBusy(pkgName);
    try {
      const res = await fetch("/api/coding/devpack/packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", project: projectSlug, packages: [pkgName] }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        packages?: { dependencies: Record<string, string>; devDependencies: Record<string, string> };
      };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Uninstall failed.");
      } else {
        setInstalledDeps(json.packages?.dependencies ?? {});
        setInstalledDevDeps(json.packages?.devDependencies ?? {});
        flash("ok", `Removed ${pkgName} from ${projectSlug}.`);
      }
    } finally {
      setPkgBusy(null);
    }
  };

  // --- Env handlers ---
  const handleAddEnv = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setEnvBusy(true);
    try {
      const res = await fetch("/api/coding/devpack/env", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set", project: projectSlug, key: envKey, value: envVal }),
      });
      const json = (await res.json()) as { ok?: boolean; vars?: MaskedEnvVar[]; error?: string };
      if (!res.ok || !json.ok) {
        flash("err", json.error || "Failed to save variable.");
      } else {
        setEnvVars(json.vars ?? []);
        setEnvKey("");
        setEnvVal("");
        flash("ok", "Saved variable to isolated project environment.");
      }
    } finally {
      setEnvBusy(false);
    }
  };

  const handleDeleteEnv = async (key: string) => {
    setEnvBusy(true);
    try {
      const res = await fetch("/api/coding/devpack/env", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", project: projectSlug, key }),
      });
      const json = (await res.json()) as { ok?: boolean; vars?: MaskedEnvVar[] };
      if (json.vars) setEnvVars(json.vars);
    } finally {
      setEnvBusy(false);
    }
  };

  const TABS: Array<{ id: DevPackTab; label: string; Icon: typeof Plug }> = [
    { id: "mcp", label: "MCP Connectors", Icon: Plug },
    { id: "github", label: "GitHub", Icon: GitBranch },
    { id: "packages", label: "Packages", Icon: Package },
    { id: "env", label: "Project Env", Icon: KeyRound },
  ];

  const allInstalled = [
    ...Object.entries(installedDeps).map(([name, ver]) => ({ name, ver, dev: false })),
    ...Object.entries(installedDevDeps).map(([name, ver]) => ({ name, ver, dev: true })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div onClick={onClose} className="fixed inset-0 bg-black/75" aria-hidden="true" />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-[740px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#121215] shadow-[0_28px_80px_rgba(0,0,0,0.92)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-[#18181D] text-sky-400">
              <Plug className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-[14px] font-semibold text-zinc-100">
                Vinsin Dev Pack &amp; Connectors
              </h3>
              <p className="truncate font-mono text-[10.5px] text-zinc-500">
                Active project: {projectSlug} · Tools are wired directly to your AI agent
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Dev Pack"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.06] bg-[#0D0D10] px-3 py-1.5">
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setNotice(null);
                  onChangeTab(id);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-white/15 bg-[#1B1B20] text-white"
                    : "border-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Inline Notice */}
        {notice && (
          <div
            role="status"
            className={`mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[12px] ${
              notice.kind === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {notice.kind === "ok" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              )}
              <span className="truncate">{notice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 gyra-scroll">
          {/* ===================== TAB 1: MCP CONNECTORS ===================== */}
          {activeTab === "mcp" && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                    Quick Connector Presets
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {MCP_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setMcpName(p.name);
                        setMcpUrl(p.url);
                        setMcpTransport(p.transport);
                      }}
                      className="rounded-xl border border-white/[0.08] bg-[#0D0D10] p-2.5 text-left hover:border-white/18 hover:bg-[#15151A] transition-colors cursor-pointer"
                    >
                      <div className="text-[12px] font-medium text-zinc-200">{p.name}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">{p.note}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Add MCP Connector Form */}
              <form
                onSubmit={(e) => void handleAddMcp(e)}
                className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3.5 space-y-2.5"
              >
                <div className="text-[12.5px] font-medium text-zinc-200">Add MCP Server</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="Connector name"
                    className="rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-[12px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                  <input
                    type="url"
                    required
                    value={mcpUrl}
                    onChange={(e) => setMcpUrl(e.target.value)}
                    placeholder="https://mcp.example.com/mcp"
                    className="sm:col-span-2 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={mcpTransport}
                    onChange={(e) => setMcpTransport(e.target.value as "http" | "sse")}
                    className="rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
                  >
                    <option value="http">Streamable HTTP</option>
                    <option value="sse">SSE</option>
                  </select>
                  <input
                    type="password"
                    value={mcpAuth}
                    onChange={(e) => setMcpAuth(e.target.value)}
                    placeholder="Optional Bearer token / Auth header"
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                  <button
                    type="submit"
                    disabled={mcpBusyId !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-[12px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-45 cursor-pointer"
                  >
                    {mcpBusyId === "add" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    Connect &amp; Discover
                  </button>
                </div>
              </form>

              {/* Connected MCP List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                    Configured Connectors ({connectors.length})
                  </span>
                  {mcpLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500" />}
                </div>

                {connectors.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#0D0D10] px-4 py-6 text-center text-[12.5px] text-zinc-500">
                    No MCP connectors added yet. Pick a preset above or paste any HTTPS MCP server
                    URL to expose its tools directly to Vinsin&apos;s coding agent.
                  </div>
                ) : (
                  connectors.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                c.lastStatus === "connected"
                                  ? "bg-emerald-400"
                                  : c.lastStatus === "error"
                                    ? "bg-amber-400"
                                    : "bg-zinc-500"
                              }`}
                            />
                            <span className="truncate text-[13px] font-medium text-zinc-100">
                              {c.name}
                            </span>
                            <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-zinc-400">
                              {c.transport}
                            </span>
                            <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                              {c.tools.length} tools
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-zinc-500">
                            {c.url}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={mcpBusyId === c.id}
                            onClick={() => void handleMcpAction(c.id, "test")}
                            title="Test connection & refresh tools"
                            className="rounded-lg border border-white/10 bg-[#15151A] px-2 py-1 font-mono text-[10.5px] text-zinc-300 hover:text-white cursor-pointer"
                          >
                            {mcpBusyId === c.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "Sync"
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMcpAction(c.id, "toggle", !c.enabled)}
                            className={`rounded-lg border px-2 py-1 font-mono text-[10.5px] cursor-pointer ${
                              c.enabled
                                ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                                : "border-white/10 bg-[#15151A] text-zinc-500"
                            }`}
                          >
                            {c.enabled ? "On" : "Off"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMcpAction(c.id, "delete")}
                            aria-label={`Delete ${c.name}`}
                            className="rounded-lg p-1 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {c.lastError && (
                        <div className="font-mono text-[10.5px] text-amber-300/90">
                          {c.lastError}
                        </div>
                      )}

                      {c.tools.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {c.tools.slice(0, 12).map((t) => (
                            <span
                              key={t.name}
                              title={t.description}
                              className="rounded border border-white/[0.08] bg-[#141419] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                            >
                              {t.name}
                            </span>
                          ))}
                          {c.tools.length > 12 && (
                            <span className="font-mono text-[10px] text-zinc-500">
                              +{c.tools.length - 12} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {/* ===================== TAB 2: GITHUB CONNECTION ===================== */}
          {activeTab === "github" && (
            <>
              {/* Connect Token Box */}
              <form
                onSubmit={(e) => void handleConnectGitHub(e)}
                className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-zinc-100">
                    GitHub Account Connection
                  </span>
                  {ghConnected && ghAccount ? (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      @{ghAccount.login} ({ghSource === "server" ? "Server" : "Session"})
                    </span>
                  ) : (
                    <span className="font-mono text-[10.5px] text-zinc-500">Not connected</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    value={ghInput}
                    onChange={(e) => setGhInput(e.target.value)}
                    placeholder="Paste GitHub Personal Access Token (ghp_... or github_pat_...)"
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                  <button
                    type="submit"
                    disabled={ghLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-[12px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-45 cursor-pointer"
                  >
                    {ghLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {ghConnected ? "Reconnect" : "Connect GitHub"}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Enables cloning private &amp; public repos into isolated workspaces, pushing
                  commits, and opening Pull Requests both here and via the AI agent.
                </p>
              </form>

              {/* Active Workspace Git Status & Push / PR Controls */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-zinc-100">
                    <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                    Workspace Git Status ({projectSlug})
                  </span>
                  {gitStatus?.initialized ? (
                    <span className="font-mono text-[10.5px] text-zinc-400">
                      {gitStatus.repoFullName ?? "local"} · {gitStatus.branch}
                    </span>
                  ) : (
                    <span className="font-mono text-[10.5px] text-zinc-500">No Git repo linked</span>
                  )}
                </div>

                {gitStatus?.initialized ? (
                  <>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-400">
                      <span>Changed files: {gitStatus.changedFiles.length}</span>
                      {gitStatus.lastCommit && (
                        <span className="truncate text-zinc-500">Last: {gitStatus.lastCommit}</span>
                      )}
                    </div>

                    <form onSubmit={(e) => void handleCommitPush(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={commitMsg}
                        onChange={(e) => setCommitMsg(e.target.value)}
                        placeholder="Commit message"
                        className="sm:col-span-2 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-[12px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                      />
                      <input
                        type="text"
                        value={pushBranch}
                        onChange={(e) => setPushBranch(e.target.value)}
                        placeholder={`Branch (${gitStatus.branch})`}
                        className="rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                      />
                      <div className="sm:col-span-3 flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          disabled={ghBusy !== null || !ghConnected}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1A1A20] px-3 py-1.5 text-[12px] font-medium text-zinc-100 hover:bg-[#23232B] disabled:opacity-40 cursor-pointer"
                        >
                          {ghBusy === "push" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          Commit &amp; Push
                        </button>

                        <input
                          type="text"
                          value={prTitle}
                          onChange={(e) => setPrTitle(e.target.value)}
                          placeholder="Pull Request title"
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-[12px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                        />
                        <button
                          type="button"
                          disabled={ghBusy !== null || !ghConnected}
                          onClick={() => void handleCreatePr()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                        >
                          {ghBusy === "pr" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <GitPullRequest className="h-3.5 w-3.5" />
                          )}
                          Open PR
                        </button>
                      </div>
                    </form>

                    {createdPrUrl && (
                      <a
                        href={createdPrUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 font-mono text-[11px] text-sky-400 hover:text-sky-300"
                      >
                        View Pull Request <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </>
                ) : (
                  <p className="text-[12px] text-zinc-500">
                    Clone any repository below to link Git branches, commits, and Pull Requests.
                  </p>
                )}
              </div>

              {/* Repositories List */}
              {ghConnected && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                      Your Repositories ({ghRepos.length})
                    </span>
                    <div className="relative w-52">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                      <input
                        type="text"
                        value={ghRepoSearch}
                        onChange={(e) => {
                          setGhRepoSearch(e.target.value);
                          void loadGitHub(undefined, e.target.value);
                        }}
                        placeholder="Filter repos…"
                        className="w-full rounded-lg border border-white/10 bg-[#09090B] py-1 pl-8 pr-2.5 text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none"
                      />
                    </div>
                  </div>

                  <div className="max-h-56 divide-y divide-white/[0.05] overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0E0E11] gyra-scroll">
                    {ghRepos.map((repo) => (
                      <div
                        key={repo.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-mono text-[12px] font-medium text-zinc-100">
                              {repo.fullName}
                            </span>
                            {repo.private && (
                              <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                                private
                              </span>
                            )}
                          </div>
                          {repo.description && (
                            <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                              {repo.description}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={ghBusy !== null}
                          onClick={() => void handleCloneRepo(repo.fullName)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#17171C] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[#22222A] disabled:opacity-40 cursor-pointer"
                        >
                          {ghBusy === `clone:${repo.fullName}` ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3" />
                          )}
                          Clone
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ===================== TAB 3: PACKAGES & PLUGINS ===================== */}
          {activeTab === "packages" && (
            <>
              {/* Curated 1-Click Dev Pack Bundles */}
              <div className="space-y-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                  1-Click Dev Pack Bundles
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {DEV_PACK_BUNDLES.map((b) => {
                    const already = b.packages.every((p) => p in installedDeps || p in installedDevDeps);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={pkgBusy !== null}
                        onClick={() => void handleInstallPackages(b.packages)}
                        className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0E0E11] p-2.5 text-left hover:border-white/18 hover:bg-[#16161B] disabled:opacity-45 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[12px] font-medium text-zinc-100">{b.label}</span>
                          {already ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          ) : pkgBusy === b.packages.join(",") ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400 shrink-0" />
                          ) : (
                            <Plus className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                          )}
                        </div>
                        <span className="mt-1 font-mono text-[10px] text-zinc-500 truncate">
                          {b.packages.join(", ")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Search npm Registry */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadPackages(pkgQuery);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="text"
                    value={pkgQuery}
                    onChange={(e) => setPkgQuery(e.target.value)}
                    placeholder="Search npm packages (e.g. framer-motion, stripe, drizzle-orm)…"
                    className="w-full rounded-lg border border-white/10 bg-[#09090B] py-2 pl-9 pr-3 text-[12px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pkgLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#19191E] px-3 py-2 text-[12px] font-medium text-zinc-100 hover:bg-[#222229] cursor-pointer"
                >
                  {pkgLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  Search
                </button>
              </form>

              {pkgResults.length > 0 && (
                <div className="max-h-44 divide-y divide-white/[0.05] overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0E0E11] gyra-scroll">
                  {pkgResults.map((p) => (
                    <div key={p.name} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-mono text-[12px] font-medium text-zinc-100">
                            {p.name}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500">v{p.version}</span>
                        </div>
                        {p.description && (
                          <p className="truncate text-[11px] text-zinc-500">{p.description}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={pkgBusy !== null}
                        onClick={() => void handleInstallPackages([p.name])}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-45 cursor-pointer"
                      >
                        {pkgBusy === p.name ? <Loader2 className="h-3 w-3 animate-spin" /> : "Install"}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Installed Dependencies */}
              <div className="space-y-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                  Installed in {projectSlug} ({allInstalled.length})
                </span>
                {allInstalled.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#0D0D10] px-4 py-4 text-center text-[12px] text-zinc-500">
                    No packages installed in this workspace yet.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.08] bg-[#0E0E11]">
                    {allInstalled.map((pkg) => (
                      <div key={pkg.name} className="flex items-center justify-between gap-2 px-3 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="truncate font-mono text-[12px] text-zinc-200">{pkg.name}</span>
                          <span className="font-mono text-[10.5px] text-zinc-500">{pkg.ver}</span>
                          {pkg.dev && (
                            <span className="rounded border border-white/10 px-1 py-0.5 font-mono text-[9px] text-zinc-400">
                              dev
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={pkgBusy !== null}
                          onClick={() => void handleRemovePackage(pkg.name)}
                          className="rounded-md p-1 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                          aria-label={`Remove ${pkg.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ===================== TAB 4: PROJECT ENV ===================== */}
          {activeTab === "env" && (
            <>
              <form
                onSubmit={(e) => void handleAddEnv(e)}
                className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3.5 space-y-2.5"
              >
                <div className="text-[12.5px] font-medium text-zinc-100">
                  Add Project Environment Variable
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={envKey}
                    onChange={(e) => setEnvKey(e.target.value.toUpperCase())}
                    placeholder="API_BASE_URL"
                    className="rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                  <input
                    type="password"
                    required
                    value={envVal}
                    onChange={(e) => setEnvVal(e.target.value)}
                    placeholder="Value (stored isolated to this project)"
                    className="sm:col-span-2 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/30"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-500">
                    Automatically injected when running commands or tests in {projectSlug}.
                  </span>
                  <button
                    type="submit"
                    disabled={envBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-[12px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-45 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save Secret
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                  Saved Secrets ({envVars.length})
                </span>
                {envVars.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#0D0D10] px-4 py-5 text-center text-[12px] text-zinc-500">
                    No project environment variables configured yet.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.08] bg-[#0E0E11]">
                    {envVars.map((v) => (
                      <div key={v.key} className="flex items-center justify-between gap-2 px-3 py-2">
                        <div className="flex items-center gap-3 min-w-0 font-mono text-[11.5px]">
                          <span className="text-amber-300">{v.key}</span>
                          <span className="text-zinc-500">{v.masked}</span>
                        </div>
                        <button
                          type="button"
                          disabled={envBusy}
                          onClick={() => void handleDeleteEnv(v.key)}
                          className="rounded-md p-1 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                          aria-label={`Delete ${v.key}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
