import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Vinsin — Autonomous AI Coding Workspace",
  description:
    "Build, inspect, test, and ship full-stack software with autonomous AI agents inside isolated cloud sandboxes.",
  alternates: {
    canonical: "/coding",
  },
  openGraph: {
    title: "Vinsin Coding Studio",
    description:
      "Build, inspect, test, and ship full-stack software with autonomous AI agents inside isolated cloud sandboxes.",
    url: "/coding",
    siteName: "Vinsin",
    type: "website",
    images: [
      {
        url: "/og-vinsin-coding.png?v=2",
        width: 1200,
        height: 630,
        alt: "Vinsin Coding Studio — Autonomous AI Coding Workspace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vinsin Coding Studio",
    description:
      "Build, inspect, test, and ship full-stack software with autonomous AI agents inside isolated cloud sandboxes.",
    images: ["/og-vinsin-coding.png?v=2"],
  },
};

export default function CodingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh w-full max-w-[100vw] overflow-x-hidden bg-[#090A0D] text-zinc-100">
      {children}
    </div>
  );
}
