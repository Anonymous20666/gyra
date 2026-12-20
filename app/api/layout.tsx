import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Developer API — Vinsin",
  description:
    "One API for chat, media intelligence, network tools, and utilities. OpenAI-compatible. Free to start. Built for Nigeria and the world.",
  alternates: { canonical: "https://gyra.ng/api" },
  openGraph: {
    title: "Vinsin Developer API",
    description:
      "Four APIs, one platform. AI, Media, Network, and Utilities under one brand.",
    url: "https://gyra.ng/api",
    siteName: "Vinsin",
    type: "website",
    images: [{ url: "/og-vinsin.png", width: 1200, height: 630, alt: "Vinsin Developer API" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vinsin Developer API",
    description:
      "Four APIs, one platform. AI, Media, Network, and Utilities under one brand.",
    images: ["/og-vinsin.png"],
  },
};

export default function ApiLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}