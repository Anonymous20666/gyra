"use client";

import { VinsinMark } from "@/app/components/VinsinBrand";
import type { SimpleIcon } from "simple-icons";
import {
  siAnthropic,
  siAtlassian,
  siCloudflare,
  siDocker,
  siFigma,
  siGit,
  siGithub,
  siGmail,
  siGo,
  siGooglecalendar,
  siGoogledocs,
  siGoogledrive,
  siGooglesheets,
  siHubspot,
  siLinear,
  siNextdotjs,
  siNodedotjs,
  siNotion,
  siNpm,
  siOllama,
  siOpenrouter,
  siPostgresql,
  siReact,
  siRedis,
  siRust,
  siStripe,
  siSupabase,
  siTailwindcss,
  siVercel,
  siYaml,
} from "simple-icons";
import { BookOpen, FileCode2, FileText, Film, Folder, Image as ImageIcon, KeyRound, Music, Server, Sparkles } from "lucide-react";

function SimpleIconSvg({
  icon,
  size = 15,
  color,
  className = "",
}: {
  icon: SimpleIcon;
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={color ?? `#${icon.hex}`}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d={icon.path} />
    </svg>
  );
}

/**
 * Crisp borderless geometric typographic mark (like Antigravity / VS Code Seti / Zed)
 * for TS, JS, JSON, CSS, HTML, SH, etc., so code file logos read razor-sharp at 12–16px
 * instead of blurry solid squares.
 */
function CodeWordmarkSvg({
  text,
  color,
  size = 14,
  className = "",
  fontSize = 11.5,
  letterSpacing = "-0.4px",
}: {
  text: string;
  color: string;
  size?: number;
  className?: string;
  fontSize?: number;
  letterSpacing?: string;
}) {
  return (
    <svg
      width={Math.round(size * 1.25)}
      height={size}
      viewBox="0 0 20 16"
      aria-hidden="true"
      className={`shrink-0 select-none ${className}`}
    >
      <text
        x="10"
        y="12.2"
        textAnchor="middle"
        fill={color}
        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize={fontSize}
        letterSpacing={letterSpacing}
      >
        {text}
      </text>
    </svg>
  );
}

/**
 * Modern IDE-grade file-type & programming language logo based on file path or extension.
 * Matches clean borderless glyphs: blue TS for TypeScript, amber-orange TS for .test.ts/.spec.ts,
 * gold JS, cyan React TSX/JSX, curly-brace JSON, dual-tone Python, clean doc/walkthrough icons.
 */
export function FileTypeIcon({
  path,
  size = 14,
  dark = false,
  className = "",
}: {
  path: string;
  size?: number;
  dark?: boolean;
  className?: string;
}) {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop() ?? lower;

  if (base === "package.json" || base === "package-lock.json") {
    return (
      <SimpleIconSvg
        icon={siNpm}
        size={size}
        color={dark ? "#EF4444" : "#CB3837"}
        className={className}
      />
    );
  }
  if (base.startsWith("next.config")) {
    return (
      <SimpleIconSvg
        icon={siNextdotjs}
        size={size}
        color={dark ? "#F4F4F5" : "#111827"}
        className={className}
      />
    );
  }
  if (base.startsWith("tailwind.config")) {
    return <SimpleIconSvg icon={siTailwindcss} size={size} className={className} />;
  }
  if (base === "dockerfile" || base.startsWith("docker-compose")) {
    return <SimpleIconSvg icon={siDocker} size={size} className={className} />;
  }
  if (base === ".gitignore" || base === ".gitattributes") {
    return <SimpleIconSvg icon={siGit} size={size} className={className} />;
  }
  if (base.startsWith(".env")) {
    return (
      <KeyRound
        style={{ width: size, height: size }}
        className={`shrink-0 ${dark ? "text-amber-400" : "text-amber-600"} ${className}`}
      />
    );
  }
  if (base.includes("walkthrough")) {
    return (
      <BookOpen
        style={{ width: size, height: size }}
        strokeWidth={1.7}
        className={`shrink-0 ${dark ? "text-zinc-400" : "text-zinc-600"} ${className}`}
      />
    );
  }
  if (/\.(png|jpe?g|webp|gif|svg|ico)$/.test(base)) {
    return (
      <ImageIcon
        style={{ width: size, height: size }}
        strokeWidth={1.7}
        className={`shrink-0 ${dark ? "text-zinc-400" : "text-zinc-600"} ${className}`}
      />
    );
  }

  const isTestFile = base.includes(".test.") || base.includes(".spec.");
  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";

  switch (ext) {
    case "ts":
    case "mts":
    case "cts":
      return (
        <CodeWordmarkSvg
          text="TS"
          color={
            isTestFile
              ? dark
                ? "#F59E0B"
                : "#D97706"
              : dark
                ? "#3B82F6"
                : "#2563EB"
          }
          size={size}
          className={className}
        />
      );
    case "tsx":
    case "jsx":
      if (isTestFile) {
        return (
          <CodeWordmarkSvg
            text="TS"
            color={dark ? "#F59E0B" : "#D97706"}
            size={size}
            className={className}
          />
        );
      }
      return (
        <SimpleIconSvg
          icon={siReact}
          size={size}
          color={dark ? "#38BDF8" : "#087EA4"}
          className={className}
        />
      );
    case "js":
    case "mjs":
    case "cjs":
      return (
        <CodeWordmarkSvg
          text="JS"
          color={
            isTestFile
              ? dark
                ? "#FB923C"
                : "#EA580C"
              : dark
                ? "#FACC15"
                : "#CA8A04"
          }
          size={size}
          className={className}
        />
      );
    case "json":
    case "jsonc":
      return (
        <CodeWordmarkSvg
          text="{ }"
          color={dark ? "#FBBF24" : "#B45309"}
          size={size}
          fontSize={11}
          letterSpacing="-1px"
          className={className}
        />
      );
    case "css":
    case "scss":
      return (
        <CodeWordmarkSvg
          text="#"
          color={dark ? "#A78BFA" : "#6D28D9"}
          size={size}
          fontSize={13}
          className={className}
        />
      );
    case "html":
    case "htm":
      return (
        <CodeWordmarkSvg
          text="<>"
          color={dark ? "#FB923C" : "#EA580C"}
          size={size}
          fontSize={11}
          letterSpacing="-0.8px"
          className={className}
        />
      );
    case "py":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={`shrink-0 ${className}`}
        >
          <path
            fill={dark ? "#38BDF8" : "#2563EB"}
            d="M11.91 2C7.33 2 7.62 3.98 7.62 3.98v2.06h4.37v.62H5.88S2.95 6.33 2.95 10.95c0 4.63 2.56 4.46 2.56 4.46h1.53v-2.14s-.08-2.56 2.52-2.56h4.33s2.43.04 2.43-2.35V4.41S16.69 2 11.91 2Zm-2.4 1.39a.78.78 0 1 1 0 1.56.78.78 0 0 1 0-1.56Z"
          />
          <path
            fill={dark ? "#FACC15" : "#CA8A04"}
            d="M12.09 22c4.58 0 4.29-1.98 4.29-1.98v-2.06h-4.37v-.62h6.11s2.93.33 2.93-4.29c0-4.63-2.56-4.46-2.56-4.46h-1.53v2.14s.08 2.56-2.52 2.56h-4.33s-2.43-.04-2.43 2.35v3.95S7.31 22 12.09 22Zm2.4-1.39a.78.78 0 1 1 0-1.56.78.78 0 0 1 0 1.56Z"
          />
        </svg>
      );
    case "md":
    case "mdx":
      return (
        <FileText
          style={{ width: size, height: size }}
          strokeWidth={1.7}
          className={`shrink-0 ${dark ? "text-zinc-400" : "text-zinc-600"} ${className}`}
        />
      );
    case "sql":
      return (
        <SimpleIconSvg
          icon={siPostgresql}
          size={size}
          color={dark ? "#60A5FA" : "#336791"}
          className={className}
        />
      );
    case "go":
      return (
        <SimpleIconSvg
          icon={siGo}
          size={size}
          color={dark ? "#38BDF8" : "#00ADD8"}
          className={className}
        />
      );
    case "rs":
      return (
        <SimpleIconSvg
          icon={siRust}
          size={size}
          color={dark ? "#FDBA74" : "#B45309"}
          className={className}
        />
      );
    case "sh":
    case "bash":
    case "zsh":
      return (
        <CodeWordmarkSvg
          text="$_"
          color={dark ? "#4ADE80" : "#15803D"}
          size={size}
          fontSize={11}
          className={className}
        />
      );
    case "yml":
    case "yaml":
      return (
        <SimpleIconSvg
          icon={siYaml}
          size={size}
          color={dark ? "#F87171" : "#CB171E"}
          className={className}
        />
      );
    case "redis":
      return <SimpleIconSvg icon={siRedis} size={size} className={className} />;
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
    case "avif":
    case "ico":
    case "bmp":
    case "svg":
      return (
        <ImageIcon
          style={{ width: size, height: size }}
          strokeWidth={1.7}
          className={`shrink-0 ${dark ? "text-amber-300" : "text-amber-600"} ${className}`}
        />
      );
    case "mp4":
    case "webm":
    case "mov":
    case "m4v":
    case "ogv":
      return (
        <Film
          style={{ width: size, height: size }}
          strokeWidth={1.7}
          className={`shrink-0 ${dark ? "text-sky-400" : "text-sky-600"} ${className}`}
        />
      );
    case "mp3":
    case "wav":
    case "ogg":
    case "m4a":
    case "aac":
      return (
        <Music
          style={{ width: size, height: size }}
          strokeWidth={1.7}
          className={`shrink-0 ${dark ? "text-emerald-400" : "text-emerald-600"} ${className}`}
        />
      );
    case "txt":
      return (
        <FileText
          style={{ width: size, height: size }}
          strokeWidth={1.7}
          className={`shrink-0 ${dark ? "text-zinc-400" : "text-zinc-600"} ${className}`}
        />
      );
    default:
      if (!ext && lower.endsWith("/")) {
        return <Folder style={{ width: size, height: size }} className={`shrink-0 text-sky-500 ${className}`} />;
      }
      return (
        <FileCode2
          style={{ width: size, height: size }}
          strokeWidth={1.7}
          className={`shrink-0 ${dark ? "text-zinc-400" : "text-zinc-600"} ${className}`}
        />
      );
  }
}

/**
 * Official brand logos for developer platforms, connectors, cloud targets, and AI model endpoints.
 */
export function BrandLogo({
  brand,
  size = 16,
  dark = false,
  className = "",
}: {
  brand: string;
  size?: number;
  dark?: boolean;
  className?: string;
}) {
  const key = brand.toLowerCase();

  if (key.includes("github") || key === "conn-github") {
    return (
      <SimpleIconSvg
        icon={siGithub}
        size={size}
        color={dark ? "#FFFFFF" : "#181717"}
        className={className}
      />
    );
  }
  if (key.includes("vercel") || key === "conn-vercel") {
    return (
      <SimpleIconSvg
        icon={siVercel}
        size={size}
        color={dark ? "#FFFFFF" : "#000000"}
        className={className}
      />
    );
  }
  if (key.includes("supabase") || key === "conn-supabase") {
    return <SimpleIconSvg icon={siSupabase} size={size} className={className} />;
  }
  if (key.includes("figma") || key === "conn-figma") {
    return <SimpleIconSvg icon={siFigma} size={size} className={className} />;
  }
  if (key.includes("linear") || key === "conn-linear") {
    return (
      <SimpleIconSvg
        icon={siLinear}
        size={size}
        color={dark ? "#818CF8" : `#${siLinear.hex}`}
        className={className}
      />
    );
  }
  if (key.includes("stripe") || key === "conn-stripe") {
    return <SimpleIconSvg icon={siStripe} size={size} className={className} />;
  }
  if (key.includes("cloudflare") || key === "conn-cloudflare") {
    return <SimpleIconSvg icon={siCloudflare} size={size} className={className} />;
  }
  if (key.includes("gdrive") || key.includes("google drive")) {
    return <SimpleIconSvg icon={siGoogledrive} size={size} className={className} />;
  }
  if (key.includes("gmail")) {
    return <SimpleIconSvg icon={siGmail} size={size} className={className} />;
  }
  if (key.includes("sheets")) {
    return <SimpleIconSvg icon={siGooglesheets} size={size} className={className} />;
  }
  if (key.includes("calendar")) {
    return <SimpleIconSvg icon={siGooglecalendar} size={size} className={className} />;
  }
  if (key.includes("docs")) {
    return <SimpleIconSvg icon={siGoogledocs} size={size} className={className} />;
  }
  if (key.includes("notion") || key === "conn-notion") {
    return (
      <SimpleIconSvg
        icon={siNotion}
        size={size}
        color={dark ? "#FFFFFF" : "#000000"}
        className={className}
      />
    );
  }
  if (key.includes("atlassian") || key === "conn-atlassian") {
    return <SimpleIconSvg icon={siAtlassian} size={size} className={className} />;
  }
  if (key.includes("hubspot")) {
    return <SimpleIconSvg icon={siHubspot} size={size} className={className} />;
  }
  if (key.includes("slack") || key === "conn-slack") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`}>
        <path fill="#E01E5A" d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zm1.271 0a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z" />
        <path fill="#36C5F0" d="M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zm0 1.271a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z" />
        <path fill="#2EB67D" d="M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zm-1.268 0a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312z" />
        <path fill="#ECB22E" d="M15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zm0-1.268a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z" />
      </svg>
    );
  }
  if (key.includes("postman") || key === "conn-postman") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`}>
        <circle cx="12" cy="12" r="11" fill="#FF6C37" />
        <path
          fill="#FFFFFF"
          d="M15.6 7.4a.75.75 0 0 0-1.06 0l-5.6 5.6a.75.75 0 0 0 0 1.06l1.7 1.7a.75.75 0 0 0 1.06 0l5.6-5.6a.75.75 0 0 0 0-1.06l-1.7-1.7Zm-7.2 7.2-1.5 2.5 2.5-1.5-1-1Z"
        />
      </svg>
    );
  }
  if (key.includes("anthropic") || key.includes("claude")) {
    return (
      <SimpleIconSvg
        icon={siAnthropic}
        size={size}
        color={dark ? "#F5D0A9" : `#${siAnthropic.hex}`}
        className={className}
      />
    );
  }
  if (key.includes("openrouter")) {
    return (
      <SimpleIconSvg
        icon={siOpenrouter}
        size={size}
        color={dark ? "#A78BFA" : "#6D28D9"}
        className={className}
      />
    );
  }
  if (key.includes("ollama") || key.includes("vllm")) {
    return (
      <SimpleIconSvg
        icon={siOllama}
        size={size}
        color={dark ? "#FFFFFF" : "#111827"}
        className={className}
      />
    );
  }
  if (key.includes("openai")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={dark ? "#10B981" : "#059669"}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M12 3.2c2.2 0 4 1.5 4.4 3.5a4.5 4.5 0 0 1 3.7 4.4c0 1.8-1 3.4-2.5 4.1a4.5 4.5 0 0 1-4.1 5.6c-1.8 0-3.4-1-4.1-2.5a4.5 4.5 0 0 1-5.6-4.1c0-1.8 1-3.4 2.5-4.1a4.5 4.5 0 0 1 4.1-5.6c.5 0 1.1.1 1.6.3Z" />
        <circle cx="12" cy="12" r="2.2" />
      </svg>
    );
  }
  if (key.includes("node") || key.includes("typescript")) {
    return <SimpleIconSvg icon={siNodedotjs} size={size} className={className} />;
  }
  if (key.includes("python")) {
    return <FileTypeIcon path="main.py" size={size} dark={dark} className={className} />;
  }
  if (key.includes("terminal") || key === "conn-terminal-mcp") {
    return (
      <CodeWordmarkSvg
        text="$_"
        color={dark ? "#4ADE80" : "#15803D"}
        size={size}
        fontSize={11.5}
        className={className}
      />
    );
  }
  if (key.includes("vinsin") || key.includes("gyra")) {
    return (
      <VinsinMark
        size={size}
        variant="mark"
        tone={dark ? "dark" : "light"}
        className={className}
      />
    );
  }
  return <Server style={{ width: size, height: size }} className={`shrink-0 text-sky-400 ${className}`} />;
}
