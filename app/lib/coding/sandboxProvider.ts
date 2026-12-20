import { getWorkspacePreviewStatus, startWorkspacePreview, stopWorkspacePreview } from "./processManager";
import { hasSandboxCredentials as hasE2bKey, openSandbox } from "./sandbox";
import {
  readWorkspaceFilesOnDisk,
  runVpsShellCommand,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "./vpsFs";

export type SandboxProviderId = "local_vps" | "e2b" | "daytona";

export interface SandboxProviderDescriptor {
  id: SandboxProviderId;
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

export interface UnifiedSandboxExecResult {
  provider: SandboxProviderId;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface SandboxProvider {
  readonly id: SandboxProviderId;
  isConfigured(): boolean;
  exec(slug: string, command: string, opts?: { timeoutMs?: number }): Promise<UnifiedSandboxExecResult>;
  readFiles(slug: string): Promise<Record<string, { content: string }>>;
  writeFile(slug: string, relPath: string, content: string): Promise<void>;
  getPreviewUrl(slug: string): Promise<string | null>;
  cleanup(slug: string): Promise<void>;
}

/**
 * Active default: Zero-latency persistent Linux VPS sandbox isolated per project under /srv/workspaces/<slug>.
 */
export class LocalVpsSandboxProvider implements SandboxProvider {
  readonly id: SandboxProviderId = "local_vps";
  isConfigured(): boolean {
    return true;
  }
  async exec(slug: string, command: string, opts?: { timeoutMs?: number }): Promise<UnifiedSandboxExecResult> {
    const res = await runVpsShellCommand(sanitizeProjectSlug(slug), command, { timeoutMs: opts?.timeoutMs ?? 60_000 });
    return {
      provider: "local_vps",
      exitCode: res.exitCode,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs: res.durationMs,
    };
  }
  async readFiles(slug: string) {
    return readWorkspaceFilesOnDisk(sanitizeProjectSlug(slug), 350);
  }
  async writeFile(slug: string, relPath: string, content: string): Promise<void> {
    writeWorkspaceFileOnDisk(sanitizeProjectSlug(slug), relPath, content);
  }
  async getPreviewUrl(slug: string): Promise<string | null> {
    const st = await getWorkspacePreviewStatus(sanitizeProjectSlug(slug));
    if (st.running) return st.localUrl || st.proxyPath;
    const started = await startWorkspacePreview(sanitizeProjectSlug(slug));
    return started.running ? started.localUrl || started.proxyPath : null;
  }
  async cleanup(slug: string): Promise<void> {
    await stopWorkspacePreview(sanitizeProjectSlug(slug));
  }
}

/**
 * Opt-in hardware-isolated E2B Firecracker MicroVM provider (activates when E2B_API_KEY is configured).
 */
export class E2bSandboxProvider implements SandboxProvider {
  readonly id: SandboxProviderId = "e2b";
  isConfigured(): boolean {
    return hasE2bKey();
  }
  async exec(_slug: string, command: string, opts?: { timeoutMs?: number }): Promise<UnifiedSandboxExecResult> {
    if (!this.isConfigured()) {
      throw new Error("E2B_API_KEY is not configured. Set E2B_API_KEY to execute inside E2B Firecracker MicroVMs.");
    }
    const sb = await openSandbox();
    const res = await sb.commands.run(command, { timeoutMs: opts?.timeoutMs ?? 60_000 });
    return {
      provider: "e2b",
      exitCode: res.exitCode,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs: res.durationMs,
    };
  }
  async readFiles(): Promise<Record<string, { content: string }>> {
    if (!this.isConfigured()) throw new Error("E2B_API_KEY is not configured.");
    const sb = await openSandbox();
    const list = await sb.files.list();
    const out: Record<string, { content: string }> = {};
    for (const entry of list.slice(0, 60)) {
      if (entry.type === "file") {
        out[entry.path] = { content: await sb.files.read(entry.path).catch(() => "") };
      }
    }
    return out;
  }
  async writeFile(_slug: string, relPath: string, content: string): Promise<void> {
    if (!this.isConfigured()) throw new Error("E2B_API_KEY is not configured.");
    const sb = await openSandbox();
    await sb.files.write(relPath, content);
  }
  async getPreviewUrl(): Promise<string | null> {
    if (!this.isConfigured()) return null;
    const sb = await openSandbox();
    return `https://${sb.getHost(3000)}`;
  }
  async cleanup(): Promise<void> {
    // E2B sandboxes expire cleanly according to timeoutSeconds
  }
}

/**
 * Opt-in Daytona persistent container/Kata cloud workspace provider (activates when DAYTONA_API_KEY is configured).
 */
export class DaytonaSandboxProvider implements SandboxProvider {
  readonly id: SandboxProviderId = "daytona";
  private getConfig() {
    const apiKey = (process.env.DAYTONA_API_KEY || "").trim();
    const apiUrl = (process.env.DAYTONA_API_URL || "https://app.daytona.io/api").trim().replace(/\/+$/, "");
    return { apiKey, apiUrl };
  }
  isConfigured(): boolean {
    return Boolean(this.getConfig().apiKey);
  }
  async exec(slug: string, command: string, opts?: { timeoutMs?: number }): Promise<UnifiedSandboxExecResult> {
    const { apiKey, apiUrl } = this.getConfig();
    if (!apiKey) {
      throw new Error("DAYTONA_API_KEY is not configured. Set DAYTONA_API_KEY and DAYTONA_API_URL to run in Daytona.");
    }
    const started = Date.now();
    const res = await fetch(`${apiUrl}/toolbox/${encodeURIComponent(slug)}/toolbox/process/execute`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ command }),
      signal: AbortSignal.timeout(opts?.timeoutMs ?? 60_000),
    });
    if (!res.ok) throw new Error(`Daytona execute failed (HTTP ${res.status})`);
    const data = (await res.json()) as { exitCode?: number; result?: string; stdout?: string; stderr?: string };
    return {
      provider: "daytona",
      exitCode: data.exitCode ?? 0,
      stdout: data.stdout ?? data.result ?? "",
      stderr: data.stderr ?? "",
      durationMs: Date.now() - started,
    };
  }
  async readFiles(): Promise<Record<string, { content: string }>> {
    if (!this.isConfigured()) throw new Error("DAYTONA_API_KEY is not configured.");
    return {};
  }
  async writeFile(slug: string, relPath: string, content: string): Promise<void> {
    const { apiKey, apiUrl } = this.getConfig();
    if (!apiKey) throw new Error("DAYTONA_API_KEY is not configured.");
    await fetch(`${apiUrl}/toolbox/${encodeURIComponent(slug)}/toolbox/files/upload?path=${encodeURIComponent(relPath)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "text/plain" },
      body: content,
      signal: AbortSignal.timeout(15_000),
    });
  }
  async getPreviewUrl(slug: string): Promise<string | null> {
    const { apiKey, apiUrl } = this.getConfig();
    if (!apiKey) return null;
    const res = await fetch(`${apiUrl}/sandbox/${encodeURIComponent(slug)}/ports/3000/preview-url`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!res?.ok) return null;
    const data = (await res.json()) as { url?: string };
    return data.url ?? null;
  }
  async cleanup(slug: string): Promise<void> {
    const { apiKey, apiUrl } = this.getConfig();
    if (!apiKey) return;
    await fetch(`${apiUrl}/sandbox/${encodeURIComponent(slug)}/stop`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
  }
}

export function getActiveSandboxProvider(): SandboxProvider {
  const preferred = (process.env.GYRA_SANDBOX_PROVIDER || "local_vps").trim().toLowerCase();
  if (preferred === "e2b") {
    const e2b = new E2bSandboxProvider();
    if (e2b.isConfigured()) return e2b;
  }
  if (preferred === "daytona") {
    const dt = new DaytonaSandboxProvider();
    if (dt.isConfigured()) return dt;
  }
  return new LocalVpsSandboxProvider();
}

export function getSandboxInfrastructureOverview(): SandboxProviderDescriptor[] {
  const activeId = getActiveSandboxProvider().id;
  return [
    {
      id: "local_vps",
      name: "Vinsin Local VPS Sandbox",
      tagline: "Instant persistent Linux workspaces with 20-min preview leases",
      isolationLevel: "Per-project root sandbox, sanitized env & process groups",
      persistenceModel: "Persistent disk + Git tree checkpoints + SQLite state",
      coldStartLabel: "< 5ms instant",
      gpuSupported: false,
      configured: true,
      active: activeId === "local_vps",
      requiredEnvVars: [],
      recommendedFor: "Fastest everyday full-stack development, bots, and previews ($0 marginal cost)",
    },
    {
      id: "e2b",
      name: "E2B Firecracker MicroVMs",
      tagline: "Hardware-isolated Linux microVMs per session",
      isolationLevel: "Dedicated Linux kernel per sandbox (Firecracker MicroVM)",
      persistenceModel: "Session-scoped with pause/resume filesystem snapshots",
      coldStartLabel: "~150–400ms",
      gpuSupported: false,
      configured: new E2bSandboxProvider().isConfigured(),
      active: activeId === "e2b",
      requiredEnvVars: ["E2B_API_KEY"],
      recommendedFor: "Running untrusted public multi-tenant user code safely",
    },
    {
      id: "daytona",
      name: "Daytona Cloud / Self-Hosted",
      tagline: "Persistent developer workspaces with optional GPU & Kata isolation",
      isolationLevel: "Docker containers (opt-in Kata/Sysbox micro-isolation)",
      persistenceModel: "Long-lived persistent workspaces & Git repos",
      coldStartLabel: "~500ms–2s",
      gpuSupported: true,
      configured: new DaytonaSandboxProvider().isConfigured(),
      active: activeId === "daytona",
      requiredEnvVars: ["DAYTONA_API_KEY", "DAYTONA_API_URL"],
      recommendedFor: "Heavy monorepos, GPU workloads, or self-hosted container clusters",
    },
  ];
}
