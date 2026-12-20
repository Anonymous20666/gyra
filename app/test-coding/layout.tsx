import type { Metadata } from "next";
import { CopilotAgentProvider } from "@/src/components/copilot/CopilotAgentBridge";

export const metadata: Metadata = {
  title: "Vinsin /test-coding — Interactive Coding Workspace Showcase",
  description:
    "Interactive capability showcase of Vinsin's unified single-chat coding agent, Dual Option A/B arena, project file explorer, and live cloud browser.",
};

export default function TestCodingLayout({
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
