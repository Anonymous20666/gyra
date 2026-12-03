import type { DemoMeta, GenerativeFormBlock, McpToolCardBlock } from "@/src/lib/demoTypes";
import { computeDiffStats, useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_10_META: DemoMeta = {
  id: "demo10",
  number: 10,
  title: "Live MCP Integrations & Generative Config Form",
  shortTitle: "MCP Tools & Gen-UI Form",
  subtitle: "Linear, Neon Postgres, GitHub & Vercel MCP cards + validated inline deploy form",
  prompt: "Triage Linear bug LIN-402, inspect Neon Postgres logs, and deploy fix to Vercel",
  badge: "Flagship",
  styleReference: "Manus MCP + Gen-UI",
  iconName: "Plug",
  defaultTab: "preview",
};

const WEBHOOK_FIX_CODE = `import Stripe from "stripe";
import { neon } from "@neondatabase/serverless";

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("Missing signature", { status: 400 });

  const rawBody = await req.text();
  const event = Stripe.webhooks.constructEvent(
    rawBody,
    sig,
    process.env.STRIPE_WEBHOOK_SECRET!,
  );

  // LIN-402 fix: release connection immediately via pooled Neon HTTP driver
  const sql = neon(process.env.DATABASE_URL!);
  await sql\`INSERT INTO stripe_events (id, type) VALUES (\${event.id}, \${event.type}) ON CONFLICT DO NOTHING\`;
  return Response.json({ received: true, id: event.id });
}`;

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo10(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("preview", ["preview", "code", "terminal", "diff"]);
  store.setPreview("mcp_deploy_app", 1, {
    environment: "production",
    region: "iad1",
    url: "https://billing-fix-lin402.gyra.app",
  });

  store.pushMessage({
    id: "d10-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d10-tag-mcp", kind: "slash", label: "/mcp" }],
    text: DEMO_10_META.prompt,
  });

  const msgId = "d10-assistant";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "Triaging Linear `LIN-402` and correlating Neon Postgres pool saturation logs over the last 15 minutes.",
    worked: {
      id: "d10-wk",
      durationSec: 5,
      isRunning: true,
      stepsCompleted: 1,
      stepsTotal: 4,
      subGroups: [
        {
          id: "d10-sg1",
          summary: "Queried Linear & Neon MCP, patched webhook route",
          items: [
            { id: "d10-f1", kind: "file_edit", label: "route.ts", filePath: "src/app/api/webhooks/stripe/route.ts", additions: computeDiffStats(undefined, WEBHOOK_FIX_CODE).additions, deletions: 0 },
          ],
        },
      ],
    },
    blocks: [],
  });

  // 1. Linear MCP
  const linearCard: McpToolCardBlock = {
    id: "mcp-linear",
    type: "mcp_tool_card",
    provider: "linear",
    action: "issues.get(LIN-402)",
    status: "running",
    latencyMs: 128,
    inputJson: { issueId: "LIN-402", includeComments: true },
    outputJson: {
      id: "LIN-402",
      title: "Stripe webhook 504 timeouts under burst invoice traffic",
      priority: "Urgent",
      assignee: "gyra-bot",
      labels: ["billing", "postgres", "prod-incident"],
    },
  };
  useCodingStore.getState().upsertBlock(msgId, linearCard);
  await orch.sleep(runId, 480);
  if (orch.isCancelled(runId)) return;
  useCodingStore.getState().updateBlock<McpToolCardBlock>(msgId, "mcp-linear", (b) => ({
    ...b,
    status: "done",
  }));

  // 2. Neon Postgres MCP
  const neonCard: McpToolCardBlock = {
    id: "mcp-neon",
    type: "mcp_tool_card",
    provider: "neon",
    action: "logs.query(project='gyra-prod', window='15m')",
    status: "running",
    latencyMs: 214,
    inputJson: { branch: "main", severity: "error", limit: 5 },
    outputJson: {
      errorCount: 37,
      rootCause: "idle-in-transaction pool exhaustion on /api/webhooks/stripe",
      activeConnections: "20/20",
      recommendation: "Switch handler to stateless Neon HTTP driver + idempotent upsert",
    },
  };
  useCodingStore.getState().upsertBlock(msgId, neonCard);
  await orch.sleep(runId, 520);
  if (orch.isCancelled(runId)) return;
  useCodingStore.getState().updateBlock<McpToolCardBlock>(msgId, "mcp-neon", (b) => ({
    ...b,
    status: "done",
  }));

  // Write fix file + GitHub MCP commit
  useCodingStore.getState().upsertFile({
    path: "src/app/api/webhooks/stripe/route.ts",
    language: "ts",
    content: WEBHOOK_FIX_CODE,
    modified: true,
    additions: 18,
  });
  useCodingStore.getState().setActiveFilePath("src/app/api/webhooks/stripe/route.ts");

  const ghCard: McpToolCardBlock = {
    id: "mcp-github",
    type: "mcp_tool_card",
    provider: "github",
    action: "commits.push(branch='fix/lin-402-neon-pool')",
    status: "running",
    latencyMs: 186,
    inputJson: {
      repo: "gyra-platform/billing",
      branch: "fix/lin-402-neon-pool",
      files: ["src/app/api/webhooks/stripe/route.ts"],
    },
    outputJson: {
      sha: "a94f2c1",
      ciStatus: "passed",
      testsPassed: 24,
    },
  };
  useCodingStore.getState().upsertBlock(msgId, ghCard);
  await orch.sleep(runId, 480);
  if (orch.isCancelled(runId)) return;
  useCodingStore.getState().updateBlock<McpToolCardBlock>(msgId, "mcp-github", (b) => ({
    ...b,
    status: "done",
  }));

  // Pause mid-stream with pre-filled Generative Config Form!
  const formBlock: GenerativeFormBlock = {
    id: "d10-deploy-form",
    type: "generative_form",
    gateId: "demo10-config-form",
    title: "Missing Vercel Deployment Configuration",
    description:
      "Detected rotated STRIPE_WEBHOOK_SECRET in target environment. Confirm or edit parameters to deploy.",
    submitted: false,
    values: {
      environment: "production",
      webhookSecret: "whsec_gyra_9f8e7d6c5b4a3210",
      region: "iad1",
      enableEdgeCache: true,
    },
  };

  useCodingStore.getState().upsertBlock(msgId, formBlock);
  useCodingStore.getState().appendTerminalLine({
    id: "d10-t1",
    text: "[mcp] Linear LIN-402 triaged · Neon root cause isolated · awaiting Vercel deploy config",
    kind: "warn",
    timestamp: clock(),
  });
  orch.captureFrame("Paused at Generative Deployment Config Form");

  const config = await orch.waitForGate<GenerativeFormBlock["values"]>(
    runId,
    "demo10-config-form",
  );
  if (orch.isCancelled(runId)) return;

  const env = config?.environment ?? "production";
  const region = config?.region ?? "iad1";
  const deployUrl = `https://billing-fix-lin402-${region}.gyra.app`;

  // 4. Vercel MCP Deploy
  const vercelCard: McpToolCardBlock = {
    id: "mcp-vercel",
    type: "mcp_tool_card",
    provider: "vercel",
    action: `deployments.create(env='${env}', region='${region}')`,
    status: "running",
    latencyMs: 640,
    inputJson: {
      project: "gyra-billing",
      environment: env,
      region,
      purgeEdgeCache: config?.enableEdgeCache ?? true,
      envVarsSynced: ["STRIPE_WEBHOOK_SECRET"],
    },
    outputJson: {
      deploymentId: "dpl_9xK2mP7q",
      url: deployUrl,
      readyState: "READY",
      edgeLatencyMs: 31,
    },
  };
  useCodingStore.getState().upsertBlock(msgId, vercelCard);
  await orch.sleep(runId, 680);
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateBlock<McpToolCardBlock>(msgId, "mcp-vercel", (b) => ({
    ...b,
    status: "done",
  }));

  useCodingStore.getState().upsertBlock(msgId, {
    id: "d10-deploy-card",
    type: "deploy_card",
    url: deployUrl,
    environment: env === "production" ? "Production" : env,
    region,
    commitSha: "a94f2c1",
    buildTimeSec: 18,
    status: "live",
  });

  useCodingStore.getState().setPreview("mcp_deploy_app", 2, {
    environment: env,
    region,
    url: deployUrl,
  });

  useCodingStore.getState().appendTerminalLine({
    id: "d10-t2",
    text: `✓ Deployed ${deployUrl} (${env} · ${region}) — Linear LIN-402 marked Done`,
    kind: "success",
    timestamp: clock(),
  });

  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    worked: {
      id: "d10-wk",
      durationSec: 18,
      isRunning: false,
      stepsCompleted: 4,
      stepsTotal: 4,
      subGroups: [
        {
          id: "d10-sg1",
          summary: "Triaged LIN-402, edited webhook route, deployed to Vercel",
          items: [
            { id: "d10-f1", kind: "file_edit", label: "route.ts", filePath: "src/app/api/webhooks/stripe/route.ts", additions: computeDiffStats(undefined, WEBHOOK_FIX_CODE).additions, deletions: 0 },
            { id: "d10-c1", kind: "command", label: `Deployed to Vercel (${env} · ${region})`, command: `vercel deploy --prod --regions=${region}`, output: `✓ Ready: ${deployUrl} (31ms edge latency)\n✓ Linear LIN-402 transitioned to Done`, exitCode: 0, status: "done" },
          ],
        },
      ],
    },
  }));

  orch.captureFrame(`Deployed LIN-402 Fix to ${env}`);
  orch.complete(runId);
}
