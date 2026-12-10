import assert from "node:assert/strict";
import {
  createRemarkSmartLinksPlugin,
  detectCodeLanguage,
  extractUrlsFromText,
  extractWorkspaceFilesFromText,
  normalizeStreamingMarkdown,
  requiresLiveFactOrVersionVerification,
  resolveWorkspaceFileToken,
  sanitizeLinkHref,
  stripTrailingUrlPunctuation,
} from "@/app/lib/coding/messageFormatting";
import {
  applyAgUiEventToRun,
  createPendingLiveAgentRun,
} from "@/app/design-lab/data/liveWorkspaceAdapter";
import { guardCodingRoute, isMainProjectLoginEnforced } from "@/app/lib/coding/authGuard";
import {
  VPS_WORKSPACES_ROOT,
  assignProjectOwner,
  canUserAccessProject,
  createVpsProjectOnDisk,
  getUserDefaultProjectSlug,
  resolveProjectRoot,
} from "@/app/lib/coding/vpsFs";
import fs from "node:fs";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log("=== Gyra Coding UX & Agent Verification Unit/Integration Tests ===");

test("stripTrailingUrlPunctuation strips trailing ). , ; : ! ? while preserving balanced Wikipedia parens", () => {
  assert.deepEqual(
    stripTrailingUrlPunctuation("https://core.telegram.org/bots/api)."),
    { cleanUrl: "https://core.telegram.org/bots/api", trailing: ")." },
  );
  assert.deepEqual(
    stripTrailingUrlPunctuation("https://www.npmjs.com/package/telegraf,"),
    { cleanUrl: "https://www.npmjs.com/package/telegraf", trailing: "," },
  );
  assert.deepEqual(
    stripTrailingUrlPunctuation("https://en.wikipedia.org/wiki/React_(software)"),
    { cleanUrl: "https://en.wikipedia.org/wiki/React_(software)", trailing: "" },
  );
  assert.deepEqual(
    stripTrailingUrlPunctuation("https://en.wikipedia.org/wiki/React_(software))."),
    { cleanUrl: "https://en.wikipedia.org/wiki/React_(software)", trailing: ")." },
  );
});

test("sanitizeLinkHref allows http/https/mailto/local-preview/gyra-file and blocks javascript/data/vbscript XSS", () => {
  assert.equal(sanitizeLinkHref("javascript:alert(1)"), null);
  assert.equal(sanitizeLinkHref("  JaVaScRiPt:alert(document.cookie) "), null);
  assert.equal(sanitizeLinkHref("java\tscript:alert(1)"), null);
  assert.equal(sanitizeLinkHref("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizeLinkHref("vbscript:msgbox(1)"), null);

  const ext = sanitizeLinkHref("https://core.telegram.org/bots/api");
  assert.equal(ext?.kind, "external");
  assert.equal(ext?.safeHref, "https://core.telegram.org/bots/api");

  const mail = sanitizeLinkHref("mailto:support@gyra.ng");
  assert.equal(mail?.kind, "mailto");

  const localProxy = sanitizeLinkHref("/api/coding/preview-proxy/my-app/");
  assert.equal(localProxy?.kind, "local_preview");

  const localHost = sanitizeLinkHref("http://127.0.0.1:4100/health");
  assert.equal(localHost?.kind, "local_preview");

  const wsFile = sanitizeLinkHref("gyra-file://src%2Fserver.js?line=12");
  assert.equal(wsFile?.kind, "workspace_file");
  assert.equal(wsFile?.filePath, "src/server.js");
  assert.equal(wsFile?.fileLine, 12);
});

test("normalizeStreamingMarkdown stabilizes unclosed ``` fences mid-stream without corrupting closed fences", () => {
  const partialHeader = "Here is code:\n```python";
  const normHeader = normalizeStreamingMarkdown(partialHeader, true);
  assert.ok(normHeader.endsWith("\n\n```"), "Partial fence header gets clean closing fence");

  const midCode = "Update:\n```js\nconst x = 1;\nconsole.log(x);";
  const normMid = normalizeStreamingMarkdown(midCode, true);
  assert.equal(normMid, `${midCode}\n\`\`\``);

  const closed = "Done:\n```bash\nnpm test\n```\nAll green.";
  assert.equal(normalizeStreamingMarkdown(closed, false), closed);
});

test("detectCodeLanguage detects explicit tags and untagged code heuristics cleanly", () => {
  assert.equal(detectCodeLanguage("javascript", "").badge, "js");
  assert.equal(detectCodeLanguage("sh", "").badge, "bash");
  assert.equal(detectCodeLanguage("", '{"name":"gyra","ok":true}').badge, "json");
  assert.equal(detectCodeLanguage("", "#!/bin/bash\nnpm install").badge, "bash");
  assert.equal(detectCodeLanguage("", "def handler(ctx):\n    return True").badge, "python");
  assert.equal(detectCodeLanguage("", "<!DOCTYPE html><html></html>").badge, "html");
  assert.equal(detectCodeLanguage("", "plain notes").badge, "text");
});

test("resolveWorkspaceFileToken & remarkSmartLinks resolve existing workspace paths and ignore framework nouns", () => {
  const known = new Set(["package.json", "src/server.js", "app/page.tsx"]);
  assert.deepEqual(resolveWorkspaceFileToken("src/server.js:12", known, "bot-app"), {
    path: "src/server.js",
    line: 12,
    col: undefined,
    display: "src/server.js:12",
  });
  assert.deepEqual(
    resolveWorkspaceFileToken("/workspace/bot-app/app/page.tsx#L25-L40", known, "bot-app"),
    {
      path: "app/page.tsx",
      line: 25,
      col: undefined,
      display: "/workspace/bot-app/app/page.tsx#L25-L40",
    },
  );
  assert.equal(resolveWorkspaceFileToken("Node.js", known, "bot-app"), null);
  assert.equal(resolveWorkspaceFileToken("Next.js", known, "bot-app"), null);
  assert.equal(resolveWorkspaceFileToken("nonexistent/file.js:9", known, "bot-app"), null);

  const tree = {
    type: "root",
    children: [
      {
        type: "paragraph",
        children: [
          {
            type: "link",
            url: "https://core.telegram.org/bots/api).",
            children: [{ type: "text", value: "https://core.telegram.org/bots/api)." }],
          },
          {
            type: "text",
            value: " Check src/server.js:12 and https://npmjs.com/package/telegraf, built on Node.js.",
          },
        ],
      },
    ],
  };
  const plugin = createRemarkSmartLinksPlugin({ knownFiles: known, projectSlug: "bot-app" });
  plugin()(tree);
  const pChildren = tree.children[0].children as Array<{ type: string; url?: string; value?: string }>;
  const links = pChildren.filter((n) => n.type === "link");
  assert.equal(links.length, 3);
  assert.equal(links[0].url, "https://core.telegram.org/bots/api");
  assert.equal(links[1].url, "gyra-file://src%2Fserver.js?line=12");
  assert.equal(links[2].url, "https://npmjs.com/package/telegraf");

  assert.equal(extractUrlsFromText("Visit https://gyra.ng/docs).")[0], "https://gyra.ng/docs");
  assert.equal(extractWorkspaceFilesFromText("Error at src/server.js:12", known)[0]?.path, "src/server.js");
});

test("requiresLiveFactOrVersionVerification triggers on version questions and user pushback ('But it's on 10.5')", () => {
  assert.equal(requiresLiveFactOrVersionVerification("But it's on 10.5"), true);
  assert.equal(requiresLiveFactOrVersionVerification("but its on 9.2 now"), true);
  assert.equal(requiresLiveFactOrVersionVerification("What is the latest Telegram Bot API version?"), true);
  assert.equal(requiresLiveFactOrVersionVerification("Check the React 19.2 changelog"), true);
  assert.equal(requiresLiveFactOrVersionVerification("Are you sure? Look it up in the official docs"), true);
  assert.equal(requiresLiveFactOrVersionVerification("hey there!"), false);
  assert.equal(requiresLiveFactOrVersionVerification("Explain how JavaScript closures work"), false);
});

test("applyAgUiEventToRun creates interactive URL preview cards for manage_preview, web_search, crawl_url, expose_tunnel, deploy_project, browser_navigate", () => {
  let run = createPendingLiveAgentRun({
    id: "run-test",
    prompt: "Verify tools",
    mode: "build",
    modelLabel: "Gyra Max",
  });

  const emitTool = (id: string, toolName: string, result: Record<string, unknown>) => {
    run = applyAgUiEventToRun(
      run,
      { type: "TOOL_CALL_START", toolCallId: id, toolName, args: {} },
      "demo-app",
    );
    run = applyAgUiEventToRun(
      run,
      { type: "TOOL_CALL_RESULT", toolCallId: id, toolName, result },
      "demo-app",
    );
  };

  emitTool("tc-1", "manage_preview", {
    slug: "demo-app",
    running: true,
    port: 4105,
    httpStatus: 200,
    proxyPath: "/api/coding/preview-proxy/demo-app/",
  });
  emitTool("tc-2", "web_search", {
    ok: true,
    query: "telegram bot api latest version",
    npmLatest: "4.16.3",
    results: [
      {
        title: "Bot API Changelog",
        url: "https://core.telegram.org/bots/api-changelog",
        sourceType: "docs",
      },
    ],
  });
  emitTool("tc-3", "crawl_url", {
    url: "https://core.telegram.org/bots/api",
    domain: "core.telegram.org",
    pagesCount: 1,
    cleanTokens: 1200,
    tokenReductionPct: 82,
    savedFilePath: "docs/telegram-api.md",
  });
  emitTool("tc-4", "expose_tunnel", {
    ok: true,
    port: 4105,
    publicUrl: "https://demo-gyra.trycloudflare.com",
  });
  emitTool("tc-5", "deploy_project", {
    ok: true,
    provider: "vercel",
    mode: "live",
    deploymentUrl: "https://demo-app.vercel.app",
    bundlePath: "Dockerfile",
  });
  emitTool("tc-6", "browser_navigate", {
    url: "http://127.0.0.1:4105/",
    title: "Demo App",
    consoleErrors: 0,
  });

  const kinds = (run.inlinePreviews ?? []).map((p) =>
    p.kind === "url_result" ? `${p.kind}:${p.toolName}` : p.kind,
  );
  assert.ok(kinds.includes("deploy"), "manage_preview produced live preview card");
  assert.ok(kinds.includes("url_result:web_search"), "web_search produced URL sources card");
  assert.ok(kinds.includes("crawler"), "crawl_url produced crawler card");
  assert.ok(kinds.includes("url_result:expose_tunnel"), "expose_tunnel produced tunnel URL card");
  assert.ok(kinds.includes("url_result:deploy_project"), "deploy_project produced deployment URL card");
  assert.ok(kinds.includes("browser"), "browser_navigate produced browser card");
});

await (async () => {
  assert.ok(fs.existsSync(VPS_WORKSPACES_ROOT), "VPS_WORKSPACES_ROOT should exist and be writable");

  // Main-project login gate enforcement when bridged from gyra.ng (or when Supabase is configured)
  const unauthBridgedReq = new Request("https://gyra.ng/api/coding/live/workspace", {
    method: "GET",
    headers: {
      "x-gyra-client": "gyra-forge",
      "x-gyra-supabase-url": "https://abcdefghijklm.supabase.co",
      "x-gyra-supabase-anon": "public-anon-token",
    },
  });
  assert.equal(isMainProjectLoginEnforced(unauthBridgedReq), true);
  const guardRes = await guardCodingRoute(unauthBridgedReq, { bucket: "test-auth" });
  assert.equal(guardRes.ok, false, "Unauthenticated request must be blocked when main login is enforced");
  if (!guardRes.ok) {
    assert.equal(guardRes.response.status, 401);
    const errJson = (await guardRes.response.json()) as { code?: string };
    assert.equal(errJson.code, "login_required");
  }
  passed += 1;
  console.log("  [PASS] Main-project Supabase login gate blocks unauthenticated requests with 401 login_required");

  // Per-user workspace isolation check
  const userA = "user-alpha-11112222";
  const userB = "user-bravo-33334444";
  const slugA = getUserDefaultProjectSlug(userA);
  createVpsProjectOnDisk(slugA);
  assignProjectOwner(slugA, userA);
  assert.equal(canUserAccessProject(userA, slugA), true);
  assert.equal(canUserAccessProject(userB, slugA), false, "User B must not access User A workspace");
  fs.rmSync(resolveProjectRoot(slugA), { recursive: true, force: true });
  passed += 1;
  console.log("  [PASS] Per-user workspace ownership isolates workspaces across Gyra user accounts");

  // Chronological top-to-bottom timeline interleaving, empty-arg filtering, URL deduplication, and bottom error freezing
  let chronoRun = createPendingLiveAgentRun({
    id: "run-chrono",
    prompt: "Audit and patch server",
    mode: "build",
    modelLabel: "Gyra Max",
  });

  // 1) Thought #1
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "CUSTOM",
    name: "gyra:reasoning_delta",
    value: { delta: "Inspecting entry files before patching webhook handler." },
  });

  // 2) Back-to-back Reads merge into `Read src/a.ts, src/b.ts`
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_START",
    toolCallId: "tc-r1",
    toolName: "read_file",
    args: { path: "src/a.ts" },
  });
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_RESULT",
    toolCallId: "tc-r1",
    toolName: "read_file",
    result: { path: "src/a.ts", range: "1-40" },
  });
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_START",
    toolCallId: "tc-r2",
    toolName: "read_file",
    args: { path: "src/b.ts" },
  });
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_RESULT",
    toolCallId: "tc-r2",
    toolName: "read_file",
    result: { path: "src/b.ts", range: "1-20" },
  });

  // 3) Empty partial args on `web_search` MUST NOT emit blank `Research: ""` row until query arrives!
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_START",
    toolCallId: "tc-ws-empty",
    toolName: "web_search",
    args: {},
  });
  assert.equal(
    (chronoRun.timelineItems ?? []).some((i) => i.kind === "tool" && i.id === "tc-ws-empty"),
    false,
    "Empty partial web_search args must not render a blank noise row",
  );
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_ARGS",
    toolCallId: "tc-ws-empty",
    delta: '{"query":"telegram bot api 9.0"}',
  });
  assert.equal(
    (chronoRun.timelineItems ?? []).some(
      (i) => i.kind === "tool" && i.id === "tc-ws-empty" && i.target === "telegram bot api 9.0",
    ),
    true,
    "Once query arrives in TOOL_CALL_ARGS, Research row materializes with clean query",
  );
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_RESULT",
    toolCallId: "tc-ws-empty",
    toolName: "web_search",
    result: {
      ok: true,
      query: "telegram bot api 9.0",
      results: [
        { title: "Bot API", url: "https://core.telegram.org/bots/api" },
        { title: "Bot API Dup", url: "https://core.telegram.org/bots/api/" },
      ],
    },
  });
  const wsItem = (chronoRun.timelineItems ?? []).find((i) => i.id === "tc-ws-empty");
  assert.ok(wsItem && wsItem.kind === "tool" && wsItem.inlineArtifact?.kind === "url_result");
  assert.equal(wsItem.inlineArtifact.items?.length, 1, "Duplicate source URLs must be deduplicated");

  // 4) Second Thought after tool execution appends as a NEW chronological Thought item (seq > Research)!
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "CUSTOM",
    name: "gyra:reasoning_delta",
    value: { delta: "Now patching src/server.ts with verified webhook handler." },
  });

  // 5) Edit with unifiedDiff attached inline
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_START",
    toolCallId: "tc-ed1",
    toolName: "edit_file",
    args: { path: "src/server.ts" },
  });
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "TOOL_CALL_RESULT",
    toolCallId: "tc-ed1",
    toolName: "edit_file",
    result: {
      ok: true,
      path: "src/server.ts",
      additions: 2,
      deletions: 1,
      diff: "@@ -1,2 +1,3 @@\n-const oldPort = 3000;\n+const port = 4100;\n+console.log(port);",
    },
  });

  // 6) Mid-run error freezes all completed rows above and appends error at the VERY BOTTOM
  chronoRun = applyAgUiEventToRun(chronoRun, {
    type: "RUN_ERROR",
    message: "503 upstream saturation",
  });

  const finalItems = chronoRun.timelineItems ?? [];
  const kindsSeq = finalItems.map((i) => (i.kind === "tool" ? `${i.kind}:${i.label}` : i.kind));
  assert.deepEqual(kindsSeq, [
    "thought",
    "tool:Read",
    "tool:Research",
    "thought",
    "tool:Edit",
    "error",
  ]);
  for (let i = 1; i < finalItems.length; i++) {
    assert.ok(finalItems[i].seq > finalItems[i - 1].seq, "Timeline seq must strictly increase top-to-bottom");
  }
  passed += 1;
  console.log("  [PASS] Strict top-to-bottom chronological timeline interleaving, empty-arg filtering, URL dedup & bottom error freeze verified");
})();

console.log(`\nALL ${passed} UNIT & ADAPTER INTEGRATION TESTS PASSED!`);
process.exit(0);
