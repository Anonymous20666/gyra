import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  buildOwnerCredentialsChecklist,
  getPublicIntegrationState,
  listAllPublicIntegrations,
  resolveIntegrationCredentials,
  revokeIntegrationConnection,
  saveIntegrationConnection,
} from "../app/lib/coding/integrationRegistry";
import {
  checkIntegrationToolPermission,
  routeIntegrationsForTask,
  runReadOnlyBatchInParallel,
} from "../app/lib/coding/toolRouter";
import {
  detectWorkspaceDependencyVersions,
  queryContext7VersionedDocs,
} from "../app/lib/coding/adapters/context7Docs";
import { runWorkspaceSecurityScan } from "../app/lib/coding/adapters/securityScanners";
import {
  inspectPageWithDevTools,
  verifyUserFlowWithPlaywright,
} from "../app/lib/coding/adapters/browserMcpBridge";
import { getSandboxInfrastructureOverview } from "../app/lib/coding/sandboxProvider";
import { resolveProjectRoot, writeWorkspaceFileOnDisk } from "../app/lib/coding/vpsFs";

async function runSuite(name: string, fn: () => Promise<void> | void) {
  const t0 = Date.now();
  try {
    await fn();
    console.log(`PASS [${Date.now() - t0}ms] ${name}`);
  } catch (err) {
    console.error(`FAIL [${Date.now() - t0}ms] ${name}:`, err);
    process.exitCode = 1;
  }
}

async function main() {
  const testSlug = `eco-verify-${Date.now()}`;
  const testRoot = resolveProjectRoot(testSlug);
  fs.mkdirSync(testRoot, { recursive: true });
  revokeIntegrationConnection("linear");

  try {
    // 1. Integration Registry: catalog completeness, AES-256-GCM save/read/revoke, Owner Credentials Checklist
    await runSuite("1. Integration Registry & Encrypted Credentials Lifecycle", () => {
      const all = listAllPublicIntegrations(testSlug);
      assert.ok(all.length >= 15, `Expected >= 15 integrations, got ${all.length}`);

      const ids = new Set(all.map((i) => i.spec.id));
      for (const expected of [
        "github",
        "gitlab",
        "bitbucket",
        "playwright_mcp",
        "chrome_devtools_mcp",
        "context7",
        "serena",
        "sentry",
        "figma",
        "supabase",
        "neon",
        "vercel",
        "cloudflare",
        "linear",
        "security_scanners",
      ]) {
        assert.ok(ids.has(expected), `Missing provider ${expected}`);
      }

      // Local tools must honestly report ready_local (zero fake connected claims on unconnected cloud providers)
      const securityState = getPublicIntegrationState("security_scanners", testSlug)!;
      assert.equal(securityState.status, "ready_local");
      const linearStateBefore = getPublicIntegrationState("linear", testSlug)!;
      assert.equal(linearStateBefore.status, "not_connected");

      // Save encrypted test token -> decrypt -> revoke cleanly
      saveIntegrationConnection({
        id: "linear",
        credentials: { apiKey: "lin_api_test_verify_only_999" },
        permissionLevel: "read_only",
      });
      const resolved = resolveIntegrationCredentials("linear");
      assert.equal(resolved.apiKey, "lin_api_test_verify_only_999");

      // Verify on-disk storage is encrypted (plaintext never written)
      const encPath = path.join(path.dirname(resolveProjectRoot(testSlug)), ".gyra-integrations", "registry.enc.json");
      const rawDisk = fs.readFileSync(encPath, "utf8");
      assert.ok(!rawDisk.includes("lin_api_test_verify_only_999"), "Plaintext credential leaked to disk!");
      assert.ok(rawDisk.includes("int:v1:"), "Missing AES-256-GCM int:v1 prefix!");

      revokeIntegrationConnection("linear");
      const resolvedAfter = resolveIntegrationCredentials("linear");
      assert.equal(resolvedAfter.apiKey, undefined);

      // Owner credentials checklist completeness
      const checklist = buildOwnerCredentialsChecklist();
      assert.ok(checklist.length >= 12, `Expected >= 12 credential entries, got ${checklist.length}`);
      assert.ok(checklist.some((c) => c.envVar === "GYRA_VAULT_MASTER_KEY"));
      assert.ok(checklist.some((c) => c.envVar === "E2B_API_KEY"));
      assert.ok(checklist.some((c) => c.envVar === "DAYTONA_API_KEY & DAYTONA_API_URL"));
    });

    // 2. Intelligent Tool Router & Permission Guardrails
    await runSuite("2. Intelligent Tool Router, Permission Guardrails & Parallel Reads", async () => {
      const uiRoute = routeIntegrationsForTask({
        prompt: "Inspect console errors, check mobile responsive overflow in Chrome DevTools, and test the login button with Playwright",
        projectSlug: testSlug,
        framework: "Next.js",
        dependencies: ["next", "react"],
      });
      const selectedIds = uiRoute.selectedIntegrations.map((s) => s.id);
      assert.ok(selectedIds.includes("chrome_devtools_mcp"), "Expected chrome_devtools_mcp routed");
      assert.ok(selectedIds.includes("playwright_mcp"), "Expected playwright_mcp routed");
      assert.ok(selectedIds.length <= 5, "Router should cap active tools to avoid model flooding");

      // Unconnected provider explicitly asked for -> flagged in recommendedUnconnected (not faked as connected)
      const sentryRoute = routeIntegrationsForTask({
        prompt: "Check Sentry production stacktrace errors and create a Linear ticket",
        projectSlug: testSlug,
      });
      const unconnIds = sentryRoute.recommendedUnconnected.map((u) => u.id);
      assert.ok(unconnIds.includes("sentry"), "Expected unconnected sentry flagged honestly");
      assert.ok(unconnIds.includes("linear"), "Expected unconnected linear flagged honestly");

      // Permission check enforcement
      try {
        saveIntegrationConnection({
          id: "linear",
          credentials: { apiKey: "lin_test_perm_check" },
          permissionLevel: "read_only",
        });
        const blockedWrite = checkIntegrationToolPermission("linear", "linear_create_issue", true);
        assert.equal(blockedWrite.allowed, false);

        saveIntegrationConnection({
          id: "linear",
          permissionLevel: "ask_before_write",
          enabledToolsets: ["issues", "issues_write"],
        });
        const approvalWrite = checkIntegrationToolPermission("linear", "linear_create_issue", true);
        assert.equal(approvalWrite.allowed, true);
        assert.equal(approvalWrite.requiresApproval, true);
      } finally {
        revokeIntegrationConnection("linear");
      }

      // Parallel read-only batch execution
      const batch = await runReadOnlyBatchInParallel([
        { id: "a", run: async () => 10 },
        { id: "b", run: async () => 20 },
        { id: "c", run: async () => { throw new Error("expected partial err"); } },
      ]);
      assert.equal(batch[0].ok, true);
      assert.equal(batch[0].value, 10);
      assert.equal(batch[1].value, 20);
      assert.equal(batch[2].ok, false);
    });

    // 3. Context7 Dependency Version Detection & Live Docs Retrieval
    await runSuite("3. Context7 Version-Aware Documentation Retrieval", async () => {
      writeWorkspaceFileOnDisk(
        testSlug,
        "package.json",
        JSON.stringify(
          {
            name: testSlug,
            dependencies: {
              next: "^16.1.0",
              react: "^19.0.0",
            },
          },
          null,
          2,
        ),
      );
      const deps = detectWorkspaceDependencyVersions(testSlug);
      assert.equal(deps.find((d) => d.name === "next")?.version, "16.1.0");
      assert.equal(deps.find((d) => d.name === "react")?.version, "19.0.0");

      const docs = await queryContext7VersionedDocs({
        slug: testSlug,
        library: "nextjs",
        topic: "App Router route handlers",
      });
      assert.equal(docs.detectedVersion, "16.1.0");
      assert.equal(docs.ok, true);
      assert.ok(docs.content.length > 60, "Expected non-empty live documentation content");
    });

    // 4. Layered Security Scanners (Real Gitleaks CLI + Built-in SAST/Secrets)
    await runSuite("4. Real Gitleaks + Built-in SAST Security Scanner", async () => {
      const syntheticPat = "ghp_" + "9xK2mP7qR4tV8wY1zB3cF6hJ0nL5sU2vW4yZ";
      writeWorkspaceFileOnDisk(
        testSlug,
        "src/unsafe.js",
        `const token = "${syntheticPat}";\nexport function run(x) { return eval(x); }\n`,
      );
      const scan = await runWorkspaceSecurityScan(testSlug);
      assert.ok(scan.scannersRan.includes("gitleaks"), `Expected gitleaks in scannersRan, got ${scan.scannersRan.join(",")}`);
      assert.ok(scan.scannersRan.includes("gyra_sast"));
      assert.ok(scan.findings.some((f) => f.ruleId === "js.security.no-eval"), "Expected eval() SAST finding");
      assert.ok(
        scan.findings.some((f) => f.scanner === "gitleaks"),
        `Expected real Gitleaks CLI to catch synthetic PAT; findings=${JSON.stringify(scan.findings)}`,
      );
      assert.ok(
        scan.findings.some((f) => f.scanner === "gyra_secrets"),
        "Expected built-in Gyra secret scanner to also catch synthetic PAT",
      );
    });

    // 5. Real Chrome DevTools & Playwright E2E Flow Verification
    await runSuite("5. Real Chrome DevTools Inspection & Playwright E2E Flow", async () => {
      const server = http.createServer((req, res) => {
        if (req.url === "/api/fail") {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "boom" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<!doctype html>
          <html><head><title>Gyra Eco Test</title></head>
          <body>
            <main>
              <h1>Ecosystem Verification</h1>
              <input id="name" placeholder="Name" />
              <button id="go" onclick="document.getElementById('out').textContent='Hello ' + document.getElementById('name').value">Submit</button>
              <div id="out"></div>
            </main>
            <script>fetch('/api/fail');</script>
          </body></html>`);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        const inspect = await inspectPageWithDevTools({
          slug: testSlug,
          url: baseUrl,
          viewport: { width: 390, height: 844 },
        });
        assert.equal(inspect.ok, true);
        assert.equal(inspect.title, "Gyra Eco Test");
        assert.equal(inspect.horizontalOverflowPx, 0);
        assert.ok(
          inspect.failedRequests.some((r) => r.status === 500 && r.url.includes("/api/fail")),
          "Expected DevTools bridge to capture failed 500 fetch request",
        );

        const flow = await verifyUserFlowWithPlaywright({
          slug: testSlug,
          url: baseUrl,
          steps: [
            { action: "fill", selector: "#name", value: "Gyra" },
            { action: "click", selector: "#go" },
            { action: "wait_for_text", text: "Hello Gyra" },
          ],
        });
        assert.equal(flow.ok, true);
        assert.equal(flow.stepsExecuted.length, 3);
        assert.ok(flow.stepsExecuted.every((s) => s.ok));
      } finally {
        server.close();
      }
    });

    // 6. Unified Sandbox Provider Overview
    await runSuite("6. Unified Sandbox Infrastructure Overview", () => {
      const overview = getSandboxInfrastructureOverview();
      assert.equal(overview.length, 3);
      const local = overview.find((o) => o.id === "local_vps");
      assert.ok(local?.configured && local?.active, "Local VPS must be configured and active by default");
      const e2b = overview.find((o) => o.id === "e2b");
      const daytona = overview.find((o) => o.id === "daytona");
      assert.ok(e2b && daytona);
    });
  } finally {
    revokeIntegrationConnection("linear");
    fs.rmSync(testRoot, { recursive: true, force: true });
  }

  if (process.exitCode && process.exitCode !== 0) {
    console.error("\nUniversal Ecosystem verification FAILED.");
  } else {
    console.log("\nALL 6 UNIVERSAL ECOSYSTEM SUITES PASSED!");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
