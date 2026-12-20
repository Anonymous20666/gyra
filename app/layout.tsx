import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ThemeProvider } from "./components/ThemeProvider";

const fontDisplay = localFont({
  src: [
    { path: "./fonts/barlow-semi-condensed-latin-300.woff2", weight: "300", style: "normal" },
    { path: "./fonts/barlow-semi-condensed-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/barlow-semi-condensed-latin-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-gyra-display",
  display: "swap",
});

const fontSans = localFont({
  src: "./fonts/dm-sans-latin-var.woff2",
  weight: "400 600",
  style: "normal",
  variable: "--font-gyra-sans",
  display: "swap",
});

const fontMono = localFont({
  src: "./fonts/jetbrains-mono-latin-var.woff2",
  weight: "400 500",
  style: "normal",
  variable: "--font-gyra-mono",
  display: "swap",
});

const SITE_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://gyra.ng")
).replace(/\/+$/, "");

export const metadata: Metadata = {
  title: "Vinsin — Intelligence, Simplified.",
  description:
    "Vinsin is a multimodal AI platform for people, developers, and the applications they build. Chat, vision, files, voice, and developer APIs — unified under one intelligence.",
  applicationName: "Vinsin",
  publisher: "Vinsin",
  metadataBase: new URL(SITE_ORIGIN),
  alternates: {
    canonical: "/",
  },
  verification: {
    google: "t971Bzq7fEmv4L84b3V0xkE28aL-Px0pK10hXz59cmQ",
  },
  icons: {
    icon: [
      { url: "/icon.svg?v=2", type: "image/svg+xml" },
      { url: "/icon.png?v=2", sizes: "512x512", type: "image/png" },
      { url: "/favicon.ico?v=2", sizes: "any" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" }],
    shortcut: "/favicon.ico?v=2",
  },
  openGraph: {
    title: "Vinsin — Intelligence, Simplified.",
    description:
      "Autonomous coding, multimodal chat, vision, voice, and developer APIs — unified under Vinsin.",
    url: "/",
    siteName: "Vinsin",
    images: [
      {
        url: "/og-vinsin.png?v=2",
        width: 1200,
        height: 630,
        alt: "Vinsin — Intelligence, Simplified.",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Vinsin — Intelligence, Simplified.",
    description:
      "Autonomous coding, multimodal chat, vision, voice, and developer APIs — unified under Vinsin.",
    images: ["/og-vinsin.png?v=2"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f8" },
    { media: "(prefers-color-scheme: dark)", color: "#090A0D" },
  ],
  width: "device-width",
  initialScale: 1,
};

// ============================================================
// JSON-LD — structured data for Google's Knowledge Graph
// ============================================================
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://gyra.ng/#organization",
      name: "Vinsin",
      alternateName: ["Vinsin AI", "Vinsin Intelligence"],
      url: "https://gyra.ng",
      logo: {
        "@type": "ImageObject",
        url: "https://gyra.ng/icon.png",
        width: 512,
        height: 512,
      },
      founder: {
        "@id": "https://gyra.ng/#founder",
      },
      foundingDate: "2026",
      description:
        "Vinsin builds an intelligent, simplified AI assistant and autonomous software engineering platform.",
      sameAs: ["https://t.me/GyraAi", "https://t.me/GenviaNews"],
    },
    {
      "@type": "Person",
      "@id": "https://gyra.ng/#founder",
      name: "Victory Lord",
      jobTitle: "Founder & CEO",
      worksFor: {
        "@id": "https://gyra.ng/#organization",
      },
      url: "https://gyra.ng/about",
    },
    {
      "@type": "WebSite",
      "@id": "https://gyra.ng/#website",
      url: "https://gyra.ng",
      name: "Vinsin",
      publisher: {
        "@id": "https://gyra.ng/#organization",
      },
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://gyra.ng/#app",
      name: "Vinsin",
      applicationCategory: "AIApplication",
      operatingSystem: "Web, iOS, Android",
      url: "https://gyra.ng",
      description:
        "Vinsin is an intelligent, simplified AI assistant and engineering platform. Chat, vision, files, code, and voice — unified under one intelligence.",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
      publisher: {
        "@id": "https://gyra.ng/#organization",
      },
      author: {
        "@id": "https://gyra.ng/#founder",
      },
    },
  ],
};

// Runs before React hydrates — prevents flash of wrong theme
const THEME_SCRIPT = `
(function() {
  try {
    var stored = localStorage.getItem('gyra:theme');
    var isDark;
    if (stored === 'light') isDark = false;
    else if (stored === 'dark') isDark = true;
    else isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (isDark) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontDisplay.variable} ${fontSans.variable} ${fontMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
      </head>
      <body className="antialiased surface">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}