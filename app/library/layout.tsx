import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Prompt Samples — Vinsin",
  description:
    "Explore thoughtfully crafted prompts for writing, coding, research, business, learning, and creative work. Personalize any template and open it directly in Vinsin Chat.",
  openGraph: {
    title: "Prompt Samples — Vinsin",
    description:
      "Explore thoughtfully crafted prompts for writing, coding, research, business, learning, and creative work.",
    url: "https://gyra.ng/library",
    siteName: "Vinsin",
    type: "website",
    images: [{ url: "/og-vinsin.png", width: 1200, height: 630, alt: "Prompt Samples — Vinsin" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Prompt Samples — Vinsin",
    description:
      "Explore thoughtfully crafted prompts for writing, coding, research, business, learning, and creative work.",
    images: ["/og-vinsin.png"],
  },
};

export default function PromptSamplesLayout({ children }: { children: ReactNode }) {
  return children;
}
