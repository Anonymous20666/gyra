import type { DemoMeta } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_9_META: DemoMeta = {
  id: "demo9",
  number: 9,
  title: "Live Terminal, Diagnostics & Take Over IDE Mode",
  shortTitle: "Terminal & Take Over IDE",
  subtitle: "Clickable TypeScript diagnostic links + Human Take Over in CodeMirror & Shell",
  prompt: "Run pnpm typecheck && pnpm test and diagnose billing failures",
  badge: "Pro",
  styleReference: "Devin Interactive IDE",
  iconName: "Terminal",
  defaultTab: "terminal",
};

const BILLING_CODE = `export interface Invoice {
  id: string;
  amountCents: number;
  customer?: {
    id: string;
    email: string;
  };
}

export function formatInvoiceReceipt(invoice: Invoice): string {
  const dollars = (invoice.amountCents / 100).toFixed(2);
  // Click Take Over above, change invoice.customer.email -> invoice.customer?.email ?? "billing@acme.io"
  // Then run \`pnpm test\` in the Terminal tab to watch tests turn green!
  const recipient = invoice.customer.email;
  return \`Receipt #\${invoice.id}: $\${dollars} sent to \${recipient}\`;
}`;

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo9(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("terminal", ["terminal", "code", "diff", "preview"]);

  store.upsertFile({
    path: "src/api/billing.ts",
    language: "ts",
    content: BILLING_CODE,
    activeLine: 14,
  });
  store.upsertFile({
    path: "src/api/billing.test.ts",
    language: "ts",
    content: `import { describe, expect, it } from "vitest";
import { formatInvoiceReceipt } from "./billing";

describe("formatInvoiceReceipt", () => {
  it("handles missing customer metadata without throwing", () => {
    const out = formatInvoiceReceipt({ id: "inv_42", amountCents: 4900 });
    expect(out).toContain("$49.00");
  });
});`,
  });
  store.setActiveFilePath("src/api/billing.ts");

  store.pushMessage({
    id: "d9-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d9-tag", kind: "slash", label: "/takeover" }],
    text: DEMO_9_META.prompt,
  });

  const msgId = "d9-assistant";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "",
    isStreaming: true,
    worked: {
      id: "d9-wk",
      durationSec: 6,
      isRunning: true,
      stepsCompleted: 1,
      stepsTotal: 2,
      subGroups: [
        {
          id: "d9-sg1",
          summary: "Explored files, ran typecheck and tests",
          defaultExpanded: true,
          items: [
            { id: "d9-f1", kind: "file_read", label: "billing.ts", filePath: "src/api/billing.ts" },
            {
              id: "d9-cmd",
              kind: "error",
              label: "Ran pnpm typecheck && pnpm test (1 failure)",
              command: "pnpm typecheck && pnpm test",
              output:
                "error TS18048: 'invoice.customer' is possibly 'undefined' (src/api/billing.ts:14:21)\nFAIL src/api/billing.test.ts > handles missing customer metadata",
              exitCode: 1,
              status: "error",
            },
          ],
        },
      ],
    },
    blocks: [],
  });

  await orch.streamText(
    runId,
    "Running typecheck and Vitest suite in the sandbox terminal. Click the blue diagnostic link to jump straight to line 14 in CodeMirror 6, or click Take Over in the top bar to edit the code and run real terminal commands yourself.",
    (acc) => {
      useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, text: acc }));
    },
    { baseTokPerSec: 120 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, isStreaming: false }));

  const lines: Array<{
    text: string;
    kind: "cmd" | "info" | "success" | "warn" | "error" | "dim";
    wait: number;
    link?: { file: string; line: number; col: number };
  }> = [
    { text: "$ pnpm typecheck && pnpm test", kind: "cmd", wait: 180 },
    { text: "> gyra-billing@2.1.0 typecheck", kind: "dim", wait: 300 },
    { text: "tsc --noEmit", kind: "info", wait: 420 },
    {
      text: "error TS18048: 'invoice.customer' is possibly 'undefined'.",
      kind: "error",
      wait: 380,
      link: { file: "src/api/billing.ts", line: 14, col: 21 },
    },
    { text: "> vitest run src/api/billing.test.ts", kind: "dim", wait: 350 },
    {
      text: "FAIL src/api/billing.test.ts > handles missing customer metadata",
      kind: "error",
      wait: 400,
      link: { file: "src/api/billing.ts", line: 14, col: 21 },
    },
    {
      text: "Tip: Click 'Take Over' in the top bar, fix line 14 with optional chaining, or type `help`, `ls`, `git status`, `pnpm test` below.",
      kind: "warn",
      wait: 280,
    },
  ];

  for (let i = 0; i < lines.length; i += 1) {
    await orch.sleep(runId, lines[i].wait);
    if (orch.isCancelled(runId)) return;
    useCodingStore.getState().appendTerminalLine({
      id: `d9-t-${i}`,
      text: lines[i].text,
      kind: lines[i].kind,
      timestamp: clock(),
      link: lines[i].link,
    });
  }

  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    worked: m.worked ? { ...m.worked, isRunning: false, stepsCompleted: 2 } : undefined,
  }));

  orch.captureFrame("Diagnostics Captured — Ready for Human Take Over");
  orch.complete(runId);
}
