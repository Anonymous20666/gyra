"use client";

import { useMemo, useState } from "react";
import {
  SandpackPreview,
  SandpackProvider,
  useSandpack,
} from "@codesandbox/sandpack-react";
import {
  AlertCircle,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
} from "lucide-react";
import type { VirtualFile } from "@/src/lib/demoTypes";

const DEFAULT_STARTER_APP = `export default function App() {
  return (
    <main style={{ minHeight: "100vh", background: "#0B0B0D", color: "#F4F4F5", fontFamily: "Inter, system-ui, sans-serif", display: "grid", placeItems: "center", padding: "2rem" }}>
      <div style={{ maxWidth: 460, textAlign: "center" }}>
        <div style={{ display: "inline-block", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: "#38BDF8", marginBottom: 10 }}>
          Live App Preview Ready
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 600, margin: "0 0 10px" }}>
          Describe your app in chat
        </h1>
        <p style={{ fontSize: 14, color: "#A1A1AA", lineHeight: 1.6, margin: 0 }}>
          Every component, page, and style Vinsin writes compiles live right here so you can click, test, and refine it immediately.
        </p>
      </div>
    </main>
  );
}
`;

function SandpackErrorBar({ onFixWithAi }: { onFixWithAi?: (errMsg: string) => void }) {
  const { sandpack } = useSandpack();
  const err = sandpack.error;
  if (!err) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-950/50 px-3 py-2 text-[12px] text-rose-200">
      <div className="flex items-center gap-2 min-w-0">
        <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
        <span className="truncate">
          Preview ran into an issue: {err.message}
        </span>
      </div>
      {onFixWithAi && (
        <button
          type="button"
          onClick={() => onFixWithAi(err.message)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-400 cursor-pointer"
        >
          <Sparkles className="h-3 w-3" /> Fix with AI
        </button>
      )}
    </div>
  );
}

/**
 * Trusted browser-compiled Live App Preview powered by @codesandbox/sandpack-react.
 * Automatically mounts the active workspace's real React/TSX/HTML/CSS files into a
 * live sandboxed iframe with viewport toggles and 1-click "Fix with AI" error recovery.
 */
export function SandpackLivePreview({
  files,
  onFixWithAi,
}: {
  files: Record<string, VirtualFile>;
  onFixWithAi?: (errorMsg: string) => void;
}) {
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [reloadKey, setReloadKey] = useState(0);

  const sandpackFiles = useMemo(() => {
    const mapped: Record<string, string> = {};
    const entries = Object.values(files);

    // Find a React entry component if one exists in the workspace
    const reactEntry =
      entries.find((f) => /(^|\/)(App|page)\.(tsx|jsx|ts|js)$/.test(f.path)) ??
      entries.find((f) => f.path.endsWith(".tsx") || f.path.endsWith(".jsx"));

    if (reactEntry && reactEntry.content.trim().length > 0) {
      mapped["/App.tsx"] = reactEntry.content;
    } else {
      mapped["/App.tsx"] = DEFAULT_STARTER_APP;
    }

    for (const file of entries) {
      const clean = `/${file.path.replace(/^\/+/, "")}`;
      if (clean !== "/App.tsx" && clean !== "/package.json") {
        mapped[clean] = file.content;
      }
    }

    return mapped;
  }, [files]);

  const widthClass =
    viewport === "mobile"
      ? "max-w-[390px]"
      : viewport === "tablet"
        ? "max-w-[768px]"
        : "max-w-full";

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#09090B]">
      {/* Clean Preview Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#101013] px-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
          <span className="truncate font-mono text-[11px] text-zinc-300">
            Live App Preview
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className="flex rounded-lg border border-white/[0.08] bg-[#0A0A0D] p-0.5">
            {(
              [
                ["desktop", Monitor, "Desktop"],
                ["tablet", Tablet, "Tablet"],
                ["mobile", Smartphone, "Mobile"],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                title={`${label} viewport`}
                aria-label={`${label} viewport`}
                className={`rounded-md p-1 transition-colors cursor-pointer ${
                  viewport === id
                    ? "bg-white/12 text-white"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            title="Reload preview"
            aria-label="Reload preview"
            className="rounded-lg border border-white/[0.08] bg-[#0A0A0D] p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <SandpackProvider
        key={reloadKey}
        template="react-ts"
        theme="dark"
        files={sandpackFiles}
        customSetup={{
          dependencies: {
            "lucide-react": "latest",
          },
        }}
        options={{
          externalResources: ["https://cdn.tailwindcss.com"],
          recompileMode: "delayed",
          recompileDelay: 400,
        }}
        className="flex min-h-0 flex-1 flex-col"
        style={{ height: "100%", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
      >
        <SandpackErrorBar onFixWithAi={onFixWithAi} />
        <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-[#070709] p-2">
          <div
            className={`flex h-full min-h-0 w-full flex-col ${widthClass} overflow-hidden rounded-xl border border-white/[0.08] bg-[#0B0B0D] transition-all duration-200`}
          >
            <SandpackPreview
              showNavigator={false}
              showOpenInCodeSandbox={false}
              showRefreshButton={false}
              style={{ height: "100%", width: "100%", flex: 1, minHeight: 0 }}
            />
          </div>
        </div>
      </SandpackProvider>
    </div>
  );
}
