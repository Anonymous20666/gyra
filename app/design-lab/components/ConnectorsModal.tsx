"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Cpu,
  KeyRound,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import type { ConnectorItem } from "../data/prototypeEngine";

type ManagerTab = "integrations" | "sandboxes" | "custom_mcp" | "packages" | "secrets" | "owner_keys";

interface IntegrationToolsetSpec {
  id: string;
  label: string;
  description: string;
  mutating: boolean;
}

interface IntegrationCredentialField {
  key: string;
  envVar: string;
  label: string;
  placeholder: string;
  helpText: string;
  required: boolean;
  secret: boolean;
}

interface IntegrationItem {
  spec: {
    id: string;
    name: string;
    tagline: string;
    beginnerDescription: string;
    category: string;
    transport: string;
    officialMcpUrl?: string;
    authKind: "none" | "api_key" | "oauth_or_pat" | "optional_api_key";
    oauthStartPath?: string;
    docsUrl: string;
    credentialFields: IntegrationCredentialField[];
    toolsets: IntegrationToolsetSpec[];
  };
  enabled: boolean;
  status: "connected" | "ready_local" | "not_connected" | "setup_required" | "degraded" | "error";
  statusLabel: string;
  statusDetail: string;
  permissionLevel: "read_only" | "ask_before_write" | "read_write";
  enabledToolsets: string[];
  selectedScope: string | null;
  hasCredentials: boolean;
  missingRequiredKeys: string[];
  lastLatencyMs: number | null;
  lastError: string | null;
  discoveredToolsCount: number;
}

interface SandboxDescriptor {
  id: string;
  name: string;
  tagline: string;
  isolationLevel: string;
  persistenceModel: string;
  coldStartLabel: string;
  gpuSupported: boolean;
  configured: boolean;
  active: boolean;
  requiredEnvVars: string[];
  recommendedFor: string;
}

interface OwnerChecklistItem {
  provider: string;
  envVar: string;
  purpose: string;
  requiredFor: string;
  configuredNow: boolean;
  whereToGet: string;
}

interface LiveMcpConnector {
  id: string;
  name: string;
  url: string;
  transport: "http" | "sse";
  enabled: boolean;
  lastStatus: string;
  lastError?: string;
  tools: Array<{ name: string; description?: string }>;
}

interface WorkspaceMcpServerItem {
  name: string;
  transport: string;
  command?: string;
  args?: string[];
  url?: string;
  enabled: boolean;
  status?: "connected" | "error" | "untested";
  tools?: Array<{ name: string; description?: string }>;
  resources?: Array<{ uri: string; name: string }>;
  error?: string;
}

interface AuditActivityRow {
  id: string;
  action: string;
  status: string;
  summary: string;
  createdAt: number;
}

interface ConnectorsModalProps {
  open: boolean;
  initialView: "overview" | "browse";
  dark: boolean;
  projectSlug?: string;
  connectors: ConnectorItem[];
  connectorDiscovery: boolean;
  onToggleDiscovery: (next: boolean) => void;
  onToggleConnector: (id: string) => void;
  onAddCustomMcp: (name: string, mcpUrl: string) => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

const CATEGORY_PILLS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "code_git", label: "Git" },
  { id: "browser_testing", label: "Browser" },
  { id: "docs", label: "Docs" },
  { id: "cloud_deploy", label: "Cloud" },
  { id: "database", label: "Databases" },
  { id: "design_issues", label: "Design & Issues" },
  { id: "security_monitoring", label: "Security" },
];

export function ConnectorsModal({
  open,
  dark,
  projectSlug = "gyra-starter",
  onNotify,
  onClose,
}: ConnectorsModalProps) {
  const [tab, setTab] = useState<ManagerTab>("integrations");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);

  // Catalog + Sandboxes + Owner Setup Checklist
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [sandboxes, setSandboxes] = useState<SandboxDescriptor[]>([]);
  const [ownerChecklist, setOwnerChecklist] = useState<OwnerChecklistItem[]>([]);
  const [githubOauthReady, setGithubOauthReady] = useState(false);
  const [copiedOwnerList, setCopiedOwnerList] = useState(false);

  // Selected Provider Detail State
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [credDraft, setCredDraft] = useState<Record<string, string>>({});
  const [scopeDraft, setScopeDraft] = useState("");
  const [providerResources, setProviderResources] = useState<Array<{ id: string; label: string }>>([]);
  const [providerActivity, setProviderActivity] = useState<AuditActivityRow[]>([]);

  // Custom MCP state
  const [mcpList, setMcpList] = useState<LiveMcpConnector[]>([]);
  const [wsMcpList, setWsMcpList] = useState<WorkspaceMcpServerItem[]>([]);
  const [addingMcp, setAddingMcp] = useState(false);
  const [mcpScope, setMcpScope] = useState<"global_https" | "workspace_stdio">("global_https");
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpAuth, setMcpAuth] = useState("");
  const [mcpCommand, setMcpCommand] = useState("npx");
  const [mcpArgsText, setMcpArgsText] = useState("-y @modelcontextprotocol/server-filesystem .");

  // Packages state
  const [deps, setDeps] = useState<Record<string, string>>({});
  const [devDeps, setDevDeps] = useState<Record<string, string>>({});
  const [pkgSearch, setPkgSearch] = useState("");
  const [pkgResults, setPkgResults] = useState<Array<{ name: string; version: string; description: string }>>([]);

  // Workspace Secrets state
  const [envVars, setEnvVars] = useState<Array<{ key: string; masked: string }>>([]);
  const [envKey, setEnvKey] = useState("");
  const [envVal, setEnvVal] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const loadAll = useCallback(async () => {
    try {
      const [intRes, mcpRes, pkgRes, envRes] = await Promise.all([
        fetch(`/api/coding/integrations?project=${encodeURIComponent(projectSlug)}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        }),
        fetch(`/api/coding/devpack/mcp?project=${encodeURIComponent(projectSlug)}&discover=1`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        }),
        fetch(`/api/coding/devpack/packages?project=${encodeURIComponent(projectSlug)}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        }),
        fetch(`/api/coding/devpack/env?project=${encodeURIComponent(projectSlug)}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        }),
      ]);

      if (intRes.ok) {
        const d = (await intRes.json()) as {
          integrations?: IntegrationItem[];
          sandboxes?: SandboxDescriptor[];
          ownerCredentialsChecklist?: OwnerChecklistItem[];
          oauthConfigured?: { github?: boolean };
        };
        setIntegrations(d.integrations ?? []);
        setSandboxes(d.sandboxes ?? []);
        setOwnerChecklist(d.ownerCredentialsChecklist ?? []);
        setGithubOauthReady(Boolean(d.oauthConfigured?.github));
      }
      if (mcpRes.ok) {
        const d = (await mcpRes.json()) as {
          connectors?: LiveMcpConnector[];
          workspaceServers?: WorkspaceMcpServerItem[];
        };
        setMcpList(d.connectors ?? []);
        setWsMcpList(d.workspaceServers ?? []);
      }
      if (pkgRes.ok) {
        const d = (await pkgRes.json()) as {
          installed?: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
        };
        setDeps(d.installed?.dependencies ?? {});
        setDevDeps(d.installed?.devDependencies ?? {});
      }
      if (envRes.ok) {
        const d = (await envRes.json()) as { vars?: Array<{ key: string; masked: string }> };
        setEnvVars(d.vars ?? []);
      }
    } catch {
      // ignore transient network error
    }
  }, [projectSlug]);

  useEffect(() => {
    if (open) void loadAll();
  }, [open, loadAll]);

  const loadProviderDetail = useCallback(
    async (id: string) => {
      setProviderActivity([]);
      setProviderResources([]);
      try {
        const res = await fetch(
          `/api/coding/integrations/${encodeURIComponent(id)}?project=${encodeURIComponent(projectSlug)}`,
          { headers: workspaceClientHeaders(), cache: "no-store" },
        );
        if (res.ok) {
          const data = (await res.json()) as { activity?: AuditActivityRow[]; integration?: IntegrationItem };
          setProviderActivity(data.activity ?? []);
          if (data.integration) {
            setScopeDraft(data.integration.selectedScope ?? "");
          }
        }
      } catch {
        // ignore
      }
    },
    [projectSlug],
  );

  const selectedIntegration = useMemo(
    () => integrations.find((i) => i.spec.id === selectedId) ?? null,
    [integrations, selectedId],
  );

  const filteredIntegrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return integrations.filter((item) => {
      if (categoryFilter !== "all" && item.spec.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.spec.name.toLowerCase().includes(q) ||
        item.spec.tagline.toLowerCase().includes(q) ||
        item.spec.beginnerDescription.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, integrations, searchQuery]);

  if (!open) return null;

  const panelBg = dark
    ? "bg-[#121419] text-[#F3F4F6] border-white/[0.1]"
    : "bg-white text-[#141517] border-zinc-200";
  const cardBg = dark
    ? "bg-[#181B22] border-white/[0.08]"
    : "bg-[#F7F6F3] border-zinc-200/90";
  const inputBg = dark
    ? "bg-[#0D0F14] border-white/[0.12] text-white"
    : "bg-white border-zinc-300 text-zinc-900";
  const subtleBorder = dark ? "border-white/[0.08]" : "border-zinc-200";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const pillSecondary = dark
    ? "rounded-full border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.09] cursor-pointer transition-colors"
    : "rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-[11.5px] font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer transition-colors";
  const pillPrimary =
    "rounded-full bg-[#2563EB] px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-45 cursor-pointer transition-colors";

  const statusPillClass = (st: IntegrationItem["status"]) => {
    if (st === "connected" || st === "ready_local") {
      return "bg-emerald-500/15 text-emerald-400 border border-emerald-500/25";
    }
    if (st === "error") {
      return "bg-rose-500/15 text-rose-300 border border-rose-500/25";
    }
    if (st === "setup_required") {
      return "bg-amber-500/15 text-amber-300 border border-amber-500/25";
    }
    return dark
      ? "bg-white/[0.06] text-zinc-400 border border-white/[0.08]"
      : "bg-zinc-100 text-zinc-600 border border-zinc-200";
  };

  const openProviderDetail = (item: IntegrationItem) => {
    setSelectedId(item.spec.id);
    setCredDraft({});
    setScopeDraft(item.selectedScope ?? "");
    setError(null);
    setSuccessNote(null);
    void loadProviderDetail(item.spec.id);
  };

  const mutateIntegration = async (
    id: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) => {
    setBusy(true);
    setError(null);
    setSuccessNote(null);
    try {
      const res = await fetch(`/api/coding/integrations/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ project: projectSlug, ...payload }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        probe?: { detail?: string; latencyMs?: number };
        resources?: Array<{ id: string; label: string }>;
      };
      if (Array.isArray(data.resources)) setProviderResources(data.resources);
      await loadAll();
      await loadProviderDetail(id);
      if (!res.ok || data.ok === false) {
        setError(data.error || data.probe?.detail || "Action failed.");
        return;
      }
      const msg = data.probe?.detail ? `${successMsg} — ${data.probe.detail}` : successMsg;
      setSuccessNote(msg);
      onNotify?.(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusy(false);
    }
  };

  const copyOwnerChecklistText = async () => {
    const missing = ownerChecklist.filter((c) => !c.configuredNow);
    const configured = ownerChecklist.filter((c) => c.configuredNow);
    const lines = [
      "# Vinsin Engineering Platform — Environment Keys Checklist",
      "",
      "Add any keys you want to activate into `.env.local` (or Vercel / server env) or paste inside Vinsin's Integration Manager:",
      "",
      "## Keys Needed to Unlock Optional Integrations",
      ...missing.map(
        (item) => `- \`${item.envVar}\` (${item.provider}) — ${item.purpose} | Get it: ${item.whereToGet}`,
      ),
      "",
      ...(configured.length > 0
        ? [
            "## Already Configured on Server",
            ...configured.map((item) => `- \`${item.envVar}\` (${item.provider}) — Active`),
          ]
        : []),
    ].join("\n");

    try {
      await navigator.clipboard.writeText(lines);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = lines;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedOwnerList(true);
    onNotify?.("Copied owner credentials checklist to clipboard.");
    window.setTimeout(() => setCopiedOwnerList(false), 2200);
  };

  const handleAddCustomMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const payload =
        mcpScope === "workspace_stdio"
          ? {
              action: "workspace_upsert",
              project: projectSlug,
              name: mcpName.trim(),
              transport: "stdio",
              command: mcpCommand.trim(),
              args: mcpArgsText.trim().split(/\s+/).filter(Boolean),
              enabled: true,
            }
          : {
              action: "upsert",
              name: mcpName.trim(),
              url: mcpUrl.trim(),
              authHeader: mcpAuth.trim() || undefined,
              enabled: true,
            };
      const res = await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; warning?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to add MCP server.");
        return;
      }
      setMcpName("");
      setMcpUrl("");
      setMcpAuth("");
      setAddingMcp(false);
      await loadAll();
      onNotify?.(data.warning ? `Saved MCP server (${data.warning})` : "Connected MCP server.");
    } finally {
      setBusy(false);
    }
  };

  const handleMcpAction = async (action: "toggle" | "test" | "delete", id: string, enabled?: boolean) => {
    setBusy(true);
    try {
      await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action, id, enabled }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteWorkspaceMcp = async (serverName: string) => {
    setBusy(true);
    try {
      await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action: "workspace_delete", project: projectSlug, name: serverName }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleSearchPackages = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgSearch.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/coding/devpack/packages?project=${encodeURIComponent(projectSlug)}&q=${encodeURIComponent(pkgSearch.trim())}`,
        { headers: workspaceClientHeaders() },
      );
      const data = (await res.json()) as { searchResults?: Array<{ name: string; version: string; description: string }> };
      setPkgResults(data.searchResults ?? []);
    } finally {
      setBusy(false);
    }
  };

  const handlePackageMutate = async (action: "install" | "remove", pkgName: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coding/devpack/packages", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action, project: projectSlug, packages: [pkgName] }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || `Package ${action} failed.`);
        return;
      }
      await loadAll();
      onNotify?.(`${action === "install" ? "Installed" : "Removed"} ${pkgName}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!envKey.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coding/devpack/env", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action: "set", project: projectSlug, key: envKey.trim().toUpperCase(), value: envVal }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to save secret.");
        return;
      }
      setEnvKey("");
      setEnvVal("");
      await loadAll();
      onNotify?.("Saved encrypted secret.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSecret = async (key: string) => {
    setBusy(true);
    try {
      await fetch("/api/coding/devpack/env", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action: "delete", project: projectSlug, key }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const readyCount = integrations.filter((i) => i.status === "connected" || i.status === "ready_local").length;
  const neededKeysCount = ownerChecklist.filter((c) => !c.configuredNow).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Vinsin Integration Manager"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[90dvh] w-full sm:max-w-[860px] flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px] border shadow-2xl ${panelBg}`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between border-b px-4 py-3 sm:px-5 sm:py-3.5 ${subtleBorder}`}>
          <div>
            <h2 className="text-[15.5px] font-semibold tracking-tight">Integration Manager</h2>
            <p className={`text-[12px] ${muted}`}>
              Connect the tools you want Vinsin to use · {readyCount} of {integrations.length} active
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Integration Manager"
            className={`flex h-8 w-8 items-center justify-center rounded-full cursor-pointer ${
              dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean Pill Navigation Bar (zero slashes!) */}
        <div className={`flex items-center gap-1.5 overflow-x-auto border-b px-4 py-2.5 ${subtleBorder}`}>
          {(
            [
              ["integrations", `Integrations (${readyCount})`, SlidersHorizontal],
              ["owner_keys", `Setup Keys (${neededKeysCount})`, ClipboardCopy],
              ["sandboxes", "Sandboxes", Cpu],
              ["custom_mcp", `Custom MCP (${mcpList.length + wsMcpList.length})`, Server],
              ["packages", `Packages (${Object.keys(deps).length + Object.keys(devDeps).length})`, Package],
              ["secrets", `Secrets (${envVars.length})`, KeyRound],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setSelectedId(null);
                  setError(null);
                  setSuccessNote(null);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? dark
                      ? "bg-white text-zinc-950"
                      : "bg-zinc-950 text-white"
                    : `${muted} hover:text-current hover:bg-white/[0.05]`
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
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {successNote && (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{successNote}</span>
            </div>
          )}

          {/* TAB 1: CURATED INTEGRATIONS CATALOG + PROVIDER CONFIG DETAIL */}
          {tab === "integrations" && !selectedIntegration && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className={`flex min-w-[200px] flex-1 items-center gap-2 rounded-full border px-3.5 py-1.5 ${inputBg}`}>
                  <Search className={`h-3.5 w-3.5 ${muted}`} />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search GitHub, Playwright, Context7, Sentry, Vercel…"
                    className="w-full bg-transparent text-xs outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setTab("owner_keys")}
                  className={pillSecondary}
                >
                  Copy all setup keys
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_PILLS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`rounded-full px-3 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                      categoryFilter === cat.id
                        ? "bg-[#2563EB] text-white"
                        : dark
                          ? "bg-white/[0.05] text-zinc-400 hover:text-zinc-200"
                          : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredIntegrations.map((item) => (
                  <div
                    key={item.spec.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 ${cardBg}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[13.5px] font-semibold tracking-tight">{item.spec.name}</div>
                          <div className={`text-[11.5px] ${muted}`}>{item.spec.tagline}</div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${statusPillClass(item.status)}`}
                        >
                          {item.statusLabel}
                        </span>
                      </div>
                      <p className={`text-[11.5px] leading-relaxed ${muted}`}>
                        {item.spec.beginnerDescription}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className={`font-mono text-[10.5px] ${muted}`}>
                        {item.enabledToolsets.length}/{item.spec.toolsets.length} toolsets ·{" "}
                        {item.permissionLevel === "read_only"
                          ? "Read only"
                          : item.permissionLevel === "ask_before_write"
                            ? "Ask on write"
                            : "Full"}
                      </span>
                      <button
                        type="button"
                        onClick={() => openProviderDetail(item)}
                        className={
                          item.status === "connected" || item.status === "ready_local"
                            ? pillSecondary
                            : pillPrimary
                        }
                      >
                        {item.status === "connected" || item.status === "ready_local" ? "Manage" : "Connect"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* PROVIDER DETAIL & CONFIGURATION VIEW */}
          {tab === "integrations" && selectedIntegration && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setError(null);
                    setSuccessNote(null);
                  }}
                  className={`inline-flex items-center gap-1.5 ${pillSecondary}`}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>All Integrations</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void mutateIntegration(
                        selectedIntegration.spec.id,
                        { action: "health_check" },
                        "Health check passed",
                      )
                    }
                    className={`inline-flex items-center gap-1.5 ${pillSecondary}`}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                    <span>Test Health</span>
                  </button>
                  {selectedIntegration.hasCredentials && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void mutateIntegration(
                          selectedIntegration.spec.id,
                          { action: "revoke" },
                          `Revoked ${selectedIntegration.spec.name}`,
                        )
                      }
                      className="rounded-full border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-[11.5px] font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      Revoke Access
                    </button>
                  )}
                </div>
              </div>

              <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-semibold">{selectedIntegration.spec.name}</div>
                    <div className={`text-xs ${muted}`}>{selectedIntegration.spec.beginnerDescription}</div>
                  </div>
                  <span className={`rounded-full px-3 py-0.5 text-[11px] font-medium ${statusPillClass(selectedIntegration.status)}`}>
                    {selectedIntegration.statusLabel}
                    {selectedIntegration.lastLatencyMs != null ? ` · ${selectedIntegration.lastLatencyMs}ms` : ""}
                  </span>
                </div>
                <div className={`text-[11.5px] ${muted}`}>{selectedIntegration.statusDetail}</div>
              </div>

              {/* Credentials Form (when provider accepts keys or OAuth) */}
              {selectedIntegration.spec.credentialFields.length > 0 && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void mutateIntegration(
                      selectedIntegration.spec.id,
                      { action: "connect", credentials: credDraft },
                      `Connected ${selectedIntegration.spec.name}`,
                    );
                  }}
                  className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold">Authentication</div>
                    <div className="flex items-center gap-2">
                      {selectedIntegration.spec.id === "github" && githubOauthReady && (
                        <a
                          href={`/api/coding/github/oauth/start?project=${encodeURIComponent(projectSlug)}`}
                          className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200"
                        >
                          Sign in with GitHub
                        </a>
                      )}
                      <a
                        href={selectedIntegration.spec.docsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11.5px] text-sky-400 hover:underline"
                      >
                        <span>Get key</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  {selectedIntegration.spec.credentialFields.map((field) => (
                    <label key={field.key} className="block space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">
                          {field.label} {field.required ? "*" : "(optional)"}
                        </span>
                        <code className={`font-mono text-[10.5px] ${muted}`}>{field.envVar}</code>
                      </div>
                      <input
                        type={field.secret ? "password" : "text"}
                        value={credDraft[field.key] ?? ""}
                        onChange={(e) =>
                          setCredDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={
                          selectedIntegration.hasCredentials
                            ? "Saved encrypted (paste new value to rotate)"
                            : field.placeholder
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                      />
                      <div className={`text-[11px] ${muted}`}>{field.helpText}</div>
                    </label>
                  ))}

                  <div className="flex justify-end">
                    <button type="submit" disabled={busy} className={pillPrimary}>
                      {busy ? "Verifying…" : "Connect & Verify"}
                    </button>
                  </div>
                </form>
              )}

              {/* Permissions & Project/Repo Scope */}
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <div className="text-xs font-semibold">Permissions &amp; Access Scope</div>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ["read_only", "Read only"],
                      ["ask_before_write", "Ask before writes"],
                      ["read_write", "Full access"],
                    ] as const
                  ).map(([permId, permLabel]) => {
                    const active = selectedIntegration.permissionLevel === permId;
                    return (
                      <button
                        key={permId}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void mutateIntegration(
                            selectedIntegration.spec.id,
                            { action: "update_config", permissionLevel: permId },
                            `Permission set to ${permLabel}`,
                          )
                        }
                        className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-medium cursor-pointer transition-colors ${
                          active
                            ? "bg-[#2563EB] text-white"
                            : dark
                              ? "border border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]"
                              : "border border-zinc-300 bg-white text-zinc-700"
                        }`}
                      >
                        {permLabel}
                      </button>
                    );
                  })}
                </div>

                {(providerResources.length > 0 || selectedIntegration.selectedScope !== null || selectedIntegration.hasCredentials) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {providerResources.length > 0 ? (
                      <select
                        value={scopeDraft}
                        onChange={(e) => setScopeDraft(e.target.value)}
                        className={`flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none ${inputBg}`}
                      >
                        <option value="">All accessible repos / projects</option>
                        {providerResources.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={scopeDraft}
                        onChange={(e) => setScopeDraft(e.target.value)}
                        placeholder="Optional default repo, project, or team scope"
                        className={`flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none ${inputBg}`}
                      />
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void mutateIntegration(
                          selectedIntegration.spec.id,
                          { action: "update_config", selectedScope: scopeDraft.trim() },
                          "Saved default scope",
                        )
                      }
                      className={pillSecondary}
                    >
                      Save Scope
                    </button>
                  </div>
                )}
              </div>

              {/* Per-Toolset Toggles */}
              <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
                <div className="text-xs font-semibold">Enabled Toolsets</div>
                <div className="space-y-2">
                  {selectedIntegration.spec.toolsets.map((ts) => {
                    const isOn = selectedIntegration.enabledToolsets.includes(ts.id);
                    return (
                      <div
                        key={ts.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${subtleBorder}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-medium">
                            <span>{ts.label}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] ${ts.mutating ? "bg-amber-500/15 text-amber-300" : "bg-sky-500/15 text-sky-300"}`}>
                              {ts.mutating ? "Write" : "Read"}
                            </span>
                          </div>
                          <div className={`text-[11px] ${muted}`}>{ts.description}</div>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const next = isOn
                              ? selectedIntegration.enabledToolsets.filter((x) => x !== ts.id)
                              : [...selectedIntegration.enabledToolsets, ts.id];
                            void mutateIntegration(
                              selectedIntegration.spec.id,
                              { action: "update_config", enabledToolsets: next },
                              `${isOn ? "Disabled" : "Enabled"} ${ts.label}`,
                            );
                          }}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                            isOn
                              ? "bg-emerald-500/15 text-emerald-400"
                              : dark
                                ? "bg-white/[0.08] text-zinc-400"
                                : "bg-zinc-200 text-zinc-600"
                          }`}
                        >
                          {isOn ? "Enabled" : "Off"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Integration Activity */}
              <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Activity className="h-3.5 w-3.5 text-sky-400" />
                  <span>Recent Activity ({providerActivity.length})</span>
                </div>
                {providerActivity.length === 0 ? (
                  <div className={`text-[11.5px] ${muted}`}>No actions recorded for {selectedIntegration.spec.name} yet.</div>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-1.5 text-[11.5px]">
                    {providerActivity.slice(0, 10).map((ev) => (
                      <div key={ev.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{ev.summary}</span>
                        <span className={`shrink-0 font-mono text-[10px] ${muted}`}>
                          {new Date(ev.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: COPYABLE OWNER CREDENTIALS CHECKLIST CARD */}
          {tab === "owner_keys" && (
            <div className="space-y-3.5">
              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${cardBg}`}>
                <div className="space-y-0.5 max-w-[480px]">
                  <div className="text-[13.5px] font-semibold">Owner Credentials &amp; Setup Checklist</div>
                  <p className={`text-[12px] leading-relaxed ${muted}`}>
                    Everything below is optional unless you want that specific integration. Copy this list in one click and share it with the repository owner before pulling live.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyOwnerChecklistText()}
                  className={`inline-flex items-center gap-1.5 ${pillPrimary}`}
                >
                  {copiedOwnerList ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                  <span>{copiedOwnerList ? "Copied!" : "Copy All Keys"}</span>
                </button>
              </div>

              <div className="space-y-2">
                {ownerChecklist.map((item) => (
                  <div
                    key={`${item.provider}-${item.envVar}`}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 ${cardBg}`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold">{item.provider}</span>
                        <code className="rounded-full bg-white/[0.07] px-2 py-0.5 font-mono text-[10.5px] text-sky-300">
                          {item.envVar}
                        </code>
                      </div>
                      <div className={`text-[11.5px] ${muted}`}>{item.purpose}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                          item.configuredNow
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {item.configuredNow ? "Active" : "Needed"}
                      </span>
                      {item.whereToGet.startsWith("http") && (
                        <a
                          href={item.whereToGet}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={pillSecondary}
                        >
                          Get key
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: SANDBOX INFRASTRUCTURE (LOCAL VPS vs E2B vs DAYTONA) */}
          {tab === "sandboxes" && (
            <div className="space-y-3">
              <p className={`text-xs leading-relaxed ${muted}`}>
                Vinsin runs your projects instantaneously on isolated Local VPS workspaces by default and supports opting into E2B Firecracker MicroVMs or Daytona cloud workspaces by adding their API keys.
              </p>
              {sandboxes.map((sb) => (
                <div key={sb.id} className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[13.5px] font-semibold">{sb.name}</div>
                      <div className={`text-xs ${muted}`}>{sb.tagline}</div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                        sb.active
                          ? "bg-emerald-500/15 text-emerald-400"
                          : sb.configured
                            ? "bg-sky-500/15 text-sky-300"
                            : "bg-white/[0.07] text-zinc-400"
                      }`}
                    >
                      {sb.active ? "Active default" : sb.configured ? "Ready" : "Not configured"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                    <div className={`rounded-xl border p-2.5 ${subtleBorder}`}>
                      <div className={muted}>Isolation</div>
                      <div className="mt-0.5 font-medium">{sb.isolationLevel}</div>
                    </div>
                    <div className={`rounded-xl border p-2.5 ${subtleBorder}`}>
                      <div className={muted}>Persistence</div>
                      <div className="mt-0.5 font-medium">{sb.persistenceModel}</div>
                    </div>
                    <div className={`rounded-xl border p-2.5 ${subtleBorder}`}>
                      <div className={muted}>Cold Start &amp; GPU</div>
                      <div className="mt-0.5 font-medium">
                        {sb.coldStartLabel} · {sb.gpuSupported ? "GPU supported" : "CPU only"}
                      </div>
                    </div>
                  </div>
                  <div className={`text-[11.5px] ${muted}`}>
                    <strong>Best for:</strong> {sb.recommendedFor}
                    {sb.requiredEnvVars.length > 0 && (
                      <>
                        {" "}· Env: <code className="font-mono text-sky-300">{sb.requiredEnvVars.join(", ")}</code>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 4: CUSTOM MCP SERVERS */}
          {tab === "custom_mcp" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs ${muted}`}>
                  Add any custom HTTPS/SSE MCP server or local workspace stdio server (`.gyra/mcp.json`).
                </span>
                <button
                  type="button"
                  onClick={() => setAddingMcp((v) => !v)}
                  className={`inline-flex items-center gap-1 ${pillPrimary}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Server</span>
                </button>
              </div>

              {addingMcp && (
                <form onSubmit={(e) => void handleAddCustomMcp(e)} className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMcpScope("global_https")}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                        mcpScope === "global_https" ? "bg-white text-zinc-950" : muted
                      }`}
                    >
                      Remote HTTPS
                    </button>
                    <button
                      type="button"
                      onClick={() => setMcpScope("workspace_stdio")}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
                        mcpScope === "workspace_stdio" ? "bg-white text-zinc-950" : muted
                      }`}
                    >
                      Local Stdio (.gyra/mcp.json)
                    </button>
                  </div>
                  <input
                    type="text"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="Server name (e.g. docs-mcp, postgres)"
                    className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputBg}`}
                  />
                  {mcpScope === "global_https" ? (
                    <>
                      <input
                        type="url"
                        value={mcpUrl}
                        onChange={(e) => setMcpUrl(e.target.value)}
                        placeholder="https://mcp.example.com/mcp"
                        className={`w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                      />
                      <input
                        type="password"
                        value={mcpAuth}
                        onChange={(e) => setMcpAuth(e.target.value)}
                        placeholder="Optional Bearer token (encrypted at rest)"
                        className={`w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                      />
                    </>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={mcpCommand}
                        onChange={(e) => setMcpCommand(e.target.value)}
                        placeholder="npx"
                        className={`rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                      />
                      <input
                        type="text"
                        value={mcpArgsText}
                        onChange={(e) => setMcpArgsText(e.target.value)}
                        placeholder="-y @modelcontextprotocol/server-..."
                        className={`col-span-2 rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                      />
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setAddingMcp(false)} className={pillSecondary}>
                      Cancel
                    </button>
                    <button type="submit" disabled={busy} className={pillPrimary}>
                      {busy ? "Connecting…" : "Connect Server"}
                    </button>
                  </div>
                </form>
              )}

              {wsMcpList.map((srv) => (
                <div key={srv.name} className={`flex items-center justify-between gap-2 rounded-2xl border p-3.5 ${cardBg}`}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span>{srv.name}</span>
                      <span className="rounded-full bg-white/[0.08] px-2 py-0.5 font-mono text-[10px]">
                        {srv.transport}
                      </span>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                        {(srv.tools ?? []).length} tools
                      </span>
                    </div>
                    <div className={`truncate font-mono text-[11px] ${muted}`}>
                      {srv.command ? `${srv.command} ${(srv.args ?? []).join(" ")}` : srv.url}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteWorkspaceMcp(srv.name)}
                    className="rounded-full p-2 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              {mcpList.map((conn) => (
                <div key={conn.id} className={`flex items-center justify-between gap-2 rounded-2xl border p-3.5 ${cardBg}`}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span>{conn.name}</span>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                        {conn.tools.length} tools
                      </span>
                    </div>
                    <div className={`truncate font-mono text-[11px] ${muted}`}>{conn.url}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleMcpAction("test", conn.id)}
                      className={pillSecondary}
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleMcpAction("delete", conn.id)}
                      className="rounded-full p-2 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {mcpList.length === 0 && wsMcpList.length === 0 && (
                <div className={`rounded-2xl border border-dashed p-6 text-center text-xs ${subtleBorder} ${muted}`}>
                  No custom MCP servers added yet. Use the Integrations tab for built-in official providers or click <strong>Add Server</strong> for any custom endpoint.
                </div>
              )}
            </div>
          )}

          {/* TAB 5: LIVE PACKAGES */}
          {tab === "packages" && (
            <div className="space-y-3">
              <form onSubmit={(e) => void handleSearchPackages(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  value={pkgSearch}
                  onChange={(e) => setPkgSearch(e.target.value)}
                  placeholder="Search npm packages (e.g. zod, axios, prisma)…"
                  className={`flex-1 rounded-full border px-4 py-2 text-xs outline-none ${inputBg}`}
                />
                <button type="submit" disabled={busy} className={pillPrimary}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Search"}
                </button>
              </form>

              {pkgResults.length > 0 && (
                <div className="space-y-1.5">
                  {pkgResults.map((pkg) => (
                    <div key={pkg.name} className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${cardBg}`}>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">
                          {pkg.name} <span className={`font-mono text-[10.5px] ${muted}`}>v{pkg.version}</span>
                        </div>
                        <div className={`truncate text-[11px] ${muted}`}>{pkg.description}</div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePackageMutate("install", pkg.name)}
                        className={pillPrimary}
                      >
                        Install
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <div className={`text-[11px] font-semibold uppercase tracking-wider ${muted}`}>
                  Installed Dependencies
                </div>
                {Object.entries({ ...deps, ...devDeps }).map(([name, ver]) => (
                  <div key={name} className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${cardBg}`}>
                    <span className="font-mono">
                      {name} <span className={muted}>{ver}</span>
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePackageMutate("remove", name)}
                      className="rounded-full px-2.5 py-0.5 text-[11px] text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: WORKSPACE ENCRYPTED SECRETS */}
          {tab === "secrets" && (
            <div className="space-y-3">
              <div className={`flex items-center gap-2 rounded-2xl border p-3 text-xs ${cardBg}`}>
                <Shield className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className={muted}>
                  Secrets saved here are encrypted with AES-256-GCM inside `/workspace/{projectSlug}` and injected automatically when running commands or previews.
                </span>
              </div>
              <form onSubmit={(e) => void handleSaveSecret(e)} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={envKey}
                  onChange={(e) => setEnvKey(e.target.value)}
                  placeholder="KEY_NAME"
                  className={`w-44 rounded-full border px-3.5 py-2 font-mono text-xs outline-none ${inputBg}`}
                />
                <input
                  type="password"
                  value={envVal}
                  onChange={(e) => setEnvVal(e.target.value)}
                  placeholder="Secret value"
                  className={`min-w-[160px] flex-1 rounded-full border px-3.5 py-2 font-mono text-xs outline-none ${inputBg}`}
                />
                <button type="submit" disabled={busy || !envKey.trim()} className={pillPrimary}>
                  Save Secret
                </button>
              </form>
              <div className="space-y-1.5">
                {envVars.map((v) => (
                  <div key={v.key} className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${cardBg}`}>
                    <span className="font-mono">
                      {v.key} <span className={muted}>= {v.masked}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSecret(v.key)}
                      className="rounded-full p-1.5 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
