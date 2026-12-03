import type { DemoMeta, QaVerificationBlock } from "@/src/lib/demoTypes";
import { computeDiffStats, useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_4_META: DemoMeta = {
  id: "demo4",
  number: 4,
  title: "Autonomous Live Browser & Self-Healing QA",
  shortTitle: "Autonomous Browser QA",
  subtitle: "AI cursor clicks checkout → catches 500 error → patches code → 4/4 E2E green",
  prompt: "Audit checkout flow, catch errors, and auto-fix",
  badge: "Flagship",
  styleReference: "Manus / Devin Browser",
  iconName: "Globe",
  defaultTab: "browser",
};

const BROKEN_PRICING_TS = `export interface CouponRecord {
  code: string;
  discountPercent: number;
}

const COUPONS: Record<string, CouponRecord> = {
  PRO20: { code: "PRO20", discountPercent: 20 },
};

export function applyCoupon(subtotalCents: number, rawCode: string): number {
  const normalized = rawCode.trim().toUpperCase();
  const record = COUPONS[normalized] ?? null;
  // BUG: crashes when no coupon is entered (record is null)
  const discount = Math.round(subtotalCents * (record.discountPercent / 100));
  return subtotalCents - discount;
}`;

const FIXED_PRICING_TS = `export interface CouponRecord {
  code: string;
  discountPercent: number;
}

const COUPONS: Record<string, CouponRecord> = {
  PRO20: { code: "PRO20", discountPercent: 20 },
};

export function applyCoupon(subtotalCents: number, rawCode: string): number {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) return subtotalCents;
  const record = COUPONS[normalized];
  if (!record) return subtotalCents;
  const discount = Math.round(subtotalCents * (record.discountPercent / 100));
  return Math.max(0, subtotalCents - discount);
}`;

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo4(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("browser", ["browser", "code", "diff", "terminal"]);

  store.upsertFile({
    path: "src/checkout/pricing.ts",
    language: "ts",
    content: BROKEN_PRICING_TS,
  });
  store.setActiveFilePath("src/checkout/pricing.ts");

  store.setBrowserState(() => ({
    url: "https://preview.gyra.app/checkout",
    cursor: { x: 18, y: 18, visible: true, clicking: false, label: "Booting Chromium" },
    emailValue: "",
    couponValue: "",
    quantity: 3,
    checkoutPhase: "idle",
    devToolsOpen: false,
    devToolsTab: "console",
    consoleLogs: [
      {
        id: "b-init",
        level: "info",
        message: "[Playwright] Attached headless viewport 1280x800",
        source: "qa-runner.ts:12",
        timestamp: clock(),
      },
    ],
    networkRequests: [
      { id: "n-1", method: "GET", url: "/checkout", status: 200, durationMs: 42 },
    ],
    fixedVersion: false,
  }));

  store.pushMessage({
    id: "d4-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d4-tag-qa", kind: "slash", label: "/qa" }],
    text: DEMO_4_META.prompt,
  });

  store.setLiveSteps([
    { id: "q1", title: "Walk /checkout with autonomous cursor", status: "in_progress" },
    { id: "q2", title: "Capture 500 stack trace & patch pricing.ts", status: "pending" },
    { id: "q3", title: "Re-run checkout E2E verification", status: "pending" },
  ]);

  const msgId = "d4-assistant";
  const initialQa: QaVerificationBlock = {
    id: "d4-qa-card",
    type: "qa_verification",
    title: "Checkout E2E Verification Suite",
    overallStatus: "running",
    checks: [
      { id: "c1", name: "Render checkout summary & seat counter", status: "passed", detail: "3 seats × $99 = $297.00", durationMs: 84 },
      { id: "c2", name: "Fill customer work email", status: "running", detail: "Typing qa@acme.io..." },
      { id: "c3", name: "Submit payment without promo code", status: "pending", detail: "Waiting..." },
      { id: "c4", name: "Confirm 200 OK charge & receipt", status: "pending", detail: "Waiting..." },
    ],
  };

  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "Attached headless browser to `/checkout` and walking the purchase flow without a promo code to verify error handling.",
    worked: {
      id: "d4-wk",
      durationSec: 4,
      isRunning: true,
      stepsCompleted: 1,
      stepsTotal: 4,
      subGroups: [
        {
          id: "d4-sg-audit",
          summary: "Auditing checkout flow in browser",
          items: [
            { id: "d4-b1", kind: "browser", label: "Loaded https://preview.gyra.app/checkout" },
          ],
        },
      ],
    },
    blocks: [initialQa],
  });
  orch.captureFrame("Browser Session Attached");

  // Step 1: Glide AI cursor to email input and type
  await orch.sleep(runId, 520);
  if (orch.isCancelled(runId)) return;
  useCodingStore.getState().setBrowserState((p) =>
    p ? { ...p, cursor: { x: 48, y: 31, visible: true, clicking: true, label: "Focus Work Email" } } : p,
  );
  await orch.sleep(runId, 340);
  if (orch.isCancelled(runId)) return;

  await orch.streamText(
    runId,
    "qa@acme.io",
    (acc) => {
      useCodingStore.getState().setBrowserState((p) =>
        p
          ? {
              ...p,
              emailValue: acc,
              cursor: { ...p.cursor, clicking: false, label: `Typing "${acc}"` },
            }
          : p,
      );
    },
    { baseTokPerSec: 36, chunkMin: 1, chunkMax: 2 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateBlock<QaVerificationBlock>(msgId, "d4-qa-card", (b) => ({
    ...b,
    checks: b.checks.map((c) =>
      c.id === "c2"
        ? { ...c, status: "passed", detail: "qa@acme.io accepted", durationMs: 210 }
        : c.id === "c3"
          ? { ...c, status: "running", detail: "Clicking Pay Now..." }
          : c,
    ),
  }));

  // Step 2: Move cursor to "Pay Now" and click -> triggers 500 NullReferenceError!
  await orch.sleep(runId, 480);
  if (orch.isCancelled(runId)) return;
  useCodingStore.getState().setBrowserState((p) =>
    p ? { ...p, cursor: { x: 52, y: 74, visible: true, clicking: true, label: "Click Pay Now" }, checkoutPhase: "submitting" } : p,
  );

  await orch.sleep(runId, 520);
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().setBrowserState((p) =>
    p
      ? {
          ...p,
          checkoutPhase: "error_500",
          devToolsOpen: true,
          devToolsTab: "console",
          cursor: { ...p.cursor, clicking: false, label: "Caught HTTP 500!" },
          consoleLogs: [
            ...p.consoleLogs,
            {
              id: "err-500",
              level: "error",
              message:
                "Uncaught TypeError: Cannot read properties of null (reading 'discountPercent') at applyCoupon (src/checkout/pricing.ts:14:29)",
              source: "pricing.ts:14",
              timestamp: clock(),
            },
          ],
          networkRequests: [
            ...p.networkRequests,
            {
              id: "net-500",
              method: "POST",
              url: "/api/checkout/charge",
              status: 500,
              durationMs: 218,
            },
          ],
        }
      : p,
  );

  useCodingStore.getState().updateBlock<QaVerificationBlock>(msgId, "d4-qa-card", (b) => ({
    ...b,
    overallStatus: "failed",
    checks: b.checks.map((c) =>
      c.id === "c3"
        ? { ...c, status: "failed", detail: "HTTP 500 · NullReferenceError in pricing.ts:14", durationMs: 218 }
        : c,
    ),
  }));

  useCodingStore.getState().appendTerminalLine({
    id: "d4-t-err",
    text: "ERR POST /api/checkout/charge 500 — TypeError: Cannot read properties of null (reading 'discountPercent')",
    kind: "error",
    timestamp: clock(),
    link: { file: "src/checkout/pricing.ts", line: 14, col: 29 },
  });
  orch.captureFrame("Caught 500 NullReferenceError in Checkout");

  // Step 3: Self-Heal — open Code tab, stream targeted 6-line fix!
  await orch.sleep(runId, 900);
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateBlock<QaVerificationBlock>(msgId, "d4-qa-card", (b) => ({
    ...b,
    overallStatus: "healing",
  }));
  useCodingStore.getState().setActiveTab("code");
  useCodingStore.getState().setActiveFilePath("src/checkout/pricing.ts");

  await orch.streamText(
    runId,
    FIXED_PRICING_TS,
    (acc, _delta, line) => {
      useCodingStore.getState().updateFileContent("src/checkout/pricing.ts", acc, {
        activeLine: Math.min(16, line),
        isStreaming: true,
        modified: true,
      });
    },
    { baseTokPerSec: 170, chunkMin: 10, chunkMax: 24 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateFileContent("src/checkout/pricing.ts", FIXED_PRICING_TS, {
    isStreaming: false,
    activeLine: 13,
    modified: true,
  });

  useCodingStore.getState().setDiffs([
    {
      path: "src/checkout/pricing.ts",
      language: "ts",
      status: "modified",
      additions: 4,
      deletions: 2,
      scope: "last-turn",
      lines: [
        { type: "context", oldLine: 10, newLine: 10, content: "export function applyCoupon(subtotalCents: number, rawCode: string): number {" },
        { type: "context", oldLine: 11, newLine: 11, content: "  const normalized = rawCode.trim().toUpperCase();" },
        { type: "add", newLine: 12, content: "  if (!normalized) return subtotalCents;" },
        { type: "del", oldLine: 12, content: "  const record = COUPONS[normalized] ?? null;" },
        { type: "del", oldLine: 13, content: "  const discount = Math.round(subtotalCents * (record.discountPercent / 100));" },
        { type: "add", newLine: 13, content: "  const record = COUPONS[normalized];" },
        { type: "add", newLine: 14, content: "  if (!record) return subtotalCents;" },
        { type: "add", newLine: 15, content: "  const discount = Math.round(subtotalCents * (record.discountPercent / 100));" },
        { type: "context", oldLine: 15, newLine: 16, content: "  return Math.max(0, subtotalCents - discount);" },
      ],
    },
  ]);

  useCodingStore.getState().upsertBlock(msgId, {
    id: "d4-inline-fix",
    type: "inline_diff",
    filePath: "src/checkout/pricing.ts",
    summary: "Guard null coupon lookup before reading discountPercent.",
    additions: 4,
    deletions: 2,
    lines: [
      { type: "add", lineNum: 12, content: "  if (!normalized) return subtotalCents;" },
      { type: "del", lineNum: 12, content: "  const record = COUPONS[normalized] ?? null;" },
      { type: "add", lineNum: 13, content: "  const record = COUPONS[normalized];" },
      { type: "add", lineNum: 14, content: "  if (!record) return subtotalCents;" },
    ],
  });
  orch.captureFrame("Patched src/checkout/pricing.ts");

  // Step 4: Return to browser, hot-reload, re-click Pay Now -> 200 OK & 4/4 green!
  await orch.sleep(runId, 600);
  if (orch.isCancelled(runId)) return;
  useCodingStore.getState().setActiveTab("browser");

  useCodingStore.getState().setBrowserState((p) =>
    p
      ? {
          ...p,
          fixedVersion: true,
          checkoutPhase: "submitting",
          cursor: { x: 52, y: 74, visible: true, clicking: true, label: "Re-testing Pay Now" },
          consoleLogs: [
            ...p.consoleLogs,
            {
              id: "hmr-ok",
              level: "info",
              message: "[HMR] Patched src/checkout/pricing.ts reloaded in 29ms",
              source: "vite-hmr",
              timestamp: clock(),
            },
          ],
        }
      : p,
  );

  await orch.sleep(runId, 620);
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().setBrowserState((p) =>
    p
      ? {
          ...p,
          checkoutPhase: "fixed_success",
          cursor: { x: 52, y: 66, visible: true, clicking: false, label: "4/4 E2E Passed ✓" },
          consoleLogs: [
            ...p.consoleLogs,
            {
              id: "ok-200",
              level: "success",
              message: "[Checkout] Order #GY-9042 confirmed — $297.00 charged cleanly",
              source: "checkout.ts:44",
              timestamp: clock(),
            },
          ],
          networkRequests: [
            ...p.networkRequests,
            {
              id: "net-200",
              method: "POST",
              url: "/api/checkout/charge",
              status: 200,
              durationMs: 134,
            },
          ],
        }
      : p,
  );

  useCodingStore.getState().updateBlock<QaVerificationBlock>(msgId, "d4-qa-card", (b) => ({
    ...b,
    overallStatus: "passed",
    checks: [
      { id: "c1", name: "Render checkout summary & seat counter", status: "passed", detail: "3 seats × $99 = $297.00", durationMs: 84 },
      { id: "c2", name: "Fill customer work email", status: "passed", detail: "qa@acme.io accepted", durationMs: 210 },
      { id: "c3", name: "Submit payment without promo code", status: "passed", detail: "Null coupon handled gracefully", durationMs: 134 },
      { id: "c4", name: "Confirm 200 OK charge & receipt", status: "passed", detail: "Order #GY-9042 verified", durationMs: 92 },
    ],
  }));

  useCodingStore.getState().appendTerminalLine({
    id: "d4-t-ok",
    text: "✓ E2E self-healing complete: 4/4 checks passed (0 console errors)",
    kind: "success",
    timestamp: clock(),
  });

  const pricingStats = computeDiffStats(BROKEN_PRICING_TS, FIXED_PRICING_TS);
  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    text:
      "Caught a `500 NullReferenceError` on `POST /api/checkout/charge` when promo code is empty. Guarded null coupon lookup in `pricing.ts`, hot-reloaded the checkout page, and confirmed all 4 E2E checks pass.",
    worked: {
      id: "d4-wk",
      durationSec: 18,
      isRunning: false,
      stepsCompleted: 4,
      stepsTotal: 4,
      subGroups: [
        {
          id: "d4-sg-audit",
          summary: "Audited checkout, caught HTTP 500 error",
          items: [
            { id: "d4-b1", kind: "browser", label: "Typed qa@acme.io and clicked Pay Now" },
            {
              id: "d4-err",
              kind: "error",
              label: "Caught 500 NullReferenceError in pricing.ts:14",
              command: "POST /api/checkout/charge",
              output:
                "HTTP 500 (218ms)\nTypeError: Cannot read properties of null (reading 'discountPercent')\n  at applyCoupon (src/checkout/pricing.ts:14:29)",
              exitCode: 1,
              status: "error",
            },
          ],
        },
        {
          id: "d4-sg-fix",
          summary: "Edited file, re-ran browser verification",
          items: [
            {
              id: "d4-f1",
              kind: "file_edit",
              label: "pricing.ts",
              filePath: "src/checkout/pricing.ts",
              additions: pricingStats.additions,
              deletions: pricingStats.deletions,
            },
            {
              id: "d4-ok",
              kind: "command",
              label: "Re-ran checkout E2E suite",
              command: "POST /api/checkout/charge (patched v2.4.1)",
              output: "HTTP 200 OK (134ms) — Order #GY-9042 confirmed\n4/4 E2E checks passed (0 console errors)",
              exitCode: 0,
              status: "done",
            },
          ],
        },
      ],
    },
  }));

  orch.captureFrame("Self-Healed — 4/4 E2E Checks Passed");
  orch.complete(runId);
}
