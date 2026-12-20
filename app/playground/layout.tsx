import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Live Playground — Vinsin",
  description:
    "Test any Vinsin API endpoint in real time. Paste a key, run requests, see responses — no account required.",
  alternates: { canonical: "https://gyra.ng/playground" },
  openGraph: {
    title: "Vinsin Live Playground",
    description:
      "Test any Vinsin API endpoint in real time — media, chat, and network tools.",
    url: "https://gyra.ng/playground",
    siteName: "Vinsin",
    type: "website",
    images: [{ url: "/og-vinsin.png", width: 1200, height: 630, alt: "Vinsin Live Playground" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vinsin Live Playground",
    description:
      "Test any Vinsin API endpoint in real time — media, chat, and network tools.",
    images: ["/og-vinsin.png"],
  },
};

export default function PlaygroundLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="font-sans antialiased selection:bg-blue-500/30">
      {/* Optional: Add a Google Font import here via next/font if you want JetBrains Mono */}
      {children}
    </div>
  );
}