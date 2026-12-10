"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  X,
} from "lucide-react";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import type { ConnectorItem } from "../data/prototypeEngine";

interface LiveMcpConnector {
  id: string;
  name: string;
  url: string;
  transport: "http" | "sse";
  enabled: boolean;
  hasAuth: boolean;
  lastStatus: string;
  lastError?: string;
  tools: Array<{ name: string; description?: string }>;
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

export function ConnectorsModal({
  open,
  dark,
  projectSlug = "gyra-starter",
  onNotify,
  onClose,
}: ConnectorsModalProps) {
  const [tab, setTab] = useState<"mcp" | "packages" | "secrets">("mcp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live MCP state
  const [mcpList, setMcpList] = useState<LiveMcpConnector[]>([]);
  const [addingMcp, setAddingMcp] = useState(false);
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpAuth, setMcpAuth] = useState("");

  // Live Packages state
  const [deps, setDeps] = useState<Record<string, string>>({});
  const [devDeps, setDevDeps] = useState<Record<string, string>>({});
  const [pkgSearch, setPkgSearch] = useState("");
  const [pkgResults, setPkgResults] = useState<Array<{ name: string; version: string; description: string }>>([]);

  // Live .env Secrets state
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
      const [mcpRes, pkgRes, envRes] = await Promise.all([
        fetch("/api/coding/devpack/mcp", { headers: workspaceClientHeaders() }),
        fetch(`/api/coding/devpack/packages?project=${encodeURIComponent(projectSlug)}`, {
          headers: workspaceClientHeaders(),
        }),
        fetch(`/api/coding/devpack/env?project=${encodeURIComponent(projectSlug)}`, {
          headers: workspaceClientHeaders(),
        }),
      ]);
      if (mcpRes.ok) {
        const d = (await mcpRes.json()) as { connectors?: LiveMcpConnector[] };
        setMcpList(d.connectors ?? []);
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
      // ignore transient error
    }
  }, [projectSlug]);

  useEffect(() => {
    if (open) void loadAll();
  }, [open, loadAll]);

  if (!open) return null;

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

  const handleAddMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpName.trim() || !mcpUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          action: "upsert",
          name: mcpName.trim(),
          url: mcpUrl.trim(),
          authHeader: mcpAuth.trim() || undefined,
          enabled: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        connectors?: LiveMcpConnector[];
        warning?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to add MCP connector.");
        return;
      }
      setMcpList(data.connectors ?? []);
      setMcpName("");
      setMcpUrl("");
      setMcpAuth("");
      setAddingMcp(false);
      onNotify?.(
        data.warning
          ? `Saved MCP server (probe warning: ${data.warning})`
          : "Connected MCP server & discovered live tools.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "MCP connection error.");
    } finally {
      setBusy(false);
    }
  };

  const handleMcpAction = async (action: "toggle" | "test" | "delete", id: string, enabled?: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coding/devpack/mcp", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action, id, enabled }),
      });
      const data = (await res.json()) as { connectors?: LiveMcpConnector[]; error?: string };
      if (data.connectors) setMcpList(data.connectors);
      if (!res.ok && data.error) setError(data.error);
    } finally {
      setBusy(false);
    }
  };

  const handleSearchPackages = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgSearch.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/coding/devpack/packages?project=${encodeURIComponent(projectSlug)}&q=${encodeURIComponent(pkgSearch.trim())}`,
        { headers: workspaceClientHeaders() },
      );
      const data = (await res.json()) as {
        searchResults?: Array<{ name: string; version: string; description: string }>;
      };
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
        body: JSON.stringify({
          action,
          project: projectSlug,
          packages: [pkgName],
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        installed?: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || `Package ${action} failed.`);
        return;
      }
      setDeps(data.installed?.dependencies ?? {});
      setDevDeps(data.installed?.devDependencies ?? {});
      onNotify?.(`${action === "install" ? "Installed" : "Removed"} ${pkgName} in /workspace/${projectSlug}.`);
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
        body: JSON.stringify({
          action: "set",
          project: projectSlug,
          key: envKey.trim().toUpperCase(),
          value: envVal,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        vars?: Array<{ key: string; masked: string }>;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to save secret.");
        return;
      }
      setEnvVars(data.vars ?? []);
      setEnvKey("");
      setEnvVal("");
      onNotify?.("Saved encrypted mode-0600 workspace secret.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSecret = async (key: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/coding/devpack/env", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({ action: "delete", project: projectSlug, key }),
      });
      const data = (await res.json()) as { vars?: Array<{ key: string; masked: string }> };
      if (data.vars) setEnvVars(data.vars);
    } finally {
      setBusy(false);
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
        aria-label="MCP Connectors, Packages & Secrets"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full sm:max-w-[560px] flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px] border shadow-2xl ${panelBg}`}
      >
        <div className={`flex items-center justify-between border-b px-5 py-3.5 ${subtleBorder}`}>
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">MCP Connectors &amp; Dev Pack</h2>
            <p className={`text-[11.5px] ${muted}`}>
              Live tools exposed directly to Gyra Agent in `/workspace/{projectSlug}`
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer ${
              dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.05]"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`grid grid-cols-3 gap-1 border-b p-2 ${subtleBorder}`}>
          {(
            [
              ["mcp", `MCP Servers (${mcpList.length})`, Server],
              ["packages", `Packages (${Object.keys(deps).length + Object.keys(devDeps).length})`, Package],
              ["secrets", `Secrets (${envVars.length})`, KeyRound],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-medium cursor-pointer transition-colors ${
                tab === id
                  ? dark
                    ? "bg-white text-zinc-950"
                    : "bg-zinc-950 text-white"
                  : `${muted} hover:text-current`
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 1: LIVE MCP SERVERS */}
          {tab === "mcp" && (
            <>
              <div className="flex items-center justify-between">
                <span className={`text-xs ${muted}`}>
                  Connect real HTTPS Model Context Protocol endpoints for live tool discovery.
                </span>
                <button
                  type="button"
                  onClick={() => setAddingMcp((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add MCP</span>
                </button>
              </div>

              {addingMcp && (
                <form onSubmit={(e) => void handleAddMcp(e)} className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
                  <input
                    type="text"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="Connector name (e.g. Linear, Supabase, Docs MCP)"
                    className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputBg}`}
                  />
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
                    placeholder="Optional Authorization Bearer token"
                    className={`w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingMcp(false)}
                      className={`rounded-lg px-3 py-1.5 text-xs cursor-pointer ${muted}`}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy || !mcpName.trim() || !mcpUrl.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                    >
                      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Connect &amp; Discover Tools</span>
                    </button>
                  </div>
                </form>
              )}

              {mcpList.length === 0 ? (
                <div className={`rounded-2xl border border-dashed p-6 text-center text-xs ${subtleBorder} ${muted}`}>
                  No MCP servers registered yet. Click <strong>Add MCP</strong> to connect a live endpoint.
                </div>
              ) : (
                <div className="space-y-2">
                  {mcpList.map((conn) => (
                    <div key={conn.id} className={`rounded-2xl border p-3.5 space-y-2 ${cardBg}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-semibold">
                            <span>{conn.name}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                conn.lastStatus === "connected"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : "bg-amber-500/15 text-amber-400"
                              }`}
                            >
                              {conn.tools.length} tools
                            </span>
                          </div>
                          <div className={`truncate font-mono text-[11px] ${muted}`}>{conn.url}</div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleMcpAction("test", conn.id)}
                            title="Re-discover MCP tools"
                            className={`rounded-lg p-1.5 cursor-pointer ${muted} hover:text-current`}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMcpAction("toggle", conn.id, !conn.enabled)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                              conn.enabled
                                ? "bg-emerald-500/15 text-emerald-400"
                                : dark
                                  ? "bg-white/10 text-zinc-400"
                                  : "bg-zinc-200 text-zinc-700"
                            }`}
                          >
                            {conn.enabled ? "Enabled" : "Paused"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMcpAction("delete", conn.id)}
                            aria-label={`Delete ${conn.name}`}
                            className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {conn.lastError && (
                        <div className="text-[11px] text-amber-400">{conn.lastError}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* TAB 2: LIVE NPM PACKAGES */}
          {tab === "packages" && (
            <>
              <form onSubmit={(e) => void handleSearchPackages(e)} className="flex items-center gap-2">
                <div className={`flex flex-1 items-center gap-2 rounded-xl border px-3 py-2 ${inputBg}`}>
                  <Search className={`h-3.5 w-3.5 ${muted}`} />
                  <input
                    type="text"
                    value={pkgSearch}
                    onChange={(e) => setPkgSearch(e.target.value)}
                    placeholder="Search npm registry (e.g. zod, express, dayjs)…"
                    className="w-full bg-transparent text-xs outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Search
                </button>
              </form>

              {pkgResults.length > 0 && (
                <div className={`rounded-2xl border divide-y divide-current/10 ${cardBg}`}>
                  {pkgResults.slice(0, 6).map((pkg) => (
                    <div key={pkg.name} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono font-semibold">
                          {pkg.name} <span className={`font-normal ${muted}`}>v{pkg.version}</span>
                        </div>
                        <div className={`truncate text-[11px] ${muted}`}>{pkg.description}</div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePackageMutate("install", pkg.name)}
                        className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        Install
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className={`rounded-2xl border p-3.5 space-y-2 ${cardBg}`}>
                <div className="text-xs font-semibold">Installed Workspace Dependencies</div>
                {Object.keys(deps).length === 0 && Object.keys(devDeps).length === 0 ? (
                  <div className={`text-xs ${muted}`}>No npm dependencies installed in package.json yet.</div>
                ) : (
                  <div className="space-y-1.5 font-mono text-xs">
                    {[...Object.entries(deps), ...Object.entries(devDeps)].map(([name, ver]) => (
                      <div key={name} className="flex items-center justify-between gap-2">
                        <span>
                          {name} <span className={muted}>{ver}</span>
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePackageMutate("remove", name)}
                          className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 3: LIVE WORKSPACE .ENV SECRETS */}
          {tab === "secrets" && (
            <>
              <form onSubmit={(e) => void handleSaveSecret(e)} className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
                <div className="text-xs font-semibold">Add Project Environment Variable (.env)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={envKey}
                    onChange={(e) => setEnvKey(e.target.value.toUpperCase())}
                    placeholder="API_SECRET_KEY"
                    className={`rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                  />
                  <input
                    type="password"
                    value={envVal}
                    onChange={(e) => setEnvVal(e.target.value)}
                    placeholder="Secret value"
                    className={`rounded-xl border px-3 py-2 font-mono text-xs outline-none ${inputBg}`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !envKey.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Save Secret</span>
                </button>
              </form>

              <div className={`rounded-2xl border p-3.5 space-y-2 ${cardBg}`}>
                <div className="text-xs font-semibold">Stored Secrets (mode 0600 · values never exposed to AI)</div>
                {envVars.length === 0 ? (
                  <div className={`text-xs ${muted}`}>No project secrets configured yet.</div>
                ) : (
                  <div className="space-y-1.5 font-mono text-xs">
                    {envVars.map((v) => (
                      <div key={v.key} className="flex items-center justify-between gap-2">
                        <span>
                          {v.key} = <span className={muted}>{v.masked}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSecret(v.key)}
                          className="text-rose-400 hover:underline text-[11px] cursor-pointer"
                        >
                          Delete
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
