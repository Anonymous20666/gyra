import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { PROTOCOL_VERSION } from "@ag-ui/core";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const ROOT = "/var/opt/projects/gyra";
const STATE_FILE = path.join(ROOT, ".gyra-engines.json");
const UPDATE_SCRIPT = path.join(ROOT, "scripts/auto-update-engines.sh");

interface StoredState {
  autoUpdateEnabled: boolean;
  schedule: string;
  lastRunAt: string | null;
  lastStatus: string;
  logs: string[];
}

function readState(): StoredState {
  try {
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    return {
      autoUpdateEnabled: parsed.autoUpdateEnabled ?? true,
      schedule: parsed.schedule ?? "daily 04:00",
      lastRunAt: parsed.lastRunAt ?? null,
      lastStatus: parsed.lastStatus ?? "idle",
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
  } catch {
    return {
      autoUpdateEnabled: true,
      schedule: "daily 04:00",
      lastRunAt: null,
      lastStatus: "idle",
      logs: [],
    };
  }
}

function writeState(next: StoredState) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2));
}

function readInstalledNpmVersion(pkgName: string): string {
  try {
    const pkgPath = path.join(ROOT, "node_modules", pkgName, "package.json");
    const raw = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
    return raw.version ?? "unknown";
  } catch {
    return "not installed";
  }
}

async function fetchNpmLatest(pkgName: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://registry.npmjs.org/${encodeURIComponent(pkgName)}/latest`,
      { cache: "no-store", signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: string };
    return data.version ?? null;
  } catch {
    return null;
  }
}

async function fetchPypiLatest(pkgName: string): Promise<string | null> {
  try {
    const res = await fetch(`https://pypi.org/pypi/${pkgName}/json`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { info?: { version?: string } };
    return data.info?.version ?? null;
  } catch {
    return null;
  }
}

async function readInstalledBrowserUse(): Promise<{
  version: string;
  online: boolean;
  llmConfigured: boolean;
  llmProvider: string | null;
}> {
  try {
    const res = await fetch("http://127.0.0.1:3015/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        version?: string;
        llmConfigured?: boolean;
        llmProvider?: string | null;
      };
      return {
        version: data.version ?? "installed",
        online: true,
        llmConfigured: Boolean(data.llmConfigured),
        llmProvider: data.llmProvider ?? null,
      };
    }
  } catch {
    // fall back to direct python inspect
  }
  try {
    const { stdout } = await execFileAsync(
      path.join(ROOT, ".venv-browser-use/bin/python"),
      ["-c", "import importlib.metadata; print(importlib.metadata.version('browser-use'))"],
      { timeout: 3000 },
    );
    return {
      version: stdout.trim() || "installed",
      online: false,
      llmConfigured: false,
      llmProvider: null,
    };
  } catch {
    return { version: "not installed", online: false, llmConfigured: false, llmProvider: null };
  }
}

export async function GET() {
  const [
    ckLatest,
    aguiLatest,
    buLatest,
    buStatus,
  ] = await Promise.all([
    fetchNpmLatest("@copilotkit/react-core"),
    fetchNpmLatest("@ag-ui/core"),
    fetchPypiLatest("browser-use"),
    readInstalledBrowserUse(),
  ]);

  const ckInstalled = readInstalledNpmVersion("@copilotkit/react-core");
  const ckRuntimeInstalled = readInstalledNpmVersion("@copilotkit/runtime");
  const aguiInstalled = readInstalledNpmVersion("@ag-ui/core");
  const state = readState();

  return NextResponse.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    engines: [
      {
        id: "copilotkit",
        name: "CopilotKit Agent UI & Runtime",
        packageName: "@copilotkit/react-core + runtime",
        installed: ckInstalled,
        runtimeVersion: ckRuntimeInstalled,
        latest: ckLatest ?? ckInstalled,
        updateAvailable: Boolean(ckLatest && ckLatest !== ckInstalled),
        healthy: ckInstalled !== "not installed",
        detail: process.env.OPENAI_API_KEY
          ? "Live OpenAIAdapter active"
          : process.env.GROQ_API_KEY
            ? "Live GroqAdapter active"
            : "Local AG-UI runtime active",
      },
      {
        id: "ag-ui",
        name: "AG-UI Event Protocol",
        packageName: "@ag-ui/core",
        installed: aguiInstalled,
        latest: aguiLatest ?? aguiInstalled,
        updateAvailable: Boolean(aguiLatest && aguiLatest !== aguiInstalled),
        healthy: aguiInstalled !== "not installed",
        detail: `Protocol v${PROTOCOL_VERSION}`,
      },
      {
        id: "browser-use",
        name: "browser-use Autonomous CDP",
        packageName: "browser-use (Python 3.12)",
        installed: buStatus.version,
        latest: buLatest ?? buStatus.version,
        updateAvailable: Boolean(buLatest && buLatest !== buStatus.version),
        healthy: buStatus.online,
        detail: buStatus.online
          ? buStatus.llmConfigured
            ? `CDP :9224 live · LLM (${buStatus.llmProvider})`
            : "CDP :9224 live · Interactive & audit mode"
          : "Service offline",
      },
    ],
    autoUpdate: state,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "toggle_auto" | "run_update";
      enabled?: boolean;
      target?: "browser-use" | "copilotkit" | "all";
    };

    const current = readState();

    if (body.action === "toggle_auto") {
      const next: StoredState = {
        ...current,
        autoUpdateEnabled: Boolean(body.enabled),
      };
      writeState(next);
      return NextResponse.json({ ok: true, autoUpdate: next });
    }

    if (body.action === "run_update") {
      const target =
        body.target === "browser-use" || body.target === "copilotkit"
          ? body.target
          : "all";

      const started: StoredState = {
        ...current,
        lastStatus: "updating",
        logs: [
          ...current.logs,
          `[${new Date().toISOString()}] Triggered rollback-safe update for: ${target}`,
        ].slice(-40),
      };
      writeState(started);

      // Run updater detached so Next.js restarts don't kill the update script mid-flight
      const child = spawn("bash", [UPDATE_SCRIPT, target], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();

      return NextResponse.json({
        ok: true,
        started: true,
        target,
        autoUpdate: started,
      });
    }

    return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Update error" },
      { status: 500 },
    );
  }
}
