import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Gyra — Autonomous AI Coding Workspace",
  description:
    "Gyra Autonomous AI Coding Workspace — build, preview, browse, and ship software in isolated cloud sandboxes.",
};

export default function CodingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh w-full max-w-[100vw] overflow-x-hidden bg-[#0A0B0E] text-zinc-100">
      {children}
    </div>
  );
}
