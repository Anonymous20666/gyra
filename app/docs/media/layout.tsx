import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Media API Documentation — Vinsin",
  description:
    "Full documentation for the Vinsin Media API — YouTube transcripts, TikTok metadata, Spotify music search, and audio transcription.",
  alternates: { canonical: "https://gyra.ng/docs/media" },
  openGraph: {
    title: "Vinsin Media API Documentation",
    description:
      "Transcribe. Search. Understand media. Five endpoints, one key, $0.90 per request.",
    url: "https://gyra.ng/docs/media",
    siteName: "Vinsin",
    type: "website",
    images: [{ url: "/og-vinsin.png", width: 1200, height: 630, alt: "Vinsin Media API Documentation" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vinsin Media API Documentation",
    description:
      "Transcribe. Search. Understand media. Five endpoints, one key, $0.90 per request.",
    images: ["/og-vinsin.png"],
  },
};

export default function MediaDocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}