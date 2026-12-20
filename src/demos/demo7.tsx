import type { DemoMeta } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { streamThought } from "./streamThought";

export const DEMO_7_META: DemoMeta = {
  id: "demo7",
  number: 7,
  title: "Visual Click-to-Edit Design Canvas",
  shortTitle: "Click-to-Edit Canvas",
  subtitle: "Figma-style bounding boxes, pixel readouts & floating element prompt popover",
  prompt: "Launch visual click-to-edit canvas for our cloud landing page",
  badge: "Flagship",
  styleReference: "v0 / Lovable / Replit Canvas",
  iconName: "MousePointerClick",
  defaultTab: "preview",
};

const INITIAL_LANDING_CODE = `export const landingConfig = {
  heroGlass: false,
  annualBilling: false,
  tightSpacing: false,
  accentTone: "sky",
  ctaLabel: "Deploy Workspace",
  headlineText: "Cloud infrastructure built for autonomous engineering teams.",
  navbarCompact: false,
};

export default function LandingPage() {
  return (
    <main className="bg-[#0A0A0D] text-zinc-100">
      <Navbar compact={landingConfig.navbarCompact} />
      <HeroSection
        glass={landingConfig.heroGlass}
        headline={landingConfig.headlineText}
        ctaLabel={landingConfig.ctaLabel}
      />
      <PricingCard annual={landingConfig.annualBilling} />
    </main>
  );
}`;

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo7(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("preview", ["preview", "code", "diff", "terminal"]);

  store.setCanvasState(() => ({
    heroGlass: false,
    annualBilling: false,
    tightSpacing: false,
    accentTone: "sky",
    ctaLabel: "Deploy Workspace",
    headlineText: "Cloud infrastructure built for autonomous engineering teams.",
    navbarCompact: false,
  }));
  store.setPreview("design_canvas", 1);

  store.upsertFile({
    path: "src/components/LandingPage.tsx",
    language: "tsx",
    content: INITIAL_LANDING_CODE,
  });
  store.setActiveFilePath("src/components/LandingPage.tsx");

  store.pushMessage({
    id: "d7-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d7-tag", kind: "slash", label: "/canvas" }],
    text: DEMO_7_META.prompt,
  });

  const msgId = "d7-assistant";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    modelLabel: "Vinsin Visual Canvas",
    text: "",
    isStreaming: true,
    blocks: [],
  });

  await streamThought(
    runId,
    msgId,
    "Instrumenting <Navbar />, <HeroSection />, <PricingCard />, and <PrimaryCTA /> with live DOM measurement overlays so every click-to-edit prompt patches src/components/LandingPage.tsx directly.",
    "Mounting Inspector",
  );
  if (orch.isCancelled(runId)) return;

  await orch.streamText(
    runId,
    "Select Element Inspector Mode is active in the Preview pane. Hover over <Navbar />, <HeroSection />, <PricingCard />, or <PrimaryCTA /> to inspect bounding boxes & pixel dimensions, then click any component to apply quick-action chips or custom prompts in real time.",
    (acc) => {
      useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, text: acc }));
    },
    { baseTokPerSec: 125 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, isStreaming: false }));
  useCodingStore.getState().upsertBlock(msgId, {
    id: "d7-tip",
    type: "status_note",
    tone: "accent",
    text: "Try clicking <PricingCard /> → \"Add annual toggle\" or <HeroSection /> → \"Add dark glassmorphism\" to watch live diffs stream into chat and mutate the DOM.",
  });

  useCodingStore.getState().appendTerminalLine({
    id: "d7-t1",
    text: "✓ AST source-map bridge mounted — 4 JSX nodes instrumented for click-to-edit",
    kind: "success",
    timestamp: clock(),
  });

  orch.captureFrame("Visual Design Canvas Ready");
  orch.complete(runId);
}
