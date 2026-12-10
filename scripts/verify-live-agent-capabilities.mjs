#!/usr/bin/env node
/**
 * Live Agent End-to-End Capability Exercise (Phases 1-5)
 * Drives real SSE turns through POST /api/coding/live/agent so the live LLM invokes
 * every newly added Phase 1-5 capability and Eval Lab (/api/coding/live/eval) records
 * 45/45 verified capabilities with real execution telemetry.
 */
import assert from "node:assert/strict";
import fs from "node:fs";

const BASE = process.env.GYRA_TEST_BASE || "http://127.0.0.1:3001";

async function mintCookie() {
  const res = await fetch(`${BASE}/api/coding/live/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-gyra-client": "gyra-forge" },
  });
  assert.equal(res.status, 200);
  const sc = res.headers.get("set-cookie") || "";
  const m = /(gyra_ws_session=[^;]+)/.exec(sc);
  assert.ok(m);
  return m[1];
}

async function runAgentTurn({ cookie, project, conversationId, prompt, modelId = "gyra-max" }) {
  const res = await fetch(`${BASE}/api/coding/live/agent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-gyra-client": "gyra-forge",
      "x-gyra-model-id": modelId,
      Cookie: cookie,
    },
    body: JSON.stringify({
      project,
      conversationId,
      mode: "build",
      autonomy: "autonomous",
      model: modelId,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  assert.equal(res.status, 200, `Agent endpoint returned ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const toolResults = [];
  let prose = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const frames = buf.split("\n\n");
    buf = frames.pop() || "";
    for (const f of frames) {
      for (const line of f.split("\n")) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        try {
          const ev = JSON.parse(t.slice(5).trim());
          if (ev.type === "TOOL_CALL_RESULT") {
            toolResults.push({ toolName: ev.toolName, result: ev.result });
          } else if (ev.type === "TEXT_MESSAGE_CONTENT") {
            prose += ev.delta || "";
          }
        } catch {}
      }
    }
  }
  return { toolResults, prose };
}

async function main() {
  console.log("=== LIVE AGENT CAPABILITY VERIFICATION (POST /api/coding/live/agent) ===\n");
  const cookie = await mintCookie();
  const slug = `live-parity-${Date.now().toString().slice(-5)}`;
  const convId = `conv-live-parity-${Date.now()}`;

  const createRes = await fetch(`${BASE}/api/coding/live/workspace`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-gyra-client": "gyra-forge", Cookie: cookie },
    body: JSON.stringify({
      action: "create_project",
      name: slug,
      template: "api_service",
      conversationId: convId,
    }),
  });
  assert.equal(createRes.status, 200);

  try {
    console.log("  -> Turn A: Daemon lifecycle (start_daemon -> read_daemon_logs -> stop_daemon)...");
    const tA = await runAgentTurn({
      cookie,
      project: slug,
      conversationId: convId,
      prompt: `On project "${slug}", call start_daemon({ name: "heartbeat", command: "node -e \\"console.log('HB_OK'); setInterval(()=>{}, 500);\\"" }), then call read_daemon_logs({ daemon_id: "<daemon id returned>" }), and immediately call stop_daemon({ daemon_id: "<daemon id returned>" }).`,
    });
    console.log("     Tools invoked in Turn A:", tA.toolResults.map((t) => `${t.toolName}(ok=${t.result?.ok !== false})`).join(", "));

    console.log("  -> Turn B: Visual QA (browser_screenshot) & MCP discovery (mcp_tools)...");
    const tB = await runAgentTurn({
      cookie,
      project: slug,
      conversationId: convId,
      prompt: `On project "${slug}", execute exactly two tool calls: 1) call mcp_tools({ action: "list" }) and 2) call browser_screenshot({ url: "http://127.0.0.1:4100/" }).`,
    });
    console.log("     Tools invoked in Turn B:", tB.toolResults.map((t) => `${t.toolName}(ok=${t.result?.ok !== false})`).join(", "));

    console.log("  -> Turn C: Isolated subagent delegation (spawn_subagent)...");
    const tC = await runAgentTurn({
      cookie,
      project: slug,
      conversationId: convId,
      prompt: `On project "${slug}", call spawn_subagent({ mode: "explore", task: "Read package.json and report the project name and scripts in 1 sentence.", target_files: ["package.json"] }) and report its summary.`,
    });
    console.log("     Tools invoked in Turn C:", tC.toolResults.map((t) => `${t.toolName}(ok=${t.result?.ok !== false})`).join(", "));

    const evalRes = await fetch(`${BASE}/api/coding/live/eval?project=gyra-starter`, {
      headers: { Cookie: cookie, "x-gyra-client": "gyra-forge" },
    });
    const evalData = await evalRes.json();
    console.log("\n=== EVAL LAB COVERAGE SUMMARY ===");
    console.log(JSON.stringify(evalData.summaryMetrics, null, 2));
    const nonVerified = evalData.aggregatedCoverage.filter((c) => c.result !== "verified");
    if (nonVerified.length > 0) {
      console.error(
        "Non-verified tools:",
        nonVerified.map((u) => `${u.capability} (${u.result})`).join(", "),
      );
      process.exitCode = 1;
    } else {
      console.log(
        `ALL ${evalData.summaryMetrics.verifiedCapabilitiesCount}/${evalData.summaryMetrics.availableCapabilitiesCount} CAPABILITIES VERIFIED!`,
      );
    }
  } finally {
    fs.rmSync(`/srv/workspaces/${slug}`, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("Live verification failed:", err);
  process.exit(1);
});
