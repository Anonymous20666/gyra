import type { ActivityItem, ArenaVoteBlock, DemoMeta, WorkedGroup } from "@/src/lib/demoTypes";
import { EventType, gyraAgUi } from "@/src/lib/agUiProtocol";
import { computeDiffStats, useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_2_META: DemoMeta = {
  id: "demo2",
  number: 2,
  title: "Dual Comparison (Option A vs Option B)",
  shortTitle: "pricing-calculator-arena",
  subtitle: "Isolated option-a/ & option-b/ builds with live activities and preview inside each card",
  prompt: "Build an interactive 3D-style pricing calculator & checkout flow",
  badge: "Flagship",
  styleReference: "Arena Dual Mode",
  iconName: "Swords",
  defaultTab: "arena",
};

const MODEL_A_CODE = `// Option A — Tactile Perspective Pricing Calculator
import { useState } from "react";

export function PricingEngineA() {
  const [seats, setSeats] = useState(12);
  const [annual, setAnnual] = useState(true);
  const [tier, setTier] = useState<"pro" | "scale" | "enterprise">("scale");
  const [addons, setAddons] = useState({ sso: true, audit: false });

  const baseRate = tier === "pro" ? 24 : tier === "scale" ? 49 : 89;
  const subtotal = Math.round(seats * baseRate * (annual ? 0.8 : 1));
  const total = subtotal + (addons.sso ? 120 : 0) + (addons.audit ? 180 : 0);
  const yearlySavings = annual ? Math.round(seats * baseRate * 0.2 * 12) : 0;

  return (
    <section className="rounded-xl border border-white/10 bg-[#131317] p-4">
      <header className="flex items-center justify-between pb-3">
        <h2>Vinsin Cloud Seats</h2>
        <BillingToggle annual={annual} onToggle={() => setAnnual(!annual)} />
      </header>
      <TierTabs value={tier} onChange={setTier} />
      <SeatSlider value={seats} onChange={setSeats} min={2} max={100} />
      <AddonCheckboxes addons={addons} onToggle={setAddons} />
      <CheckoutBar total={total} savings={yearlySavings} />
    </section>
  );
}`;

const MODEL_B_CODE = `// Option B — Isometric Quote Estimator & Preset Stepper
import { useMemo, useState } from "react";

const SEAT_PRESETS = [10, 25, 50, 100] as const;

export function QuoteEstimatorB() {
  const [seats, setSeats] = useState(25);
  const [annual, setAnnual] = useState(true);
  const [tier, setTier] = useState<"pro" | "scale" | "enterprise">("scale");

  const unitPrice = { pro: 24, scale: 49, enterprise: 89 }[tier];
  const discountedUnit = Math.round(unitPrice * (annual ? 0.8 : 1));

  const invoiceLines = useMemo(
    () => [
      { label: \`\${seats} × \${tier.toUpperCase()}\`, amount: seats * discountedUnit },
      { label: "Enterprise Security Pack", amount: 300 },
    ],
    [seats, tier, discountedUnit],
  );

  const monthlyInvoice = invoiceLines.reduce((sum, l) => sum + l.amount, 0);

  return (
    <article className="rounded-xl border border-emerald-500/25 bg-[#101417] p-4">
      <QuoteHeader total={monthlyInvoice} annual={annual} onChange={setAnnual} />
      <SeatPresetBar options={SEAT_PRESETS} selected={seats} onSelect={setSeats} />
      <InvoiceBreakdown lines={invoiceLines} />
      <PlanSelector value={tier} onChange={setTier} />
      <StripeCheckoutCTA amount={monthlyInvoice} />
    </article>
  );
}`;

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

/**
 * Runs a full Dual Option A vs Option B generation turn inside the unified single chat.
 * Each option streams real main-chat-style WorkedActivityGroup items inside its card,
 * writes into its own isolated `option-a/` or `option-b/` folder in the VPS workspace,
 * and mounts its interactive preview inside the card's upper well as soon as it compiles.
 */
export async function runArenaDualForPrompt(
  runId: number,
  customPrompt?: string,
): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;
  const promptText = customPrompt?.trim() || DEMO_2_META.prompt;
  const turnKey = Date.now();

  store.resetWorkspace("arena", ["preview", "code", "diff", "terminal", "browser", "arena"], false);
  gyraAgUi.emit(EventType.RUN_STARTED, {
    agent: "main",
    summary: `Dual build started: ${promptText}`,
  });

  store.pushMessage({
    id: `dual-user-${turnKey}`,
    role: "user",
    timestamp: clock(),
    tags: [{ id: `tag-dual-${turnKey}`, kind: "slash", label: "Dual A/B" }],
    text: promptText,
  });

  const fileA = "option-a/src/components/PricingEngineA.tsx";
  const fileB = "option-b/src/components/QuoteEstimatorB.tsx";
  const statsA = computeDiffStats(undefined, MODEL_A_CODE);
  const statsB = computeDiffStats(undefined, MODEL_B_CODE);

  // Mount isolated option-a/ and option-b/ files right away so live code expansion & VPS Explorer stay synced
  store.upsertFile({
    path: fileA,
    language: "tsx",
    content: "",
    activeLine: 1,
    isStreaming: true,
    modified: true,
  });
  store.upsertFile({
    path: fileB,
    language: "tsx",
    content: "",
    activeLine: 1,
    isStreaming: true,
    modified: true,
  });

  const msgId = `dual-ast-${turnKey}`;
  const voteBlockId = `dual-vote-${turnKey}`;

  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "",
    blocks: [
      {
        id: `dual-cards-${turnKey}`,
        type: "inline_arena",
        title: "Option A vs Option B · Isolated Folders",
      },
      {
        id: voteBlockId,
        type: "arena_vote",
        status: "streaming",
        modelAName: "Vinsin-4.5-Max",
        modelBName: "Claude-Opus-4.1",
        eloDeltaA: "+18",
        eloDeltaB: "-18",
      },
    ],
  });

  const makeInitialWorked = (
    id: string,
    folder: string,
    filePath: string,
    items: ActivityItem[],
    isRunning: boolean,
    durationSec: number,
    stepsDone: number,
    summary: string,
  ): WorkedGroup => ({
    id,
    durationSec,
    isRunning,
    stepsCompleted: stepsDone,
    stepsTotal: 3,
    defaultExpanded: true,
    changedSummary: !isRunning
      ? {
          filesCount: 1,
          additions: folder === "option-a" ? statsA.additions : statsB.additions,
          deletions: 0,
        }
      : undefined,
    subGroups: [
      {
        id: `${id}-sg`,
        summary,
        defaultExpanded: true,
        items: items.map((it) => ({ ...it })),
      },
    ],
  });

  const itemsA: ActivityItem[] = [
    {
      id: `a-exp-${turnKey}`,
      kind: "explore",
      label: "1 read",
      subItems: [{ id: "a-pkg", label: "Checked option-a/ workspace", lineRange: ":3011" }],
    },
    {
      id: `a-file-${turnKey}`,
      kind: "file_create",
      label: "PricingEngineA.tsx",
      filePath: fileA,
      status: "running",
    },
  ];

  const itemsB: ActivityItem[] = [
    {
      id: `b-exp-${turnKey}`,
      kind: "explore",
      label: "1 read",
      subItems: [{ id: "b-pkg", label: "Checked option-b/ workspace", lineRange: ":3012" }],
    },
    {
      id: `b-file-${turnKey}`,
      kind: "file_create",
      label: "QuoteEstimatorB.tsx",
      filePath: fileB,
      status: "running",
    },
  ];

  store.setArenaState(() => ({
    votedWinner: null,
    mergedToWorkspace: false,
    sideA: {
      id: "A",
      blindLabel: "Option A",
      revealedName: "Vinsin-4.5-Max",
      elo: 1384,
      eloDelta: "+18",
      folderPrefix: "option-a",
      filePath: fileA,
      code: "",
      buildLog: "",
      activities: [],
      worked: makeInitialWorked(`wk-a-${turnKey}`, "option-a", fileA, itemsA, true, 1, 0, "Writing option-a/"),
      phase: "coding",
      tokPerSec: 94,
      ttftMs: 138,
      progress: 6,
      viewMode: "preview",
      isStreaming: true,
      previewReady: false,
    },
    sideB: {
      id: "B",
      blindLabel: "Option B",
      revealedName: "Claude-Opus-4.1",
      elo: 1366,
      eloDelta: "-18",
      folderPrefix: "option-b",
      filePath: fileB,
      code: "",
      buildLog: "",
      activities: [],
      worked: makeInitialWorked(`wk-b-${turnKey}`, "option-b", fileB, itemsB, true, 1, 0, "Writing option-b/"),
      phase: "coding",
      tokPerSec: 74,
      ttftMs: 214,
      progress: 4,
      viewMode: "preview",
      isStreaming: true,
      previewReady: false,
    },
  }));

  store.appendTerminalLine({
    id: `dual-t1-${turnKey}`,
    text: "$ vinsin dual --folders option-a,option-b --ports 3011,3012",
    kind: "cmd",
    timestamp: clock(),
  });
  orch.captureFrame("Dual Option A & Option B Coding");

  // Worker A: streams code into option-a/, mid-work thought, live compile command, then flips Option A's upper well to Live Preview!
  const workerA = (async () => {
    const startA = performance.now();
    gyraAgUi.emit(EventType.STEP_STARTED, { agent: "option-a", summary: `Writing ${fileA}` });

    await orch.streamText(
      runId,
      MODEL_A_CODE,
      (acc, _d, line) => {
        const pct = Math.min(82, Math.max(8, Math.round((acc.length / MODEL_A_CODE.length) * 82)));
        useCodingStore.getState().updateFileContent(fileA, acc, {
          activeLine: line,
          isStreaming: true,
          modified: true,
        });
        useCodingStore.getState().setArenaState((prev) =>
          prev
            ? {
                ...prev,
                sideA: {
                  ...prev.sideA,
                  code: acc,
                  progress: pct,
                  worked: makeInitialWorked(
                    `wk-a-${turnKey}`,
                    "option-a",
                    fileA,
                    itemsA,
                    true,
                    Math.max(1, Math.round((performance.now() - startA) / 1000)),
                    1,
                    "Writing option-a/src/components/PricingEngineA.tsx",
                  ),
                },
              }
            : prev,
        );
      },
      { baseTokPerSec: 96, chunkMin: 4, chunkMax: 11 },
    );
    if (orch.isCancelled(runId)) return;

    useCodingStore.getState().updateFileContent(fileA, MODEL_A_CODE, {
      isStreaming: false,
      activeLine: undefined,
    });
    itemsA[1] = { ...itemsA[1], status: "done", additions: statsA.additions, deletions: 0 };

    // Interleaved mid-work thought inside Option A's box
    itemsA.push({
      id: `a-th-${turnKey}`,
      kind: "thought",
      label: "Thought for 2 seconds",
      durationSec: 2,
      status: "done",
      thoughtText:
        "Finished `option-a/src/components/PricingEngineA.tsx` with continuous seat slider & live annual discount math. Running isolated compile check on `:3011`.",
    });

    const cmdA: ActivityItem = {
      id: `a-cmd-${turnKey}`,
      kind: "command",
      label: "Running vite build --port 3011",
      command: "cd option-a && npx tsc --noEmit && vite build --port 3011",
      output: "> tsc --noEmit\n✓ 0 errors in option-a/",
      status: "running",
    };
    itemsA.push(cmdA);

    useCodingStore.getState().setArenaState((prev) =>
      prev
        ? {
            ...prev,
            sideA: {
              ...prev.sideA,
              code: MODEL_A_CODE,
              progress: 92,
              phase: "building",
              isStreaming: false,
              worked: makeInitialWorked(
                `wk-a-${turnKey}`,
                "option-a",
                fileA,
                itemsA,
                true,
                Math.max(2, Math.round((performance.now() - startA) / 1000)),
                2,
                "Compiling option-a/ preview",
              ),
            },
          }
        : prev,
    );

    await orch.sleep(runId, 480);
    if (orch.isCancelled(runId)) return;

    cmdA.status = "done";
    cmdA.exitCode = 0;
    cmdA.label = "Ran vite build --port 3011";
    cmdA.output = "> tsc --noEmit\n✓ 0 errors in option-a/\n✓ Preview mounted at :3011";

    useCodingStore.getState().setArenaState((prev) =>
      prev
        ? {
            ...prev,
            sideA: {
              ...prev.sideA,
              progress: 100,
              phase: "ready",
              previewReady: true,
              viewMode: "preview",
              worked: makeInitialWorked(
                `wk-a-${turnKey}`,
                "option-a",
                fileA,
                itemsA,
                false,
                Math.max(3, Math.round((performance.now() - startA) / 1000) + 1),
                3,
                "Created PricingEngineA.tsx, verified preview",
              ),
            },
          }
        : prev,
    );

    gyraAgUi.emit(EventType.STEP_FINISHED, { agent: "option-a", summary: "Option A preview live" });
  })();

  // Worker B: independent pace inside option-b/
  const workerB = (async () => {
    const startB = performance.now();
    await orch.sleep(runId, 260);
    if (orch.isCancelled(runId)) return;
    gyraAgUi.emit(EventType.STEP_STARTED, { agent: "option-b", summary: `Writing ${fileB}` });

    await orch.streamText(
      runId,
      MODEL_B_CODE,
      (acc, _d, line) => {
        const pct = Math.min(82, Math.max(6, Math.round((acc.length / MODEL_B_CODE.length) * 82)));
        useCodingStore.getState().updateFileContent(fileB, acc, {
          activeLine: line,
          isStreaming: true,
          modified: true,
        });
        useCodingStore.getState().setArenaState((prev) =>
          prev
            ? {
                ...prev,
                sideB: {
                  ...prev.sideB,
                  code: acc,
                  progress: pct,
                  worked: makeInitialWorked(
                    `wk-b-${turnKey}`,
                    "option-b",
                    fileB,
                    itemsB,
                    true,
                    Math.max(1, Math.round((performance.now() - startB) / 1000)),
                    1,
                    "Writing option-b/src/components/QuoteEstimatorB.tsx",
                  ),
                },
              }
            : prev,
        );
      },
      { baseTokPerSec: 72, chunkMin: 3, chunkMax: 9 },
    );
    if (orch.isCancelled(runId)) return;

    useCodingStore.getState().updateFileContent(fileB, MODEL_B_CODE, {
      isStreaming: false,
      activeLine: undefined,
    });
    itemsB[1] = { ...itemsB[1], status: "done", additions: statsB.additions, deletions: 0 };

    itemsB.push({
      id: `b-th-${turnKey}`,
      kind: "thought",
      label: "Thought for 2 seconds",
      durationSec: 2,
      status: "done",
      thoughtText:
        "Completed `option-b/src/components/QuoteEstimatorB.tsx` with preset seat tiers and itemized invoice breakdown. Compiling isolated bundle on `:3012`.",
    });

    const cmdB: ActivityItem = {
      id: `b-cmd-${turnKey}`,
      kind: "command",
      label: "Running vite build --port 3012",
      command: "cd option-b && npx tsc --noEmit && vite build --port 3012",
      output: "> tsc --noEmit\n✓ 0 errors in option-b/",
      status: "running",
    };
    itemsB.push(cmdB);

    useCodingStore.getState().setArenaState((prev) =>
      prev
        ? {
            ...prev,
            sideB: {
              ...prev.sideB,
              code: MODEL_B_CODE,
              progress: 92,
              phase: "building",
              isStreaming: false,
              worked: makeInitialWorked(
                `wk-b-${turnKey}`,
                "option-b",
                fileB,
                itemsB,
                true,
                Math.max(2, Math.round((performance.now() - startB) / 1000)),
                2,
                "Compiling option-b/ preview",
              ),
            },
          }
        : prev,
    );

    await orch.sleep(runId, 520);
    if (orch.isCancelled(runId)) return;

    cmdB.status = "done";
    cmdB.exitCode = 0;
    cmdB.label = "Ran vite build --port 3012";
    cmdB.output = "> tsc --noEmit\n✓ 0 errors in option-b/\n✓ Preview mounted at :3012";

    useCodingStore.getState().setArenaState((prev) =>
      prev
        ? {
            ...prev,
            sideB: {
              ...prev.sideB,
              progress: 100,
              phase: "ready",
              previewReady: true,
              viewMode: "preview",
              worked: makeInitialWorked(
                `wk-b-${turnKey}`,
                "option-b",
                fileB,
                itemsB,
                false,
                Math.max(4, Math.round((performance.now() - startB) / 1000) + 1),
                3,
                "Created QuoteEstimatorB.tsx, verified preview",
              ),
            },
          }
        : prev,
    );

    gyraAgUi.emit(EventType.STEP_FINISHED, { agent: "option-b", summary: "Option B preview live" });
  })();

  await Promise.all([workerA, workerB]);
  if (orch.isCancelled(runId)) return;

  // Expose both option-a/ and option-b/ in the unified Diff tab without losing previous workspace diffs
  const existingDiffs = useCodingStore
    .getState()
    .live.diffs.filter((d) => d.path !== fileA && d.path !== fileB);
  useCodingStore.getState().setDiffs([
    {
      path: fileA,
      language: "tsx",
      status: "added",
      additions: statsA.additions,
      deletions: 0,
      scope: "last-turn",
      lines: MODEL_A_CODE.split("\n").map((content, idx) => ({
        type: "add" as const,
        newLine: idx + 1,
        content,
      })),
    },
    {
      path: fileB,
      language: "tsx",
      status: "added",
      additions: statsB.additions,
      deletions: 0,
      scope: "last-turn",
      lines: MODEL_B_CODE.split("\n").map((content, idx) => ({
        type: "add" as const,
        newLine: idx + 1,
        content,
      })),
    },
    ...existingDiffs,
  ]);

  useCodingStore.getState().updateBlock<ArenaVoteBlock>(msgId, voteBlockId, (b) => ({
    ...b,
    status: "ready",
  }));

  useCodingStore.getState().appendTerminalLine({
    id: `dual-done-${turnKey}`,
    text: "✓ Both isolated folders (option-a/, option-b/) compiled and mounted live previews.",
    kind: "success",
    timestamp: clock(),
  });

  gyraAgUi.emit(EventType.RUN_FINISHED, {
    agent: "main",
    summary: "Dual A/B ready to vote & merge",
  });
  orch.captureFrame("Option A & Option B Previews Live");
  orch.complete(runId);
}

export async function runDemo2(runId: number): Promise<void> {
  return runArenaDualForPrompt(runId, DEMO_2_META.prompt);
}
