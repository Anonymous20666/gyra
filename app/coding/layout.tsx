import type { Metadata } from "next";
import { CopilotAgentProvider } from "@/src/components/copilot/CopilotAgentBridge";

export const metadata: Metadata = {
  title: "Gyra /coding — Autonomous AI Coding Agent Workspace",
  description:
    "Unified AI coding agent workspace powered by AG-UI, CopilotKit, and live browser-use CDP.",
};

export default function CodingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="dark bg-[#09090B] text-zinc-100">
      <CopilotAgentProvider>{children}</CopilotAgentProvider>
    </div>
  );
}
