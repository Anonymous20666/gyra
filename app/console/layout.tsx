import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Developer Console — Vinsin",
  description:
    "Manage your Vinsin API keys, wallets, and request history. One console for AI, Media, Network, and Utilities APIs.",
  alternates: { canonical: "https://gyra.ng/console" },
  openGraph: {
    title: "Vinsin Developer Console",
    description:
      "Wallets, keys, usage, and activity — all in one dashboard.",
    url: "https://gyra.ng/console",
    siteName: "Vinsin",
    type: "website",
    images: [{ url: "/og-vinsin.png", width: 1200, height: 630, alt: "Vinsin Developer Console" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vinsin Developer Console",
    description:
      "Wallets, keys, usage, and activity — all in one dashboard.",
    images: ["/og-vinsin.png"],
  },
};

export default function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}