/**
 * Client-and-server safe formatting, URL sanitization, auto-linkification,
 * streaming Markdown fence stabilization, workspace file-path resolution,
 * and bulletproof clipboard fallback utilities for Vinsin Coding Agent & Chat.
 */

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to hidden-textarea execCommand('copy') fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    ta.style.width = "1px";
    ta.style.height = "1px";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);

    const selection = document.getSelection();
    const savedRange =
      selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);

    if (savedRange && selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
    return ok;
  } catch {
    return false;
  }
}

function countChar(str: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) count += 1;
  }
  return count;
}

/**
 * Strips trailing sentence/Markdown punctuation (`).`, `,`, `;`, `:`, `!`, `?`, quotes,
 * and unbalanced closing `)` / `]` / `}`) from bare URLs while preserving balanced
 * parentheses inside valid URLs such as Wikipedia paths (`React_(software)`).
 */
export function stripTrailingUrlPunctuation(rawUrl: string): {
  cleanUrl: string;
  trailing: string;
} {
  let url = rawUrl;
  let trailing = "";

  while (url.length > 0) {
    const last = url[url.length - 1];
    if (
      last === "." ||
      last === "," ||
      last === ";" ||
      last === ":" ||
      last === "!" ||
      last === "?" ||
      last === "'" ||
      last === '"' ||
      last === "`" ||
      last === ">"
    ) {
      trailing = last + trailing;
      url = url.slice(0, -1);
      continue;
    }
    if (last === ")" && countChar(url, ")") > countChar(url, "(")) {
      trailing = last + trailing;
      url = url.slice(0, -1);
      continue;
    }
    if (last === "]" && countChar(url, "]") > countChar(url, "[")) {
      trailing = last + trailing;
      url = url.slice(0, -1);
      continue;
    }
    if (last === "}" && countChar(url, "}") > countChar(url, "{")) {
      trailing = last + trailing;
      url = url.slice(0, -1);
      continue;
    }
    break;
  }

  return { cleanUrl: url, trailing };
}

export function isLocalWorkspacePreviewUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/api/coding/preview-proxy/")) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname.startsWith("/api/coding/preview-proxy/")) return true;
    const host = parsed.hostname.toLowerCase();
    if (
      (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") &&
      (parsed.protocol === "http:" || parsed.protocol === "https:")
    ) {
      return true;
    }
  } catch {
    // non-URL
  }
  return false;
}

export interface SanitizedHrefResult {
  safeHref: string;
  kind: "external" | "mailto" | "local_preview" | "workspace_file";
  filePath?: string;
  fileLine?: number;
  fileEndLine?: number;
}

/**
 * Strictly sanitizes link href schemes (`http:`, `https:`, `mailto:`, plus Vinsin's
 * internal workspace preview proxy & `gyra-file://` inspector links).
 * Completely blocks `javascript:`, `data:`, `vbscript:`, `blob:`, and unknown schemes.
 */
export function sanitizeLinkHref(rawHref?: string | null): SanitizedHrefResult | null {
  if (!rawHref) return null;
  const trimmed = rawHref.trim();
  if (!trimmed) return null;

  // Block control chars / whitespace-obfuscated javascript: URIs
  const normalizedCheck = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (
    normalizedCheck.startsWith("javascript:") ||
    normalizedCheck.startsWith("data:") ||
    normalizedCheck.startsWith("vbscript:") ||
    normalizedCheck.startsWith("file:")
  ) {
    return null;
  }

  if (trimmed.startsWith("gyra-file://")) {
    try {
      const rest = trimmed.slice("gyra-file://".length);
      const [encodedPath, query = ""] = rest.split("?");
      const filePath = decodeURIComponent(encodedPath || "").replace(/^\/+/, "");
      if (!filePath) return null;
      const params = new URLSearchParams(query);
      const lineNum = Number(params.get("line") || "");
      const endLineNum = Number(params.get("endLine") || "");
      return {
        safeHref: `#file:${filePath}`,
        kind: "workspace_file",
        filePath,
        fileLine: Number.isFinite(lineNum) && lineNum > 0 ? lineNum : undefined,
        fileEndLine: Number.isFinite(endLineNum) && endLineNum > 0 ? endLineNum : undefined,
      };
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith("/api/coding/preview-proxy/")) {
    return {
      safeHref: trimmed,
      kind: "local_preview",
    };
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === "mailto:") {
      return { safeHref: parsed.toString(), kind: "mailto" };
    }
    if (protocol === "http:" || protocol === "https:") {
      if (isLocalWorkspacePreviewUrl(parsed.toString())) {
        return { safeHref: parsed.toString(), kind: "local_preview" };
      }
      return { safeHref: parsed.toString(), kind: "external" };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatCompactUrlDisplay(
  rawUrl: string,
  maxChars = 44,
): { domain: string; pathSnippet: string; compact: string } {
  try {
    const parsed = new URL(rawUrl);
    const domain = parsed.host.replace(/^www\./i, "");
    const tail = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}${parsed.hash}`;
    if (!tail) {
      return { domain, pathSnippet: "", compact: domain };
    }
    const maxTail = Math.max(10, maxChars - domain.length);
    const pathSnippet =
      tail.length > maxTail ? `${tail.slice(0, Math.max(8, maxTail - 1))}…` : tail;
    return {
      domain,
      pathSnippet,
      compact: `${domain}${pathSnippet}`,
    };
  } catch {
    const compact =
      rawUrl.length > maxChars ? `${rawUrl.slice(0, maxChars - 1)}…` : rawUrl;
    return { domain: compact, pathSnippet: "", compact };
  }
}

/**
 * Stabilizes Markdown while tokens are actively streaming so unclosed ``` or ````
 * code fences never break AST parsing or flash raw fence markers mid-stream.
 */
export function normalizeStreamingMarkdown(raw: string, isStreaming: boolean): string {
  if (!raw) return "";
  const lines = raw.split("\n");
  let openFenceMarker: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmedStart = line.replace(/^\s{0,3}/, "");
    if (!openFenceMarker) {
      const openMatch = /^(`{3,}|~{3,})([^\s`~]*).*$/.exec(trimmedStart);
      if (openMatch) {
        openFenceMarker = openMatch[1];
        // If actively streaming on the very last line right after ```lang before \n arrives,
        // add a newline so ReactMarkdown immediately mounts the IDE code block header cleanly.
        if (isStreaming && i === lines.length - 1) {
          return `${raw}\n\n${openFenceMarker}`;
        }
      }
    } else {
      const fenceChar = openFenceMarker[0];
      const minLen = openFenceMarker.length;
      const closeRe = new RegExp(`^\\${fenceChar}{${minLen},}\\s*$`);
      if (closeRe.test(trimmedStart)) {
        openFenceMarker = null;
      }
    }
  }

  if (openFenceMarker) {
    return `${raw}\n${openFenceMarker}`;
  }
  return raw;
}

const PRISM_LANG_ALIASES: Record<string, { badge: string; prismLang: string }> = {
  js: { badge: "js", prismLang: "javascript" },
  javascript: { badge: "js", prismLang: "javascript" },
  mjs: { badge: "js", prismLang: "javascript" },
  cjs: { badge: "js", prismLang: "javascript" },
  jsx: { badge: "jsx", prismLang: "jsx" },
  ts: { badge: "ts", prismLang: "typescript" },
  typescript: { badge: "ts", prismLang: "typescript" },
  tsx: { badge: "tsx", prismLang: "tsx" },
  py: { badge: "python", prismLang: "python" },
  python: { badge: "python", prismLang: "python" },
  sh: { badge: "bash", prismLang: "bash" },
  bash: { badge: "bash", prismLang: "bash" },
  shell: { badge: "bash", prismLang: "bash" },
  zsh: { badge: "bash", prismLang: "bash" },
  console: { badge: "bash", prismLang: "bash" },
  json: { badge: "json", prismLang: "json" },
  jsonc: { badge: "json", prismLang: "json" },
  html: { badge: "html", prismLang: "markup" },
  htm: { badge: "html", prismLang: "markup" },
  xml: { badge: "xml", prismLang: "markup" },
  svg: { badge: "svg", prismLang: "markup" },
  css: { badge: "css", prismLang: "css" },
  scss: { badge: "scss", prismLang: "scss" },
  sql: { badge: "sql", prismLang: "sql" },
  sqlite: { badge: "sql", prismLang: "sql" },
  yml: { badge: "yaml", prismLang: "yaml" },
  yaml: { badge: "yaml", prismLang: "yaml" },
  md: { badge: "md", prismLang: "markdown" },
  markdown: { badge: "md", prismLang: "markdown" },
  go: { badge: "go", prismLang: "go" },
  golang: { badge: "go", prismLang: "go" },
  rs: { badge: "rust", prismLang: "rust" },
  rust: { badge: "rust", prismLang: "rust" },
  dockerfile: { badge: "docker", prismLang: "docker" },
  docker: { badge: "docker", prismLang: "docker" },
  diff: { badge: "diff", prismLang: "diff" },
  patch: { badge: "diff", prismLang: "diff" },
  txt: { badge: "text", prismLang: "text" },
  text: { badge: "text", prismLang: "text" },
  plaintext: { badge: "text", prismLang: "text" },
};

export function detectCodeLanguage(
  explicitLang?: string,
  code = "",
): { badge: string; prismLang: string } {
  const cleaned = (explicitLang || "")
    .replace(/^language-/i, "")
    .trim()
    .toLowerCase();
  if (cleaned) {
    if (PRISM_LANG_ALIASES[cleaned]) return PRISM_LANG_ALIASES[cleaned];
    return { badge: cleaned.slice(0, 12), prismLang: cleaned };
  }

  const sample = code.trim().slice(0, 800);
  if (!sample) return { badge: "text", prismLang: "text" };

  if (
    (sample.startsWith("{") && sample.includes('":')) ||
    (sample.startsWith("[") && /\{\s*"[^"]+"\s*:/.test(sample))
  ) {
    return PRISM_LANG_ALIASES.json;
  }
  if (/^(<!doctype\s+html|<html\b|<div\b|<section\b|<head\b|<script\b)/i.test(sample)) {
    return PRISM_LANG_ALIASES.html;
  }
  if (
    /^#!\/(?:usr\/bin\/env\s+)?(?:ba|z)?sh\b/m.test(sample) ||
    /^\s*(?:\$\s+)?(?:npm|npx|pnpm|yarn|bun|git|curl|sudo|apt-get|docker|cd|mkdir|chmod|export)\s+/m.test(
      sample,
    )
  ) {
    return PRISM_LANG_ALIASES.bash;
  }
  if (
    /^\s*(?:def\s+\w+\s*\(|from\s+[\w.]+\s+import\s+|import\s+\w+|async\s+def\s+|if\s+__name__\s*==)/m.test(
      sample,
    )
  ) {
    return PRISM_LANG_ALIASES.python;
  }
  if (/^\s*(?:SELECT|INSERT\s+INTO|CREATE\s+TABLE|ALTER\s+TABLE|UPDATE\s+\w+\s+SET)\b/im.test(sample)) {
    return PRISM_LANG_ALIASES.sql;
  }
  if (/\b(?:interface\s+\w+|type\s+\w+\s*=|:\s*(?:string|number|boolean|Record<))/m.test(sample)) {
    return /<\/[A-Za-z]/.test(sample) ? PRISM_LANG_ALIASES.tsx : PRISM_LANG_ALIASES.ts;
  }
  if (
    /\b(?:const|let|function|export\s+(?:default|function|const)|import\s+.+\s+from\s+['"]|require\(['"])/m.test(
      sample,
    )
  ) {
    return /<\/[A-Za-z]/.test(sample) ? PRISM_LANG_ALIASES.jsx : PRISM_LANG_ALIASES.js;
  }
  if (/^[.#@a-zA-Z][\w-]*\s*\{[\s\S]*:[^{]+;/m.test(sample)) {
    return PRISM_LANG_ALIASES.css;
  }

  return { badge: "text", prismLang: "text" };
}

const FRAMEWORK_NOUN_DENYLIST = new Set([
  "node.js",
  "next.js",
  "react.js",
  "vue.js",
  "nuxt.js",
  "express.js",
  "nest.js",
  "three.js",
  "chart.js",
  "discord.js",
  "solid.js",
  "alpine.js",
  "electron.js",
  "d3.js",
  "p5.js",
  "pdf.js",
  "hls.js",
  "day.js",
  "fuse.js",
]);

export interface ResolvedWorkspaceFileRef {
  path: string;
  line?: number;
  endLine?: number;
  col?: number;
  display: string;
}

export function resolveWorkspaceFileToken(
  rawToken: string,
  knownFiles: Set<string>,
  projectSlug?: string,
): ResolvedWorkspaceFileRef | null {
  if (!rawToken || knownFiles.size === 0) return null;
  const trimmed = rawToken.trim().replace(/^@/, "");
  if (!trimmed || trimmed.includes("://")) return null;
  if (FRAMEWORK_NOUN_DENYLIST.has(trimmed.toLowerCase())) return null;

  // Extract optional :line(:col) or #Lline(-Lend)
  let basePart = trimmed;
  let line: number | undefined;
  let endLine: number | undefined;
  let col: number | undefined;

  const hashMatch = /^(.*?)#L(\d+)(?:-L?(\d+))?$/i.exec(basePart);
  if (hashMatch) {
    basePart = hashMatch[1];
    line = Number(hashMatch[2]);
    if (hashMatch[3]) endLine = Number(hashMatch[3]);
  } else {
    const colonMatch = /^(.*?):(\d+)(?::(\d+))?$/.exec(basePart);
    if (colonMatch) {
      basePart = colonMatch[1];
      line = Number(colonMatch[2]);
      if (colonMatch[3]) col = Number(colonMatch[3]);
    }
  }

  let normalized = basePart
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");

  if (normalized.startsWith("workspace/")) {
    const segs = normalized.split("/");
    if (segs.length >= 3 && (!projectSlug || segs[1] === projectSlug)) {
      normalized = segs.slice(2).join("/");
    }
  } else if (projectSlug && normalized.startsWith(`${projectSlug}/`)) {
    const withoutSlug = normalized.slice(projectSlug.length + 1);
    if (knownFiles.has(withoutSlug)) {
      normalized = withoutSlug;
    }
  }

  if (!normalized) return null;
  if (FRAMEWORK_NOUN_DENYLIST.has(normalized.toLowerCase())) return null;

  if (knownFiles.has(normalized)) {
    return {
      path: normalized,
      line,
      endLine,
      col,
      display: trimmed,
    };
  }

  // Match unique basename or path suffix in knownFiles (e.g. `app.js`, `verified.png`, `src/server.js:12`)
  const hasFileExt = /\.[a-z0-9]{1,8}$/i.test(normalized);
  if (normalized.includes("/") || line !== undefined || hasFileExt) {
    let matched: string | null = null;
    for (const candidate of knownFiles) {
      if (candidate === normalized || candidate.endsWith(`/${normalized}`)) {
        if (matched !== null) {
          matched = null;
          break;
        }
        matched = candidate;
      }
    }
    if (matched) {
      return {
        path: matched,
        line,
        endLine,
        col,
        display: trimmed,
      };
    }
  }

  return null;
}

/**
 * Extracts the exact edited line range (`startLine..endLine`) in the new file from a unified
 * diff string, a `L12-45` range hint, or an `(originalContent, content)` comparison so clicking
 * an edited file in chat scrolls directly to and highlights the exact modified region.
 */
export function extractEditedLineRange(params: {
  unifiedDiff?: string;
  originalContent?: string;
  content?: string;
  rangeHint?: string;
}): { startLine: number; endLine: number } | null {
  const { unifiedDiff, originalContent, content, rangeHint } = params;

  // 1. Explicit range hint like `L180-320` or `L42`
  if (rangeHint) {
    const m = /L(\d+)(?:\s*[-–]\s*L?(\d+))?/i.exec(rangeHint);
    if (m) {
      const s = Number(m[1]);
      const e = m[2] ? Number(m[2]) : s;
      if (Number.isFinite(s) && s > 0) {
        return { startLine: s, endLine: Math.max(s, Number.isFinite(e) ? e : s) };
      }
    }
  }

  // 2. Unified diff (`@@ -oldStart,oldCount +newStart,newCount @@` + actual added/modified lines)
  if (unifiedDiff && unifiedDiff.trim()) {
    let curNewLine = 1;
    let firstChanged: number | null = null;
    let lastChanged: number | null = null;
    let hunkFallbackStart: number | null = null;
    let inHunk = false;

    for (const rawLine of unifiedDiff.split("\n")) {
      const hunk = /^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(rawLine);
      if (hunk) {
        curNewLine = Math.max(1, Number(hunk[1]));
        if (hunkFallbackStart === null) hunkFallbackStart = curNewLine;
        inHunk = true;
        continue;
      }
      if (!inHunk) continue;
      if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
        if (firstChanged === null) firstChanged = curNewLine;
        lastChanged = curNewLine;
        curNewLine += 1;
      } else if (rawLine.startsWith("-") && !rawLine.startsWith("---")) {
        if (firstChanged === null) firstChanged = curNewLine;
        if (lastChanged === null) lastChanged = curNewLine;
      } else if (rawLine.startsWith(" ")) {
        // Stop expanding range once we leave the first contiguous edited hunk
        if (firstChanged !== null && lastChanged !== null && curNewLine - lastChanged > 8) {
          break;
        }
        curNewLine += 1;
      }
    }

    if (firstChanged !== null) {
      return {
        startLine: firstChanged,
        endLine: Math.max(firstChanged, lastChanged ?? firstChanged),
      };
    }
    if (hunkFallbackStart !== null) {
      return { startLine: hunkFallbackStart, endLine: hunkFallbackStart };
    }
  }

  // 3. Direct line comparison between originalContent and current content
  if (typeof content === "string" && typeof originalContent === "string" && originalContent !== content) {
    const oldLines = originalContent.split("\n");
    const newLines = content.split("\n");
    let prefix = 0;
    const minLen = Math.min(oldLines.length, newLines.length);
    while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
      prefix += 1;
    }
    let oldEnd = oldLines.length - 1;
    let newEnd = newLines.length - 1;
    while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
      oldEnd -= 1;
      newEnd -= 1;
    }
    const startLine = Math.min(newLines.length, prefix + 1);
    const endLine = Math.max(startLine, Math.min(newLines.length, newEnd + 1));
    if (startLine > 0) {
      return { startLine, endLine: Math.min(endLine, startLine + 60) };
    }
  }

  return null;
}

export function buildWorkspaceFileHref(path: string, line?: number, endLine?: number): string {
  const base = `gyra-file://${encodeURIComponent(path)}`;
  if (!line) return base;
  return endLine && endLine > line ? `${base}?line=${line}&endLine=${endLine}` : `${base}?line=${line}`;
}

const BARE_URL_OR_PATH_REGEX =
  /(https?:\/\/[^\s<>"'`]+)|((?:\/workspace\/[a-zA-Z0-9_-]+\/|\.?\/)?[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]{1,8}(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?)/g;

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const urlRe = /https?:\/\/[^\s<>"'`]+/g;
  let m = urlRe.exec(text);
  while (m) {
    const { cleanUrl } = stripTrailingUrlPunctuation(m[0]);
    const safe = sanitizeLinkHref(cleanUrl);
    if (safe && (safe.kind === "external" || safe.kind === "local_preview")) {
      seen.add(safe.safeHref);
    }
    m = urlRe.exec(text);
  }
  return Array.from(seen);
}

/**
 * Detects whenever a user prompt asks about or challenges library versions, API releases,
 * changelogs, deprecations, or current documentation (e.g., "But it's on 10.5",
 * "What's the latest Telegram Bot API version?", "Check React 19.2 changelog").
 * When true, the agent router forces tool-enabled execution and requires `web_search` / `crawl_url`
 * verification before answering rather than assuming training-cutoff knowledge is current.
 */
export function requiresLiveFactOrVersionVerification(rawPrompt: string): boolean {
  const trimmed = (rawPrompt || "").trim();
  if (!trimmed) return false;

  // 1. Direct user pushback / factual or version challenge (e.g. "But it's on 10.5", "Actually v9.2 is out")
  if (
    /\b(but\s+it'?s(\s+(?:on|at|now|already|version|v\d))?|but\s+its\s+(?:on|at|now|v?\d)|actually\s+(?:it'?s|there'?s|version|v?\d)|no,?\s+it'?s\s+(?:on|at|now|v?\d)|are\s+you\s+sure|isn'?t\s+(?:it|there)\s+(?:on|at|v?\d|a\s+new)|check\s+(?:again|the\s+docs|online|live|npm|pypi|github|changelog)|look\s+it\s+up|verify\s+(?:that|this|the\s+version|online|live)|stop\s+hallucinating|you'?re\s+hallucinating|outdated|training\s+cutoff)\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // 2. Explicit version / release / changelog / API release / current docs inquiry
  if (
    /\b(latest\s+(?:version|release|sdk|api|docs|package)|current\s+(?:version|release|docs|api)|newest\s+(?:version|release)|what\s+version|which\s+version|version\s+of|changelog|release\s+notes?|newly\s+released|just\s+released|deprecated\s+in|breaking\s+changes?\s+in|official\s+docs|current\s+docs|bot\s+api\s*\d*|api\s+version|npm\s+version|package\s+version|supported\s+in\s+v?\d)\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // 3. Explicit decimal version number (e.g. "10.5", "v4.2.1", "9.0") in questions or short follow-ups
  if (
    /\bv?\d+\.\d+(?:\.\d+)?\b/.test(trimmed) &&
    (trimmed.length <= 160 ||
      /[?]/.test(trimmed) ||
      /\b(version|release|api|sdk|lib|library|package|update|upgrade|support|feature|docs|npm|pypi|changelog|bot|react|next|node|tailwind|python|typescript|telegraf|grammy)\b/i.test(
        trimmed,
      ))
  ) {
    return true;
  }

  return false;
}

export function extractWorkspaceFilesFromText(
  text: string,
  knownFiles: Set<string>,
  projectSlug?: string,
): ResolvedWorkspaceFileRef[] {
  if (!text || knownFiles.size === 0) return [];
  const found: ResolvedWorkspaceFileRef[] = [];
  const seen = new Set<string>();
  const re = new RegExp(BARE_URL_OR_PATH_REGEX.source, "g");
  let m = re.exec(text);
  while (m) {
    if (!m[1] && m[2]) {
      const resolved = resolveWorkspaceFileToken(m[2], knownFiles, projectSlug);
      if (resolved) {
        const key = `${resolved.path}:${resolved.line ?? ""}`;
        if (!seen.has(key)) {
          seen.add(key);
          found.push(resolved);
        }
      }
    }
    m = re.exec(text);
  }
  return found;
}

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdastNode[];
}

/**
 * Remark MDAST plugin (runs after `remark-gfm`) that:
 * 1. Fixes `remark-gfm` bare autolinks so trailing punctuation like `).` or `,` is stripped
 *    from `node.url` and restored as trailing plain text (preventing broken 404 URLs).
 * 2. Auto-linkifies any remaining bare `http(s)://...` URLs and existing workspace file
 *    references (`src/server.js:12`, `app/page.tsx`, etc.) across prose, lists, and table cells.
 */
export function createRemarkSmartLinksPlugin(options: {
  knownFiles?: Set<string>;
  projectSlug?: string;
}) {
  const knownFiles = options.knownFiles ?? new Set<string>();
  const projectSlug = options.projectSlug;

  return function remarkSmartLinks() {
    return function transformer(tree: MdastNode) {
      const transformChildren = (parent: MdastNode) => {
        if (!Array.isArray(parent.children)) return;
        if (
          parent.type === "code" ||
          parent.type === "inlineCode" ||
          parent.type === "html"
        ) {
          return;
        }

        const nextChildren: MdastNode[] = [];

        for (const child of parent.children) {
          // 1. Clean trailing punctuation from remark-gfm autolinked bare URLs
          if (child.type === "link" && typeof child.url === "string") {
            const singleText =
              child.children?.length === 1 && child.children[0]?.type === "text"
                ? child.children[0].value
                : null;
            if (singleText && singleText === child.url && /^https?:\/\//i.test(child.url)) {
              const { cleanUrl, trailing } = stripTrailingUrlPunctuation(child.url);
              if (trailing && cleanUrl) {
                nextChildren.push({
                  ...child,
                  url: cleanUrl,
                  children: [{ type: "text", value: cleanUrl }],
                });
                nextChildren.push({ type: "text", value: trailing });
                continue;
              }
            }
            nextChildren.push(child);
            continue;
          }

          // 2. Do not recurse linkification inside existing links
          if (child.type === "link" || child.type === "linkReference") {
            nextChildren.push(child);
            continue;
          }

          // 3. Tokenize plain text nodes for remaining bare URLs & workspace file paths
          if (child.type === "text" && typeof child.value === "string") {
            const text = child.value;
            const re = new RegExp(BARE_URL_OR_PATH_REGEX.source, "g");
            let lastIndex = 0;
            let didMatch = false;
            let match = re.exec(text);

            while (match) {
              const fullMatch = match[0];
              const matchIndex = match.index;

              if (match[1]) {
                // Bare http(s):// URL
                const { cleanUrl, trailing } = stripTrailingUrlPunctuation(fullMatch);
                if (cleanUrl && sanitizeLinkHref(cleanUrl)) {
                  didMatch = true;
                  if (matchIndex > lastIndex) {
                    nextChildren.push({
                      type: "text",
                      value: text.slice(lastIndex, matchIndex),
                    });
                  }
                  nextChildren.push({
                    type: "link",
                    url: cleanUrl,
                    children: [{ type: "text", value: cleanUrl }],
                  });
                  if (trailing) {
                    nextChildren.push({ type: "text", value: trailing });
                  }
                  lastIndex = matchIndex + fullMatch.length;
                }
              } else if (match[2] && knownFiles.size > 0) {
                // Potential workspace file path (`src/server.js:12`)
                const prevChar = matchIndex > 0 ? text[matchIndex - 1] : " ";
                const validBoundary = /[\s([{"'`,;:]/.test(prevChar);
                if (validBoundary) {
                  const resolved = resolveWorkspaceFileToken(
                    fullMatch,
                    knownFiles,
                    projectSlug,
                  );
                  if (resolved) {
                    didMatch = true;
                    if (matchIndex > lastIndex) {
                      nextChildren.push({
                        type: "text",
                        value: text.slice(lastIndex, matchIndex),
                      });
                    }
                    nextChildren.push({
                      type: "link",
                      url: buildWorkspaceFileHref(resolved.path, resolved.line, resolved.endLine),
                      children: [{ type: "text", value: resolved.display }],
                    });
                    lastIndex = matchIndex + fullMatch.length;
                  }
                }
              }

              match = re.exec(text);
            }

            if (didMatch) {
              if (lastIndex < text.length) {
                nextChildren.push({ type: "text", value: text.slice(lastIndex) });
              }
              continue;
            }

            nextChildren.push(child);
            continue;
          }

          if (child.children) {
            transformChildren(child);
          }
          nextChildren.push(child);
        }

        parent.children = nextChildren;
      };

      transformChildren(tree);
    };
  };
}
