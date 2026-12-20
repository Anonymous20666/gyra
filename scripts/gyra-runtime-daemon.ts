#!/usr/bin/env node
/**
 * Gyra Independent Durable Agent, Terminal & Sandbox Lifecycle Runtime Daemon
 *
 * Runs as its own systemd service (`gyra-runtime.service`) completely decoupled from the
 * Next.js web application (`gyra.service`), so browser disconnections, page refreshes,
 * and frontend restarts/redeploys NEVER cancel active AI tasks, terminal commands, or previews.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

// Load .env.local before importing runtime modules
const envPath = path.join(REPO_ROOT, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

import {
  cancelDurableAgentTask,
  createTaskSseStream,
  createTerminalSseStream,
  enqueueTaskSteer,
  getDurableAgentTask,
  getDurableTaskEventsAfter,
  getDurableTerminalJob,
  listConversationTasks,
  listProjectTerminalJobs,
  ResourceQuotaError,
  submitDurableAgentTask,
  submitDurableTerminalJob,
  sweepActiveWorkloads,
  withdrawTaskSteer,
  type SubmitDurableTaskInput,
} from "../app/lib/coding/durableTaskManager";
import { getPublicResourceLimitsSummary } from "../app/lib/coding/resourceGuard";
import {
  cancelDurableTerminalJob,
  pruneCompletedTaskEvents,
} from "../app/lib/coding/runtimeDb";
import {
  getWorkspacePreviewStatus,
  listRunningWorkspacePreviews,
  runSandboxAndPreviewLifecycleSweep,
  startWorkspacePreview,
  stopWorkspacePreview,
  suspendIdleSandbox,
  touchWorkspacePreview,
  wakeWorkspaceSandbox,
} from "../app/lib/coding/processManager";
import {
  getSandboxLease,
  recoverOrphanedTasksOnBoot,
} from "../app/lib/coding/runtimeDb";

const PORT = Number(process.env.GYRA_RUNTIME_PORT || 3018);
const HOST = process.env.GYRA_RUNTIME_HOST || "127.0.0.1";
const INTERNAL_SECRET = (
  process.env.GYRA_WORKSPACE_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  ""
).trim();

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!INTERNAL_SECRET) return true;
  const provided = String(req.headers["x-gyra-runtime-secret"] || "").trim();
  return provided === INTERNAL_SECRET;
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function pipeWebStreamToNodeRes(
  stream: ReadableStream<Uint8Array>,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Content-Encoding": "identity",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  const reader = stream.getReader();
  let clientClosed = false;

  const onClose = () => {
    clientClosed = true;
    // Only detach this SSE listener — never abort the underlying agent task or terminal job!
    void reader.cancel().catch(() => null);
  };
  req.on("close", onClose);
  res.on("close", onClose);

  try {
    while (!clientClosed) {
      const { value, done } = await reader.read();
      if (done || clientClosed) break;
      if (value && value.byteLength > 0) {
        const ok = res.write(Buffer.from(value));
        if (!ok && !clientClosed) {
          await new Promise<void>((resolve) => res.once("drain", resolve));
        }
      }
    }
  } catch {
    // client disconnected cleanly
  } finally {
    req.off("close", onClose);
    res.off("close", onClose);
    if (!res.writableEnded) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
  }
}

// Recover any tasks orphaned by an unexpected prior worker crash/restart
const bootRecovery = recoverOrphanedTasksOnBoot(process.pid);
console.log(
  `[gyra-runtime] Booted PID=${process.pid} (recoveredTasks=${bootRecovery.recoveredTasks}, recoveredTerminals=${bootRecovery.recoveredTerminals})`,
);

// Authoritative background resource guard, idle auto-shutoff & sandbox lifecycle scheduler (ticks every 15s)
const lifecycleTimer = setInterval(() => {
  try {
    sweepActiveWorkloads();
  } catch (err) {
    console.error("[gyra-runtime] Active workload sweep error:", err);
  }
  void runSandboxAndPreviewLifecycleSweep().catch((err) => {
    console.error("[gyra-runtime] Lifecycle sweep error:", err);
  });
}, 15_000);
lifecycleTimer.unref?.();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    const pathname = url.pathname;
    const method = (req.method || "GET").toUpperCase();

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        service: "gyra-runtime",
        pid: process.pid,
        uptimeSec: Math.round(process.uptime()),
        runningPreviews: listRunningWorkspacePreviews().filter((p) => p.running).length,
        resourceLimits: getPublicResourceLimitsSummary(),
      });
      return;
    }

    if (!isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: "Unauthorized runtime request" });
      return;
    }

    /* ---------- AGENT TASKS ---------- */
    if (method === "POST" && pathname === "/tasks") {
      const body = await readJsonBody(req);
      const { task, deduplicated } = submitDurableAgentTask(
        body as unknown as SubmitDurableTaskInput,
      );
      const streamFlag = url.searchParams.get("stream") === "1";
      if (streamFlag) {
        const afterSeq = Number(url.searchParams.get("afterSeq") || 0) || 0;
        const stream = createTaskSseStream({
          taskId: task.id,
          afterSeq,
          deduplicated,
        });
        await pipeWebStreamToNodeRes(stream, req, res);
        return;
      }
      sendJson(res, 200, { ok: true, task, deduplicated });
      return;
    }

    const taskEventsMatch = /^\/tasks\/([^/]+)\/events$/.exec(pathname);
    if (method === "GET" && taskEventsMatch) {
      const taskId = decodeURIComponent(taskEventsMatch[1]);
      const headerLastId = Number(req.headers["last-event-id"] || 0) || 0;
      const queryAfter = Number(url.searchParams.get("afterSeq") || 0) || 0;
      const afterSeq = Math.max(headerLastId, queryAfter);
      const includeSnapshotFirst = url.searchParams.get("snapshot") === "1";
      const stream = createTaskSseStream({
        taskId,
        afterSeq,
        includeSnapshotFirst,
      });
      await pipeWebStreamToNodeRes(stream, req, res);
      return;
    }

    const taskCancelMatch = /^\/tasks\/([^/]+)\/cancel$/.exec(pathname);
    if (method === "POST" && taskCancelMatch) {
      const taskId = decodeURIComponent(taskCancelMatch[1]);
      const out = cancelDurableAgentTask(taskId);
      sendJson(res, out.ok ? 200 : 404, out);
      return;
    }

    const taskSteerMatch = /^\/tasks\/([^/]+)\/steer$/.exec(pathname);
    if (method === "POST" && taskSteerMatch) {
      const taskId = decodeURIComponent(taskSteerMatch[1]);
      const body = await readJsonBody(req);
      const out = enqueueTaskSteer(taskId, {
        id: typeof body.steerId === "string" ? body.steerId : typeof body.id === "string" ? body.id : undefined,
        text: String(body.text ?? ""),
      });
      sendJson(res, out.ok ? 200 : out.status === "not_running" ? 409 : 400, out);
      return;
    }

    const taskUnsteerMatch = /^\/tasks\/([^/]+)\/steer\/([^/]+)$/.exec(pathname);
    if (method === "DELETE" && taskUnsteerMatch) {
      const taskId = decodeURIComponent(taskUnsteerMatch[1]);
      const steerId = decodeURIComponent(taskUnsteerMatch[2]);
      const out = withdrawTaskSteer(taskId, steerId);
      sendJson(res, 200, out);
      return;
    }

    const taskGetMatch = /^\/tasks\/([^/]+)$/.exec(pathname);
    if (method === "GET" && taskGetMatch) {
      const taskId = decodeURIComponent(taskGetMatch[1]);
      const task = getDurableAgentTask(taskId);
      if (!task) {
        sendJson(res, 404, { ok: false, error: "Task not found" });
        return;
      }
      const afterSeq = Number(url.searchParams.get("afterSeq") || -1);
      const events =
        afterSeq >= 0 ? getDurableTaskEventsAfter(taskId, afterSeq, 1000) : undefined;
      sendJson(res, 200, { ok: true, task, events });
      return;
    }

    if (method === "GET" && pathname === "/conversations/tasks") {
      const conversationId = url.searchParams.get("conversationId") || undefined;
      const projectSlug = url.searchParams.get("project") || undefined;
      const userId = url.searchParams.get("userId") || undefined;
      const limit = Number(url.searchParams.get("limit") || 12);
      const offset = Number(url.searchParams.get("offset") || 0);
      const result = listConversationTasks({
        conversationId,
        projectSlug,
        userId,
        limit,
        offset,
      });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    /* ---------- DURABLE TERMINAL JOBS ---------- */
    if (method === "POST" && pathname === "/terminal") {
      const body = await readJsonBody(req);
      const { job, deduplicated } = submitDurableTerminalJob({
        clientRequestId: typeof body.clientRequestId === "string" ? body.clientRequestId : undefined,
        projectSlug: String(body.project || "gyra-starter"),
        conversationId: typeof body.conversationId === "string" ? body.conversationId : undefined,
        cwd: typeof body.cwd === "string" ? body.cwd : undefined,
        userId: typeof body.userId === "string" ? body.userId : undefined,
        command: String(body.command || ""),
        timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
      });
      if (url.searchParams.get("stream") === "1") {
        const afterSeq = Number(url.searchParams.get("afterSeq") || 0) || 0;
        const stream = createTerminalSseStream({ jobId: job.id, afterSeq, deduplicated });
        await pipeWebStreamToNodeRes(stream, req, res);
        return;
      }
      sendJson(res, 200, { ok: true, job, deduplicated });
      return;
    }

    const termCancelMatch = /^\/terminal\/([^/]+)\/cancel$/.exec(pathname);
    if (method === "POST" && termCancelMatch) {
      const jobId = decodeURIComponent(termCancelMatch[1]);
      const cancelled = cancelDurableTerminalJob(jobId);
      sendJson(res, cancelled ? 200 : 404, { ok: Boolean(cancelled), job: cancelled });
      return;
    }

    const termEventsMatch = /^\/terminal\/([^/]+)\/events$/.exec(pathname);
    if (method === "GET" && termEventsMatch) {
      const jobId = decodeURIComponent(termEventsMatch[1]);
      const headerLastId = Number(req.headers["last-event-id"] || 0) || 0;
      const queryAfter = Number(url.searchParams.get("afterSeq") || 0) || 0;
      const afterSeq = Math.max(headerLastId, queryAfter);
      const stream = createTerminalSseStream({ jobId, afterSeq });
      await pipeWebStreamToNodeRes(stream, req, res);
      return;
    }

    const termProjMatch = /^\/terminal\/project\/([^/]+)$/.exec(pathname);
    if (method === "GET" && termProjMatch) {
      const slug = decodeURIComponent(termProjMatch[1]);
      const limit = Number(url.searchParams.get("limit") || 15);
      const jobs = listProjectTerminalJobs(slug, limit);
      sendJson(res, 200, { ok: true, jobs });
      return;
    }

    const termJobMatch = /^\/terminal\/([^/]+)$/.exec(pathname);
    if (method === "GET" && termJobMatch) {
      const jobId = decodeURIComponent(termJobMatch[1]);
      const job = getDurableTerminalJob(jobId);
      if (!job) {
        sendJson(res, 404, { ok: false, error: "Terminal job not found" });
        return;
      }
      sendJson(res, 200, { ok: true, job });
      return;
    }

    /* ---------- PREVIEW & SANDBOX LIFECYCLE ---------- */
    if (method === "GET" && pathname === "/previews") {
      sendJson(res, 200, { ok: true, previews: listRunningWorkspacePreviews() });
      return;
    }

    if (method === "POST" && pathname === "/lifecycle/sweep") {
      const body = await readJsonBody(req);
      const nowOverride = typeof body.nowMs === "number" ? body.nowMs : undefined;
      const workloads = sweepActiveWorkloads(nowOverride);
      const out = await runSandboxAndPreviewLifecycleSweep(nowOverride);
      const prunedEvents = pruneCompletedTaskEvents(45);
      sendJson(res, 200, { ok: true, ...out, ...workloads, prunedEvents });
      return;
    }

    const previewTouchMatch = /^\/preview\/([^/]+)\/touch$/.exec(pathname);
    if (method === "POST" && previewTouchMatch) {
      const slug = decodeURIComponent(previewTouchMatch[1]);
      const body = await readJsonBody(req);
      const leaseMs = typeof body.leaseMs === "number" ? body.leaseMs : undefined;
      const touched = touchWorkspacePreview(slug, leaseMs);
      if (!touched) {
        const status = await getWorkspacePreviewStatus(slug);
        sendJson(res, 200, { ok: false, preview: status });
        return;
      }
      sendJson(res, 200, { ok: true, port: touched.port, preview: touched.status });
      return;
    }

    const previewMatch = /^\/preview\/([^/]+)$/.exec(pathname);
    if (previewMatch) {
      const slug = decodeURIComponent(previewMatch[1]);
      if (method === "GET") {
        const preview = await getWorkspacePreviewStatus(slug);
        sendJson(res, 200, { ok: true, preview });
        return;
      }
      if (method === "POST") {
        const body = await readJsonBody(req);
        const action = String(body.action || "status");
        const command = typeof body.command === "string" ? body.command : undefined;
        const leaseMs = typeof body.leaseMs === "number" ? body.leaseMs : undefined;

        if (action === "stop") {
          const preview = stopWorkspacePreview(slug, "stopped");
          sendJson(res, 200, { ok: true, preview });
          return;
        }
        if (action === "suspend") {
          const preview = stopWorkspacePreview(slug, "suspended");
          sendJson(res, 200, { ok: true, preview });
          return;
        }
        if (action === "keepalive") {
          const touched = touchWorkspacePreview(slug, leaseMs);
          if (touched) {
            sendJson(res, 200, { ok: true, preview: touched.status });
            return;
          }
          const status = await getWorkspacePreviewStatus(slug);
          sendJson(res, 200, { ok: false, preview: status });
          return;
        }
        if (action === "start" || action === "restart") {
          const preview = await startWorkspacePreview(slug, command, 20_000, {
            forceRestart: action === "restart",
            leaseMs,
          });
          sendJson(res, 200, {
            ok: preview.ready,
            preview,
            error: preview.error,
          });
          return;
        }
        const preview = await getWorkspacePreviewStatus(slug);
        sendJson(res, 200, { ok: true, preview });
        return;
      }
    }

    const sandboxMatch = /^\/sandbox\/([^/]+)(?:\/(wake|suspend))?$/.exec(pathname);
    if (sandboxMatch) {
      const slug = decodeURIComponent(sandboxMatch[1]);
      const subAction = sandboxMatch[2];
      if (method === "GET" && !subAction) {
        const lease = getSandboxLease(slug);
        const preview = await getWorkspacePreviewStatus(slug);
        sendJson(res, 200, { ok: true, lease, preview });
        return;
      }
      if (method === "POST" && subAction === "wake") {
        const resWake = wakeWorkspaceSandbox(slug);
        sendJson(res, 200, { ok: true, ...resWake });
        return;
      }
      if (method === "POST" && subAction === "suspend") {
        const resSusp = suspendIdleSandbox(slug);
        sendJson(res, resSusp.ok ? 200 : 409, resSusp);
        return;
      }
    }

    sendJson(res, 404, { ok: false, error: `Unknown runtime endpoint: ${method} ${pathname}` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal runtime error";
    const statusCode =
      err instanceof ResourceQuotaError
        ? err.statusCode
        : typeof (err as { statusCode?: number })?.statusCode === "number"
          ? (err as { statusCode: number }).statusCode
          : 500;
    if (statusCode >= 500) {
      console.error("[gyra-runtime] Request error:", err);
    }
    if (!res.headersSent) {
      sendJson(res, statusCode, { ok: false, error: msg, quotaExceeded: statusCode === 429 });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[gyra-runtime] Listening on http://${HOST}:${PORT}`);
});

function handleGracefulShutdown(sig: string) {
  console.log(`[gyra-runtime] Received ${sig}, shutting down cleanly…`);
  clearInterval(lifecycleTimer);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref?.();
}

process.on("SIGTERM", () => handleGracefulShutdown("SIGTERM"));
process.on("SIGINT", () => handleGracefulShutdown("SIGINT"));
