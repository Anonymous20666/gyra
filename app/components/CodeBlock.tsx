"use client";

import { useEffect, useRef, useState } from "react";
import {
  Braces,
  Check,
  Code2,
  Copy,
  FileCode2,
  Hash,
  Terminal,
  WrapText,
} from "lucide-react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  copyTextWithFallback,
  detectCodeLanguage,
} from "@/app/lib/coding/messageFormatting";

interface CodeBlockProps {
  language?: string;
  code: string;
  defaultWrap?: boolean;
  defaultShowLineNumbers?: boolean;
}

function LanguageGlyph({ badge }: { badge: string }) {
  if (badge === "bash" || badge === "docker") {
    return <Terminal className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={1.8} />;
  }
  if (badge === "json") {
    return <Braces className="h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={1.8} />;
  }
  if (
    badge === "js" ||
    badge === "jsx" ||
    badge === "ts" ||
    badge === "tsx" ||
    badge === "python" ||
    badge === "html" ||
    badge === "css"
  ) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-400" strokeWidth={1.8} />;
  }
  return <Code2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.8} />;
}

export default function CodeBlock({
  language,
  code,
  defaultWrap = false,
  defaultShowLineNumbers,
}: CodeBlockProps) {
  const normalizedCode = code.replace(/\n$/, "");
  const lineCount = normalizedCode.length === 0 ? 1 : normalizedCode.split("\n").length;

  const [copied, setCopied] = useState(false);
  const [wrapped, setWrapped] = useState(defaultWrap);
  const [lineNumbersOverride, setLineNumbersOverride] = useState<boolean | null>(
    typeof defaultShowLineNumbers === "boolean" ? defaultShowLineNumbers : null,
  );
  const copyTimerRef = useRef<number | null>(null);

  const showLineNumbers =
    lineNumbersOverride !== null ? lineNumbersOverride : lineCount > 1;

  const { badge, prismLang } = detectCodeLanguage(language, normalizedCode);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyTextWithFallback(normalizedCode);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  return (
    <div
      data-gyra-code-block="true"
      data-code-lang={badge}
      className="my-3 w-full max-w-full min-w-0 overflow-hidden rounded-lg border border-white/[0.07] bg-transparent text-zinc-100"
    >
      {/* Quiet Matte IDE Block Header Bar matching dashboard canvas */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-white/[0.06] bg-white/[0.02] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <LanguageGlyph badge={badge} />
          <span className="font-mono text-[11px] font-medium lowercase tracking-tight text-zinc-300">
            {badge}
          </span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
            {lineCount} {lineCount === 1 ? "line" : "lines"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {lineCount > 1 && (
            <button
              type="button"
              onClick={() => setLineNumbersOverride(!showLineNumbers)}
              aria-pressed={showLineNumbers}
              aria-label={showLineNumbers ? "Hide line numbers" : "Show line numbers"}
              title={showLineNumbers ? "Hide line numbers" : "Show line numbers"}
              className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium cursor-pointer transition-colors touch-manipulation ${
                showLineNumbers
                  ? "bg-white/[0.1] text-zinc-100"
                  : "text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200"
              }`}
            >
              <Hash className="h-3 w-3 shrink-0" strokeWidth={1.8} />
            </button>
          )}

          <button
            type="button"
            onClick={() => setWrapped((v) => !v)}
            aria-pressed={wrapped}
            aria-label={wrapped ? "Disable line wrap" : "Enable line wrap"}
            title={wrapped ? "Switch to horizontal scroll" : "Wrap long lines"}
            className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap touch-manipulation ${
              wrapped
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
            }`}
          >
            <WrapText className="h-3 w-3 shrink-0" strokeWidth={1.8} />
            <span>{wrapped ? "Wrapped" : "Wrap"}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            data-copy-code-btn="true"
            aria-label={copied ? "Copied code to clipboard" : "Copy code to clipboard"}
            title="Copy code"
            className={`inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap touch-manipulation focus-visible:outline-none ${
              copied
                ? "bg-emerald-500/12 text-emerald-300"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 shrink-0 text-emerald-400" strokeWidth={2.25} />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Contained Dual-Axis Scroll Body (strictly max-h-[420px] + overflow-x/y auto) */}
      <div
        data-code-scroll-body="true"
        className={`gyra-code-scroll w-full max-w-full ${
          wrapped ? "overflow-x-hidden" : "overflow-x-auto"
        }`}
      >
        <SyntaxHighlighter
          language={prismLang}
          style={oneDark}
          showLineNumbers={showLineNumbers}
          wrapLongLines={wrapped}
          lineNumberStyle={{
            userSelect: "none",
            WebkitUserSelect: "none",
            minWidth: "2.25em",
            paddingRight: "0.85em",
            color: "rgba(148, 163, 184, 0.4)",
            textAlign: "right",
            fontVariantNumeric: "tabular-nums",
          }}
          customStyle={{
            margin: 0,
            padding: "0.8rem 0.95rem",
            background: "transparent",
            fontSize: "12.5px",
            lineHeight: "1.62",
            overflow: "visible",
            width: wrapped ? "100%" : "max-content",
            minWidth: "100%",
            fontFamily:
              "var(--font-gyra-mono), 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
          }}
          codeTagProps={{
            style: {
              fontFamily:
                "var(--font-gyra-mono), 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
              whiteSpace: wrapped ? "pre-wrap" : "pre",
              wordBreak: wrapped ? "break-word" : "normal",
              overflowWrap: wrapped ? "anywhere" : "normal",
            },
          }}
          PreTag="div"
        >
          {normalizedCode}
        </SyntaxHighlighter>
      </div>
    </div>
  );
}
