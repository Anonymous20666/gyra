import type { Metadata } from "next";
import { CopilotAgentProvider } from "@/src/components/copilot/CopilotAgentBridge";

export const metadata: Metadata = {
  title: "Vinsin /coding-archive — Previous Coding Workspace",
  description: "Archived previous version of the Vinsin Coding Workspace.",
};

export default function ArchivedCodingLayout({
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
