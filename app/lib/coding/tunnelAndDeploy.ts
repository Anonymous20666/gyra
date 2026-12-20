import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { RESOURCE_LIMITS } from "./resourceGuard";
import { decryptWorkspaceSecretsMap, scrubWorkspaceSecretValues } from "./secretsVault";
import {
  buildSanitizedWorkspaceEnv,
  publicWorkspacePath,
  resolveProjectRoot,
  runVpsShellCommand,
  sanitizeProjectSlug,
} from "./vpsFs";
import { inspectWorkspaceProject } from "./workspaceIntel";

const execFileAsync = promisify(execFile);

interface ManagedTunnelProcess {
  slug: string;
  port: number;
  publicUrl: string;
  pid: number;
  startedAt: number;
  logs: string[];
  child: ChildProcess;
}

declare global {
  // eslint-disable-next-line no-var
  var __gyraCloudflaredTunnels: Map<string, ManagedTunnelProcess> | undefined;
}

function getTunnelRegistry(): Map<string, ManagedTunnelProcess> {
  if (!globalThis.__gyraCloudflaredTunnels) {
    globalThis.__gyraCloudflaredTunnels = new Map<string, ManagedTunnelProcess>();
  }
  return globalThis.__gyraCloudflaredTunnels;
}

function tunnelKey(slug: string, port: number): string {
  return `${slug}:${port}`;
}

export function stopAllWorkspaceTunnels(rawSlug: string): number {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getTunnelRegistry();
  let stopped = 0;
  for (const [key, item] of Array.from(reg.entries())) {
    if (item.slug === slug) {
      killTunnelChild(item.child);
      reg.delete(key);
      stopped += 1;
    }
  }
  return stopped;
}

export function sweepWorkspaceTunnels(
  now = Date.now(),
  underMemoryPressure = false,
): string[] {
  const reg = getTunnelRegistry();
  const stopped: string[] = [];
  for (const [key, item] of Array.from(reg.entries())) {
    const expired = now - item.startedAt >= RESOURCE_LIMITS.tunnelHardMaxMs;
    if (expired || underMemoryPressure) {
      killTunnelChild(item.child);
      reg.delete(key);
      stopped.push(key);
    }
  }
  return stopped;
}

function killTunnelChild(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // already exited
    }
  }
}

async function isCloudflaredInstalled(): Promise<string | null> {
  for (const candidate of ["/usr/local/bin/cloudflared", "/usr/bin/cloudflared", "cloudflared"]) {
    try {
      const { stdout } = await execFileAsync(candidate, ["--version"], { timeout: 4_000 });
      if (stdout) return candidate;
    } catch {
      // try next path
    }
  }
  return null;
}

export async function exposeWorkspaceTunnel(input: {
  slug: string;
  port: number;
  action?: "start" | "stop" | "status";
}): Promise<{
  ok: boolean;
  action: string;
  port: number;
  publicUrl: string | null;
  status: "active" | "stopped" | "binary_missing" | "failed";
  diagnostic: string;
}> {
  const slug = sanitizeProjectSlug(input.slug);
  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Invalid tunnel port "${String(input.port)}". Expected TCP port between 1024 and 65535.`);
  }
  const action = input.action ?? "start";
  const reg = getTunnelRegistry();
  const key = tunnelKey(slug, port);

  if (action === "stop") {
    const existing = reg.get(key);
    if (existing) {
      killTunnelChild(existing.child);
      reg.delete(key);
    }
    return {
      ok: true,
      action: "stop",
      port,
      publicUrl: null,
      status: "stopped",
      diagnostic: `Stopped public HTTPS tunnel for ${slug} port :${port}.`,
    };
  }

  const existing = reg.get(key);
  if (action === "status") {
    return existing
      ? {
          ok: true,
          action: "status",
          port,
          publicUrl: existing.publicUrl,
          status: "active",
          diagnostic: `Active tunnel forwarding ${existing.publicUrl} -> http://127.0.0.1:${port}`,
        }
      : {
          ok: true,
          action: "status",
          port,
          publicUrl: null,
          status: "stopped",
          diagnostic: `No active tunnel on port :${port}.`,
        };
  }

  if (existing && existing.publicUrl) {
    return {
      ok: true,
      action: "start",
      port,
      publicUrl: existing.publicUrl,
      status: "active",
      diagnostic: `Reusing active public HTTPS tunnel ${existing.publicUrl} -> http://127.0.0.1:${port}`,
    };
  }

  // Enforce per-workspace and global tunnel caps
  const workspaceTunnels = Array.from(reg.entries()).filter(([, item]) => item.slug === slug);
  if (workspaceTunnels.length >= RESOURCE_LIMITS.maxTunnelsPerWorkspace) {
    // Replace oldest tunnel in the same workspace
    const [oldKey, oldItem] = workspaceTunnels.sort((a, b) => a[1].startedAt - b[1].startedAt)[0];
    killTunnelChild(oldItem.child);
    reg.delete(oldKey);
  }
  if (reg.size >= RESOURCE_LIMITS.maxTunnelsGlobal) {
    throw new Error(
      `Server reached its global limit of ${RESOURCE_LIMITS.maxTunnelsGlobal} active public tunnels. Close an existing tunnel or retry later.`,
    );
  }

  const bin = await isCloudflaredInstalled();
  if (!bin) {
    return {
      ok: false,
      action: "start",
      port,
      publicUrl: null,
      status: "binary_missing",
      diagnostic:
        "cloudflared binary is not installed on this host. Install cloudflared (`curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared`) to expose temporary trycloudflare.com HTTPS webhook URLs.",
    };
  }

  const child = spawn(
    /*turbopackIgnore: true*/ bin,
    ["tunnel", "--url", `http://127.0.0.1:${port}`, "--no-autoupdate"],
    {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  const logs: string[] = [];
  const discoveredUrl = await new Promise<string | null>((resolve) => {
    let resolved = false;
    const finish = (url: string | null) => {
      if (resolved) return;
      resolved = true;
      clearTimeout(timer);
      resolve(url);
    };

    const scan = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          logs.push(line.slice(0, 300));
          if (logs.length > 60) logs.shift();
        }
      }
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(text);
      if (m) finish(m[0]);
    };

    child.stdout?.on("data", scan);
    child.stderr?.on("data", scan);
    child.on("error", () => finish(null));
    child.on("close", () => finish(null));

    const timer = setTimeout(() => finish(null), 16_000);
  });

  if (!discoveredUrl) {
    killTunnelChild(child);
    return {
      ok: false,
      action: "start",
      port,
      publicUrl: null,
      status: "failed",
      diagnostic: `cloudflared started but did not yield a trycloudflare.com URL within 16s. Ensure local port :${port} is listening and outbound edge connectivity is permitted. Logs: ${logs.slice(-4).join(" | ")}`,
    };
  }

  reg.set(key, {
    slug,
    port,
    publicUrl: discoveredUrl,
    pid: child.pid ?? 0,
    startedAt: Date.now(),
    logs,
    child,
  });

  child.on("close", () => {
    const cur = reg.get(key);
    if (cur?.child === child) reg.delete(key);
  });

  return {
    ok: true,
    action: "start",
    port,
    publicUrl: discoveredUrl,
    status: "active",
    diagnostic: `Public HTTPS webhook tunnel live: ${discoveredUrl} -> http://127.0.0.1:${port}`,
  };
}

function generateDockerfileForStack(
  framework: string,
  packageManager: string,
  recommendedCmd: string | null,
): string {
  if (framework === "fastapi" || framework === "flask" || framework === "python") {
    const startCmd = recommendedCmd || "python3 src/main.py";
    const parts = startCmd.split(/\s+/);
    return [
      "FROM python:3.12-slim",
      "WORKDIR /app",
      "ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080",
      "COPY requirements*.txt pyproject.toml* ./",
      "RUN if [ -f requirements.txt ]; then pip install --no-cache-dir -r requirements.txt; fi",
      "COPY . .",
      "EXPOSE 8080",
      'HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD python3 -c "import urllib.request,os; urllib.request.urlopen(\'http://127.0.0.1:\'+os.environ.get(\'PORT\',\'8080\')+\'/\')" || exit 1',
      `CMD ${JSON.stringify(parts)}`,
      "",
    ].join("\n");
  }

  const installCmd =
    packageManager === "pnpm"
      ? "corepack enable && pnpm install --frozen-lockfile || pnpm install"
      : packageManager === "yarn"
        ? "corepack enable && yarn install"
        : "npm ci --omit=dev || npm install --omit=dev";

  const hasBuild = framework === "nextjs" || framework === "vite" || framework === "astro" || framework === "nuxt" || framework === "sveltekit";
  const startParts = (recommendedCmd || "npm start").split(/\s+/);

  return [
    "FROM node:22-alpine",
    "WORKDIR /app",
    "ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0",
    "COPY package*.json pnpm-lock.yaml* yarn.lock* ./",
    `RUN ${installCmd}`,
    "COPY . .",
    ...(hasBuild ? ["RUN npm run build"] : []),
    "EXPOSE 8080",
    "HEALTHCHECK --interval=30s --timeout=5s --start-period=12s --retries=3 CMD wget -qO- http://127.0.0.1:${PORT:-8080}/ >/dev/null 2>&1 || exit 1",
    `CMD ${JSON.stringify(startParts)}`,
    "",
  ].join("\n");
}

export async function deployWorkspaceProject(input: {
  slug: string;
  provider: "vercel" | "cloudflare" | "docker_export";
  prod?: boolean;
}): Promise<{
  ok: boolean;
  provider: "vercel" | "cloudflare" | "docker_export";
  mode: "cloud_deployed" | "docker_bundle_exported" | "missing_credentials_scaffolded";
  deploymentUrl: string | null;
  generatedFiles: string[];
  bundlePath: string | null;
  requiredSecrets?: string[];
  output: string;
}> {
  const slug = sanitizeProjectSlug(input.slug);
  const root = resolveProjectRoot(slug);
  const intel = await inspectWorkspaceProject(slug);
  const secrets = decryptWorkspaceSecretsMap(slug);
  const generatedFiles: string[] = [];

  const exportDockerBundle = async (): Promise<{ generated: string[]; bundleRel: string; archiveBytes: number }> => {
    const dockerfilePath = path.join(root, "Dockerfile");
    if (!fs.existsSync(dockerfilePath)) {
      fs.writeFileSync(
        dockerfilePath,
        generateDockerfileForStack(intel.framework, intel.packageManager, intel.recommendedDevCommand),
        "utf8",
      );
      generatedFiles.push("Dockerfile");
    }

    const dockerignorePath = path.join(root, ".dockerignore");
    if (!fs.existsSync(dockerignorePath)) {
      fs.writeFileSync(
        dockerignorePath,
        ["node_modules", ".git", ".next", "dist", ".env*", ".gyra", "*.log"].join("\n") + "\n",
        "utf8",
      );
      generatedFiles.push(".dockerignore");
    }

    const composePath = path.join(root, "docker-compose.prod.yml");
    if (!fs.existsSync(composePath)) {
      fs.writeFileSync(
        composePath,
        [
          "services:",
          `  ${slug}:`,
          "    build: .",
          "    ports:",
          '      - "${PORT:-8080}:8080"',
          "    environment:",
          "      - NODE_ENV=production",
          "      - PORT=8080",
          "    restart: unless-stopped",
          "",
        ].join("\n"),
        "utf8",
      );
      generatedFiles.push("docker-compose.prod.yml");
    }

    const releaseDir = path.join(root, ".gyra", "releases");
    fs.mkdirSync(releaseDir, { recursive: true });
    const bundleRel = `.gyra/releases/${slug}-production-bundle.tar.gz`;
    const bundleAbs = path.join(root, bundleRel);

    await execFileAsync(
      "tar",
      [
        "-czf",
        bundleAbs,
        "--exclude=node_modules",
        "--exclude=.git",
        "--exclude=.next",
        "--exclude=.gyra/vault*",
        "--exclude=.gyra/releases",
        "--exclude=.env*",
        ".",
      ],
      { cwd: root, timeout: 30_000 },
    );

    const archiveBytes = fs.existsSync(bundleAbs) ? fs.statSync(bundleAbs).size : 0;
    return { generated: generatedFiles, bundleRel, archiveBytes };
  };

  if (input.provider === "docker_export") {
    const bundle = await exportDockerBundle();
    return {
      ok: true,
      provider: "docker_export",
      mode: "docker_bundle_exported",
      deploymentUrl: null,
      generatedFiles: bundle.generated,
      bundlePath: publicWorkspacePath(slug, bundle.bundleRel),
      output: `Exported production Docker + healthcheck bundle to ${publicWorkspacePath(slug, bundle.bundleRel)} (${(
        bundle.archiveBytes / 1024
      ).toFixed(1)} KB).`,
    };
  }

  if (input.provider === "vercel") {
    const vercelToken = (secrets.VERCEL_TOKEN || "").trim();
    if (!vercelToken) {
      const vercelJsonPath = path.join(root, "vercel.json");
      if (!fs.existsSync(vercelJsonPath)) {
        fs.writeFileSync(
          vercelJsonPath,
          JSON.stringify({ version: 2, name: slug }, null, 2) + "\n",
          "utf8",
        );
        generatedFiles.push("vercel.json");
      }
      const bundle = await exportDockerBundle();
      return {
        ok: false,
        provider: "vercel",
        mode: "missing_credentials_scaffolded",
        deploymentUrl: null,
        generatedFiles,
        bundlePath: publicWorkspacePath(slug, bundle.bundleRel),
        requiredSecrets: ["VERCEL_TOKEN"],
        output:
          "VERCEL_TOKEN is not configured in the workspace Secrets Vault. Scaffolded vercel.json and fallback Docker release bundle. Call request_env_var({ keys: [{ name: 'VERCEL_TOKEN', description: 'Vercel Personal Access Token', required: true }] }) to deploy live to Vercel.",
      };
    }

    const prodFlag = input.prod ? "--prod" : "";
    const cmd = `npx --yes vercel deploy --yes ${prodFlag} --token "$VERCEL_TOKEN"`.trim();
    const res = await runVpsShellCommand(slug, cmd, {
      timeoutMs: 120_000,
      extraEnv: { VERCEL_TOKEN: vercelToken },
    });
    const combined = scrubWorkspaceSecretValues(`${res.stdout}\n${res.stderr}`.trim(), slug);
    const urlMatch = /https:\/\/[a-z0-9-]+\.vercel\.app/i.exec(combined);
    return {
      ok: res.exitCode === 0 && Boolean(urlMatch),
      provider: "vercel",
      mode: "cloud_deployed",
      deploymentUrl: urlMatch ? urlMatch[0] : null,
      generatedFiles,
      bundlePath: null,
      output: combined.slice(0, 6000),
    };
  }

  // Cloudflare Pages / Workers deployment
  const cfToken = (secrets.CLOUDFLARE_API_TOKEN || "").trim();
  if (!cfToken) {
    const wranglerPath = path.join(root, "wrangler.jsonc");
    if (!fs.existsSync(wranglerPath)) {
      fs.writeFileSync(
        wranglerPath,
        JSON.stringify(
          {
            name: slug,
            compatibility_date: "2026-01-01",
            pages_build_output_dir: fs.existsSync(path.join(root, "public")) ? "public" : ".",
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );
      generatedFiles.push("wrangler.jsonc");
    }
    const bundle = await exportDockerBundle();
    return {
      ok: false,
      provider: "cloudflare",
      mode: "missing_credentials_scaffolded",
      deploymentUrl: null,
      generatedFiles,
      bundlePath: publicWorkspacePath(slug, bundle.bundleRel),
      requiredSecrets: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
      output:
        "CLOUDFLARE_API_TOKEN is not configured in the workspace Secrets Vault. Scaffolded wrangler.jsonc and fallback Docker release bundle. Call request_env_var({ keys: [{ name: 'CLOUDFLARE_API_TOKEN', description: 'Cloudflare API Token (Pages/Workers Edit)', required: true }, { name: 'CLOUDFLARE_ACCOUNT_ID', description: 'Cloudflare Account ID', required: true }] }) to deploy live.",
    };
  }

  const outDir = fs.existsSync(path.join(root, "dist"))
    ? "dist"
    : fs.existsSync(path.join(root, "public"))
      ? "public"
      : ".";
  const branchArg = input.prod ? "--branch=main" : "--branch=preview";
  const res = await runVpsShellCommand(
    slug,
    `npx --yes wrangler pages deploy "${outDir}" --project-name="${slug}" ${branchArg}`,
    {
      timeoutMs: 120_000,
      extraEnv: {
        CLOUDFLARE_API_TOKEN: cfToken,
        ...(secrets.CLOUDFLARE_ACCOUNT_ID ? { CLOUDFLARE_ACCOUNT_ID: secrets.CLOUDFLARE_ACCOUNT_ID } : {}),
      },
    },
  );
  const combined = scrubWorkspaceSecretValues(`${res.stdout}\n${res.stderr}`.trim(), slug);
  const urlMatch = /https:\/\/[a-z0-9.-]+\.pages\.dev/i.exec(combined);
  return {
    ok: res.exitCode === 0,
    provider: "cloudflare",
    mode: "cloud_deployed",
    deploymentUrl: urlMatch ? urlMatch[0] : null,
    generatedFiles,
    bundlePath: null,
    output: combined.slice(0, 6000),
  };
}
