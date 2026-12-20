import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { PROTOCOL_VERSION } from "@ag-ui/core";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";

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

function sanitizeAuditLine(line: string): string {
  return line
    .replace(/browser-use/gi, "cloud-browser")
    .replace(/copilotkit/gi, "ui-runtime")
    .replace(/ag-ui/gi, "stream-protocol")
    .replace(/\/var\/opt\/projects\/gyra/gi, "workspace")
    .replace(/cdp\s*:?\s*9224/gi, "live-session");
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
  const aguiInstalled = readInstalledNpmVersion("@ag-ui/core");
  const state = readState();
  const sanitizedState: StoredState = {
    ...state,
    logs: (state.logs ?? []).map(sanitizeAuditLine),
  };

  return NextResponse.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    engines: [
      {
        id: "ui-runtime",
        name: "Vinsin Agent UI Runtime",
        packageName: "Vinsin Core UI",
        installed: ckInstalled,
        latest: ckLatest ?? ckInstalled,
        updateAvailable: Boolean(ckLatest && ckLatest !== ckInstalled),
        healthy: ckInstalled !== "not installed",
        detail:
          process.env.OPENAI_API_KEY ||
          process.env.GROQ_API_KEY ||
          process.env.DEEPSEEK_API_KEY ||
          process.env.OPENROUTER_API_KEY ||
          process.env.GYRA_AI_API_KEY
            ? "Live AI runtime connected"
            : "Interactive local runtime ready",
      },
      {
        id: "stream-protocol",
        name: "Vinsin Realtime Stream Engine",
        packageName: "Vinsin Event Protocol",
        installed: aguiInstalled,
        latest: aguiLatest ?? aguiInstalled,
        updateAvailable: Boolean(aguiLatest && aguiLatest !== aguiInstalled),
        healthy: aguiInstalled !== "not installed",
        detail: `Stream v${PROTOCOL_VERSION} active`,
      },
      {
        id: "cloud-browser",
        name: "Vinsin Live Cloud Browser",
        packageName: "Vinsin Browser Engine",
        installed: buStatus.version,
        latest: buLatest ?? buStatus.version,
        updateAvailable: Boolean(buLatest && buLatest !== buStatus.version),
        healthy: buStatus.online,
        detail: buStatus.online
          ? "Live browser session active · Interactive & inspection mode"
          : "Browser service offline",
      },
    ],
    autoUpdate: sanitizedState,
  });
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "engine-updates",
    limitPerMin: 5,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      action?: "toggle_auto" | "run_update";
      enabled?: boolean;
      target?: "cloud-browser" | "ui-runtime" | "browser-use" | "copilotkit" | "all";
    };

    const current = readState();

    if (body.action === "toggle_auto") {
      const next: StoredState = {
        ...current,
        autoUpdateEnabled: Boolean(body.enabled),
      };
      writeState(next);
      return NextResponse.json({
        ok: true,
        autoUpdate: { ...next, logs: next.logs.map(sanitizeAuditLine) },
      });
    }

    if (body.action === "run_update") {
      const scriptTarget =
        body.target === "cloud-browser" || body.target === "browser-use"
          ? "browser-use"
          : body.target === "ui-runtime" || body.target === "copilotkit"
            ? "copilotkit"
            : "all";
      const publicTarget =
        scriptTarget === "browser-use"
          ? "cloud-browser"
          : scriptTarget === "copilotkit"
            ? "ui-runtime"
            : "all";

      const started: StoredState = {
        ...current,
        lastStatus: "updating",
        logs: [
          ...current.logs,
          `[${new Date().toISOString()}] Triggered rollback-safe update for: ${publicTarget}`,
        ].slice(-40),
      };
      writeState(started);

      // Run updater detached so Next.js restarts don't kill the update script mid-flight
      const child = spawn("bash", [UPDATE_SCRIPT, scriptTarget], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();

      return NextResponse.json({
        ok: true,
        started: true,
        target: publicTarget,
        autoUpdate: { ...started, logs: started.logs.map(sanitizeAuditLine) },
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
