import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  appendConversationDigestEntry,
  deleteConversationDigest,
  getConversationDigest,
} from "../app/lib/coding/runtimeDb";
import {
  buildConversationAwarenessLedger,
  formatAwarenessLedgerForPrompt,
} from "../app/lib/coding/sessionAwareness";
import { inspectWorkspaceProject } from "../app/lib/coding/workspaceIntel";
import {
  createVpsProjectOnDisk,
  registerProjectInConversation,
  resolveProjectRoot,
  writeWorkspaceFileOnDisk,
} from "../app/lib/coding/vpsFs";
import {
  applyAgUiEventToRun,
  createPendingLiveAgentRun,
  parseAgUiSseEvents,
} from "../app/design-lab/data/liveWorkspaceAdapter";

const BASE_URL = process.env.GYRA_TEST_URL || "http://127.0.0.1:3001";

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];
const tempSlugs: string[] = [];
const tempConvs: string[] = [];

async function runCheck(name: string, fn: () => Promise<string>) {
  try {
    const detail = await fn();
    results.push({ name, passed: true, detail });
    console.log(`PASS | ${name} — ${detail}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, detail });
    console.error(`FAIL | ${name} — ${detail}`);
  }
}

function cleanupTempArtifacts() {
  for (const slug of tempSlugs) {
    try {
      const root = resolveProjectRoot(slug);
      if (fs.existsSync(root)) {
        fs.rmSync(root, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup error
    }
  }
  try {
    for (const convId of tempConvs) {
      deleteConversationDigest(convId);
    }
  } catch {
    // ignore cleanup error
  }
}

async function main() {
  const stamp = Date.now().toString(36).slice(-5);

  await runCheck("1. SQLite Conversation Digest & Live Multi-Project Self-Awareness Ledger", async () => {
    const convId = `conv-awareness-${stamp}`;
    tempConvs.push(convId);
    const webSlug = `verify-web-${stamp}`;
    const apiSlug = `verify-api-${stamp}`;
    tempSlugs.push(webSlug, apiSlug);

    createVpsProjectOnDisk(webSlug, "web_app");
    createVpsProjectOnDisk(apiSlug, "python_service");
    writeWorkspaceFileOnDisk(webSlug, "GYRA.md", "# Architecture\nEditorial web landing page.\n");
    registerProjectInConversation(convId, webSlug, { setActive: true });
    registerProjectInConversation(convId, apiSlug, { setActive: false });

    appendConversationDigestEntry(convId, {
      taskId: `task-1-${stamp}`,
      timestamp: new Date().toISOString(),
      projectSlug: webSlug,
      projectsTouched: [webSlug],
      modelLabel: "Gyra Max",
      status: "completed",
      userGoal: "Build editorial marketing site for Aurora AI",
      filesChanged: ["index.html", "styles.css"],
      commandsVerified: ["node --check app.js"],
      outcomeSummary: "Created Aurora AI marketing landing page and verified markup.",
    });

    appendConversationDigestEntry(convId, {
      taskId: `task-2-${stamp}`,
      timestamp: new Date().toISOString(),
      projectSlug: apiSlug,
      projectsTouched: [apiSlug],
      modelLabel: "Gyra Fast",
      status: "completed",
      userGoal: "Add Python API service in a separate project",
      filesChanged: ["main.py"],
      commandsVerified: ["python3 -m py_compile main.py"],
      outcomeSummary: "Built isolated Python HTTP service in verify-api workspace.",
    });

    const stored = getConversationDigest(convId);
    assert.ok(stored, "Expected SQLite conversation digest row");
    assert.equal(stored.entries.length, 2, "Expected 2 persisted digest entries");
    assert.ok(stored.entries[0]?.outcomeSummary.includes("Aurora AI"), "Expected entry 1 outcomeSummary to include Aurora AI");

    const ledger = buildConversationAwarenessLedger({
      conversationId: convId,
      activeProjectSlug: webSlug,
    });
    assert.ok(ledger.projects.length >= 2, `Expected >=2 projects in ledger, got ${ledger.projects.length}`);
    assert.equal(ledger.historyDigest.length, 2, "Expected 2 historyDigest entries in ledger");

    const formatted = formatAwarenessLedgerForPrompt(ledger);
    assert.ok(formatted.includes(webSlug), "Prompt ledger must list webSlug");
    assert.ok(formatted.includes(apiSlug), "Prompt ledger must list apiSlug");
    assert.ok(formatted.includes("Aurora AI"), "Prompt ledger must include persistent chat digest");
    assert.ok(formatted.includes("Gyra Fast"), "Prompt ledger must preserve cross-model turn metadata");

    return `2 projects & 2 cross-model turns persisted in SQLite and rendered into ${formatted.length}-char awareness ledger`;
  });

  await runCheck("2. Antigravity Reducer (Proceeded Plan, Walkthrough Artifact, Active Jobs)", async () => {
    let run = createPendingLiveAgentRun({
      id: `run-${stamp}`,
      prompt: "Proceed with the approved plan: Multi-Service Billing Architecture",
      mode: "build",
      modelLabel: "Gyra Max",
    });
    assert.equal(run.approvedPlanTitle, "Multi-Service Billing Architecture");

    run = applyAgUiEventToRun(
      run,
      {
        type: "CUSTOM",
        name: "gyra:walkthrough_artifact",
        value: {
          title: "Billing Walkthrough",
          summary: "Implemented Stripe webhook handler and subscription ledger.",
          highlights: ["Added /api/billing/webhook", "Verified 12 unit tests"],
          fileCount: 4,
        },
      },
      "gyra-starter",
    );
    assert.equal(run.walkthroughArtifact?.title, "Billing Walkthrough");
    assert.equal(run.walkthroughArtifact?.highlights?.length, 2);

    run = applyAgUiEventToRun(
      run,
      {
        type: "CUSTOM",
        name: "gyra:active_jobs_status",
        value: { count: 2 },
      },
      "gyra-starter",
    );
    assert.equal(run.activeBackgroundTasks, 2);

    return "Proceeded plan badge, Walkthrough artifact card, and active_jobs_status reducer verified";
  });

  await runCheck("3. Universal Polyglot Stack Detection (Go, Rust, Django, PHP, Monorepo)", async () => {
    const goSlug = `poly-go-${stamp}`;
    const rustSlug = `poly-rust-${stamp}`;
    const djangoSlug = `poly-django-${stamp}`;
    const phpSlug = `poly-php-${stamp}`;
    const monoSlug = `poly-mono-${stamp}`;
    tempSlugs.push(goSlug, rustSlug, djangoSlug, phpSlug, monoSlug);

    createVpsProjectOnDisk(goSlug, "blank");
    writeWorkspaceFileOnDisk(goSlug, "go.mod", "module example.com/app\n\ngo 1.22\n");
    writeWorkspaceFileOnDisk(goSlug, "main.go", 'package main\nfunc main() {}\n');
    const goIntel = await inspectWorkspaceProject(goSlug);
    assert.equal(goIntel.framework, "go");
    assert.equal(goIntel.packageManager, "go");
    assert.equal(goIntel.testRunner, "go_test");

    createVpsProjectOnDisk(rustSlug, "blank");
    writeWorkspaceFileOnDisk(rustSlug, "Cargo.toml", '[package]\nname = "demo"\nversion = "0.1.0"\n');
    writeWorkspaceFileOnDisk(rustSlug, "src/main.rs", "fn main() {}\n");
    const rustIntel = await inspectWorkspaceProject(rustSlug);
    assert.equal(rustIntel.framework, "rust");
    assert.equal(rustIntel.packageManager, "cargo");
    assert.equal(rustIntel.testRunner, "cargo_test");

    createVpsProjectOnDisk(djangoSlug, "blank");
    writeWorkspaceFileOnDisk(djangoSlug, "manage.py", "#!/usr/bin/env python3\n");
    writeWorkspaceFileOnDisk(djangoSlug, "requirements.txt", "django>=5.0\npytest\n");
    const djangoIntel = await inspectWorkspaceProject(djangoSlug);
    assert.equal(djangoIntel.framework, "django");
    assert.equal(djangoIntel.recommendedDevCommand, "python3 manage.py runserver");

    createVpsProjectOnDisk(phpSlug, "blank");
    writeWorkspaceFileOnDisk(phpSlug, "composer.json", '{"require":{},"require-dev":{"phpunit/phpunit":"^11.0"}}');
    writeWorkspaceFileOnDisk(phpSlug, "index.php", "<?php echo 'ok';\n");
    const phpIntel = await inspectWorkspaceProject(phpSlug);
    assert.equal(phpIntel.framework, "php");
    assert.equal(phpIntel.packageManager, "composer");
    assert.equal(phpIntel.testRunner, "phpunit");

    createVpsProjectOnDisk(monoSlug, "fullstack_monorepo");
    writeWorkspaceFileOnDisk(monoSlug, "frontend/package.json", '{"name":"fe","scripts":{"dev":"vite"}}');
    const monoIntel = await inspectWorkspaceProject(monoSlug);
    assert.equal(monoIntel.framework, "monorepo");
    assert.ok(monoIntel.subProjects?.includes("frontend"), "Expected frontend subProject");
    assert.ok(monoIntel.subProjects?.includes("backend"), "Expected backend subProject");
    assert.equal(monoIntel.recommendedDevCommand, "npm --prefix frontend run dev");

    return "All 5 stacks (Go, Rust, Django, PHP, Fullstack Monorepo) detected with exact runners & preview commands";
  });

  await runCheck("4. Live Agent Self-Awareness Summary Query Over HTTP SSE", async () => {
    const convId = `conv-live-sum-${stamp}`;
    tempConvs.push(convId);
    const projectSlug = `live-sum-proj-${stamp}`;
    tempSlugs.push(projectSlug);

    createVpsProjectOnDisk(projectSlug, "web_app");
    registerProjectInConversation(convId, projectSlug, { setActive: true });
    appendConversationDigestEntry(convId, {
      taskId: `seed-task-${stamp}`,
      timestamp: new Date().toISOString(),
      projectSlug,
      projectsTouched: [projectSlug],
      modelLabel: "Gyra Max",
      status: "completed",
      userGoal: "Build Cobalt Telemetry Dashboard with live latency sparklines",
      filesChanged: ["index.html", "telemetry.js"],
      commandsVerified: ["node --check telemetry.js"],
      outcomeSummary: "Built Cobalt Telemetry Dashboard with live latency sparklines in index.html and telemetry.js.",
    });

    const sessRes = await fetch(`${BASE_URL}/api/coding/live/session`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gyra-client": "gyra-forge",
      },
      body: JSON.stringify({}),
    });
    const setCookie = sessRes.headers.get("set-cookie") || "";
    const cookieHeader = setCookie.split(";")[0] || "";

    const res = await fetch(`${BASE_URL}/api/coding/live/agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gyra-client": "gyra-forge",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body: JSON.stringify({
        projectSlug,
        conversationId: convId,
        mode: "build",
        autonomy: "balanced",
        clientRequestId: `req-sum-${stamp}`,
        messages: [{ role: "user", content: "Summarize what we built in this conversation so far." }],
      }),
      signal: AbortSignal.timeout(45_000),
    });

    assert.equal(res.status, 200, `Expected HTTP 200, got ${res.status}`);
    const rawSse = await res.text();
    const { events } = parseAgUiSseEvents(`${rawSse}\n\n`);
    const prose = events
      .filter((e) => e.type === "TEXT_MESSAGE_CONTENT" && typeof e.delta === "string")
      .map((e) => String(e.delta))
      .join("");
    const hasFinished = events.some((e) => e.type === "RUN_FINISHED");

    assert.ok(hasFinished, "Expected RUN_FINISHED event on live summary query");
    assert.ok(prose.length > 25, `Expected substantive summary prose, got ${prose.length} chars`);
    assert.ok(
      /cobalt|telemetry|index\.html|live-sum-proj/i.test(prose),
      `Expected live summary prose to cite seeded ledger work; got: ${prose.slice(0, 260)}`,
    );

    // Ensure zero emoji section headers like 1️⃣, 🚀, ✨
    assert.ok(
      !/[1-9]\uFE0F?\u20E3/.test(prose),
      `Response should not contain numbered emoji headers: ${prose.slice(0, 200)}`,
    );

    return `Live SSE recalled seeded Cobalt Telemetry Dashboard cleanly (${prose.length} chars, 0 emoji headers)`;
  });

  cleanupTempArtifacts();

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} passed`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  cleanupTempArtifacts();
  console.error(err);
  process.exit(1);
});
