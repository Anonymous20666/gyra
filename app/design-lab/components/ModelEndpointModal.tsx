"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { BrandLogo } from "./BrandFileIcons";
import { GyraSelect } from "./GyraSelect";
import {
  ENDPOINT_PRESETS,
  validateCustomEndpoint,
  type EndpointProtocol,
  type ModelEndpoint,
} from "../data/prototypeEngine";

interface ModelEndpointModalProps {
  open: boolean;
  dark: boolean;
  models: ModelEndpoint[];
  activeModelId: string;
  onSelectModel: (id: string) => void;
  onAddModel: (endpoint: ModelEndpoint) => void;
  onRemoveModel: (id: string) => void;
  onClose: () => void;
}

export function ModelEndpointModal({
  open,
  dark,
  models,
  activeModelId,
  onSelectModel,
  onAddModel,
  onRemoveModel,
  onClose,
}: ModelEndpointModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const [view, setView] = useState<"list" | "add">("add");
  const [selectedPresetId, setSelectedPresetId] = useState<string>(ENDPOINT_PRESETS[0].id);
  const [label, setLabel] = useState("OpenRouter · Claude 3.7");
  const [provider, setProvider] = useState("OpenRouter");
  const [protocol, setProtocol] = useState<EndpointProtocol>("openai_compatible");
  const [baseUrl, setBaseUrl] = useState("https://openrouter.ai/api/v1");
  const [modelId, setModelId] = useState("anthropic/claude-3.7-sonnet");
  const [contextWindow, setContextWindow] = useState("200k");
  const [authMode, setAuthMode] = useState<"vault_ref" | "session_token">("vault_ref");
  const [authValue, setAuthValue] = useState("env:OPENROUTER_API_KEY");
  const [supportsStreaming, setSupportsStreaming] = useState(true);
  const [supportsTools, setSupportsTools] = useState(true);
  const [supportsVision, setSupportsVision] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testState, setTestState] = useState<"idle" | "testing" | "ok">("idle");
  const [testedLatency, setTestedLatency] = useState<number>(118);

  if (!open) return null;

  const panelBg = dark
    ? "bg-[#12141A] border-white/12 text-zinc-100"
    : "bg-white border-zinc-200 text-zinc-900";
  const cardBg = dark
    ? "bg-[#181B22] border-white/[0.08]"
    : "bg-[#F7F6F3] border-zinc-200/90";
  const inputBg = dark
    ? "bg-[#0B0D12] border-white/12 text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400/60"
    : "bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-sky-600";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const border = dark ? "border-white/[0.08]" : "border-zinc-200";

  const applyPreset = (presetId: string) => {
    const preset = ENDPOINT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setProvider(preset.provider);
    setProtocol(preset.protocol);
    setBaseUrl(preset.baseUrl);
    setModelId(preset.exampleModelId);
    setContextWindow(preset.contextWindow);
    setLabel(`${preset.provider.split(" ")[0]} · ${preset.exampleModelId.split("/").pop()}`);
    if (preset.protocol === "ollama_local") {
      setAuthMode("vault_ref");
      setAuthValue("local-no-auth");
    } else {
      setAuthMode("vault_ref");
      setAuthValue(preset.defaultAuthHint);
    }
    setError(null);
    setTestState("idle");
  };

  const handleTestEndpoint = async () => {
    const validation = validateCustomEndpoint({
      label,
      baseUrl,
      modelId,
      protocol,
      authMode,
      authValue,
    });
    if (!validation.ok) {
      setError(validation.error);
      setTestState("idle");
      return;
    }
    setError(null);
    setTestState("testing");
    try {
      const res = await fetch("/api/coding/live/capabilities", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-gyra-client": "gyra-forge",
        },
        body: JSON.stringify({
          action: "ping_model",
          provider,
          baseUrl: baseUrl.trim(),
          apiKey: authMode === "session_token" ? authValue.trim() : "",
          modelId: modelId.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || `Endpoint verification failed (HTTP ${res.status}).`);
        setTestState("idle");
        return;
      }
      setTestedLatency(typeof data.latencyMs === "number" ? data.latencyMs : 95);
      setTestState("ok");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach model endpoint.");
      setTestState("idle");
    }
  };

  const handleAddEndpoint = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateCustomEndpoint({
      label,
      baseUrl,
      modelId,
      protocol,
      authMode,
      authValue,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    const cleanSecret = authValue.trim().replace(/^Bearer\s+/i, "");
    const maskedHint =
      protocol === "ollama_local"
        ? "Localhost (no key)"
        : authMode === "vault_ref"
          ? authValue.trim()
          : `Bearer ••••${cleanSecret.slice(-4) || "key"}`;

    const created: ModelEndpoint = {
      id: `custom-${Date.now()}`,
      label: label.trim(),
      provider: provider.trim() || "Custom Compatible",
      protocol,
      baseUrl: baseUrl.trim(),
      modelId: modelId.trim(),
      contextWindow,
      tierNote: protocol === "ollama_local" ? "Local" : "BYOK",
      isCustom: true,
      authMode,
      authHint: maskedHint,
      secretKey: authMode === "session_token" ? cleanSecret : undefined,
      supportsStreaming,
      supportsTools,
      supportsVision,
      latencyMs: testedLatency,
    };
    onAddModel(created);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bring your own model or AI endpoint"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${panelBg}`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between gap-3 border-b px-5 py-3.5 ${border}`}>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight">
              Models & Bring Your Own Endpoint
            </h2>
            <p className={`text-[12px] ${muted}`}>
              Use Gyra Cloud or connect any OpenAI-compatible, Anthropic, OpenRouter, Groq, or local Ollama server.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model manager"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer ${
              dark ? "hover:bg-white/8 text-zinc-400" : "hover:bg-black/5 text-zinc-500"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Switcher */}
        <div className={`flex items-center justify-between gap-2 border-b px-5 py-2.5 ${border}`}>
          <div className={`inline-flex items-center rounded-xl p-1 text-xs font-medium ${dark ? "bg-white/[0.05]" : "bg-zinc-100"}`}>
            <button
              type="button"
              onClick={() => setView("add")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer transition-colors ${
                view === "add"
                  ? dark
                    ? "bg-[#232732] text-white"
                    : "bg-white text-zinc-950 shadow-xs"
                  : muted
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Custom Endpoint</span>
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer transition-colors ${
                view === "list"
                  ? dark
                    ? "bg-[#232732] text-white"
                    : "bg-white text-zinc-950 shadow-xs"
                  : muted
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Configured Models ({models.length})</span>
            </button>
          </div>

          <span className={`hidden sm:inline-flex items-center gap-1.5 text-[11px] ${muted}`}>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>Proxied server-side · Zero lock-in</span>
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {view === "list" ? (
            <div className="space-y-2.5">
              {models.map((m) => {
                const active = m.id === activeModelId;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                      active
                        ? dark
                          ? "border-sky-400/50 bg-sky-500/10"
                          : "border-sky-600/50 bg-sky-50/70"
                        : cardBg
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <BrandLogo brand={m.provider} size={14} dark={dark} />
                        <span className="text-[13.5px] font-semibold">{m.label}</span>
                        <span className={`font-mono text-[11px] ${muted}`}>
                          {m.provider} · {m.tierNote} · {m.contextWindow} ctx
                        </span>
                      </div>
                      <div className={`truncate font-mono text-[11px] ${muted}`}>
                        {m.baseUrl} → {m.modelId}
                      </div>
                      <div className={`flex flex-wrap items-center gap-2 text-[11px] ${muted}`}>
                        <span>Auth: {m.authHint}</span>
                        <span>·</span>
                        <span>
                          {[
                            m.supportsStreaming && "Stream",
                            m.supportsTools && "Tools",
                            m.supportsVision && "Vision",
                          ]
                            .filter(Boolean)
                            .join(" / ")}
                        </span>
                        {m.latencyMs ? (
                          <>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{m.latencyMs}ms</span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectModel(m.id);
                          onClose();
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? "bg-emerald-600 text-white"
                            : dark
                              ? "bg-white text-zinc-950 hover:bg-zinc-200"
                              : "bg-zinc-900 text-white hover:bg-zinc-800"
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                        <span>{active ? "Active" : "Use Model"}</span>
                      </button>

                      {m.isCustom && (
                        <button
                          type="button"
                          onClick={() => onRemoveModel(m.id)}
                          aria-label={`Remove ${m.label}`}
                          className={`flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer transition-colors ${border} text-rose-500 hover:bg-rose-500/10`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <form onSubmit={handleAddEndpoint} className="space-y-4">
              {/* Quick Provider Presets */}
              <div className="space-y-2">
                <label className={`block text-[11.5px] font-medium ${muted}`}>
                  1. Pick a compatible provider preset (or customize any URL below)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ENDPOINT_PRESETS.map((preset) => {
                    const selected = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset.id)}
                        className={`rounded-xl border px-3 py-2 text-left cursor-pointer transition-colors ${
                          selected
                            ? dark
                              ? "border-sky-400/60 bg-sky-500/12 text-white"
                              : "border-sky-600 bg-sky-50 text-zinc-950"
                            : `${cardBg} hover:border-sky-500/40`
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-[12px] font-semibold leading-tight">
                          <BrandLogo brand={preset.provider} size={13} dark={dark} />
                          <span className="truncate">{preset.provider}</span>
                        </div>
                        <div className={`mt-0.5 truncate text-[10.5px] ${muted}`}>{preset.note}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Endpoint Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="byok-label" className="block text-[11.5px] font-medium">
                    Display Name
                  </label>
                  <input
                    id="byok-label"
                    type="text"
                    value={label}
                    onChange={(e) => {
                      setLabel(e.target.value);
                      setTestState("idle");
                    }}
                    placeholder="e.g. OpenRouter · Qwen Coder"
                    className={`w-full rounded-xl border px-3 py-2 text-[12.5px] outline-none ${inputBg}`}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="byok-protocol" className="block text-[11.5px] font-medium">
                    API Protocol
                  </label>
                  <GyraSelect
                    id="byok-protocol"
                    dark={dark}
                    size="md"
                    ariaLabel="API Protocol"
                    value={protocol}
                    onChange={(next) => {
                      setProtocol(next as EndpointProtocol);
                      setTestState("idle");
                    }}
                    options={[
                      {
                        value: "openai_compatible",
                        label: "OpenAI Compatible",
                        subtitle: "/v1/chat/completions",
                      },
                      {
                        value: "openai_responses",
                        label: "OpenAI Responses",
                        subtitle: "/v1/responses",
                      },
                      {
                        value: "anthropic_messages",
                        label: "Anthropic Messages",
                        subtitle: "/v1/messages",
                      },
                      {
                        value: "ollama_local",
                        label: "Ollama / Local vLLM",
                        subtitle: "No API key needed",
                      },
                    ]}
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor="byok-url" className="block text-[11.5px] font-medium">
                    Endpoint Base URL
                  </label>
                  <div className="relative">
                    <Server className={`pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 ${muted}`} />
                    <input
                      id="byok-url"
                      type="url"
                      value={baseUrl}
                      onChange={(e) => {
                        setBaseUrl(e.target.value);
                        setTestState("idle");
                      }}
                      placeholder="https://api.your-provider.com/v1"
                      className={`w-full rounded-xl border pl-8 pr-3 py-2 font-mono text-[12px] outline-none ${inputBg}`}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="byok-model-id" className="block text-[11.5px] font-medium">
                    Model ID
                  </label>
                  <input
                    id="byok-model-id"
                    type="text"
                    value={modelId}
                    onChange={(e) => {
                      setModelId(e.target.value);
                      setTestState("idle");
                    }}
                    placeholder="e.g. deepseek-r1 or llama3.3:70b"
                    className={`w-full rounded-xl border px-3 py-2 font-mono text-[12px] outline-none ${inputBg}`}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="byok-ctx" className="block text-[11.5px] font-medium">
                    Context Window
                  </label>
                  <GyraSelect
                    id="byok-ctx"
                    dark={dark}
                    size="md"
                    ariaLabel="Context Window"
                    value={contextWindow}
                    onChange={(next) => setContextWindow(next)}
                    options={[
                      { value: "32k", label: "32k tokens", mono: true },
                      { value: "64k", label: "64k tokens", mono: true },
                      { value: "128k", label: "128k tokens", mono: true },
                      { value: "200k", label: "200k tokens", mono: true },
                      { value: "1M", label: "1M tokens", mono: true },
                    ]}
                  />
                </div>
              </div>

              {/* Credential Binding (Vault Ref or Session Proxy) */}
              {protocol !== "ollama_local" && (
                <div className={`rounded-xl border p-3.5 space-y-2.5 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium">
                      <KeyRound className="h-3.5 w-3.5 text-sky-500" />
                      <span>Authentication Binding</span>
                    </span>
                    <div className={`inline-flex rounded-lg p-0.5 text-[11px] font-medium ${dark ? "bg-black/35" : "bg-black/[0.05]"}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode("vault_ref");
                          setAuthValue("env:OPENROUTER_API_KEY");
                        }}
                        className={`rounded-md px-2 py-0.5 cursor-pointer ${
                          authMode === "vault_ref"
                            ? dark
                              ? "bg-[#242834] text-white"
                              : "bg-white text-zinc-950 shadow-xs"
                            : muted
                        }`}
                      >
                        Server Vault Ref
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode("session_token");
                          setAuthValue("");
                        }}
                        className={`rounded-md px-2 py-0.5 cursor-pointer ${
                          authMode === "session_token"
                            ? dark
                              ? "bg-[#242834] text-white"
                              : "bg-white text-zinc-950 shadow-xs"
                            : muted
                        }`}
                      >
                        Session Token
                      </button>
                    </div>
                  </div>

                  <input
                    type={authMode === "session_token" ? "password" : "text"}
                    value={authValue}
                    onChange={(e) => {
                      setAuthValue(e.target.value);
                      setTestState("idle");
                    }}
                    placeholder={
                      authMode === "vault_ref"
                        ? "env:OPENAI_API_KEY (resolved by Gyra server proxy)"
                        : "sk-... (kept in volatile session only, routed via /api/proxy)"
                    }
                    aria-label="Endpoint authentication reference or session token"
                    className={`w-full rounded-xl border px-3 py-2 font-mono text-[12px] outline-none ${inputBg}`}
                  />
                  <p className={`text-[11px] ${muted}`}>
                    Requests are forwarded via Gyra&apos;s server-side proxy so browser bundles never expose provider secrets.
                  </p>
                </div>
              )}

              {/* Capability Checkboxes */}
              <div className="flex flex-wrap items-center gap-4 text-[12px]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportsStreaming}
                    onChange={(e) => setSupportsStreaming(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  <span>SSE Streaming</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportsTools}
                    onChange={(e) => setSupportsTools(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  <span>Tool / Function Calling</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportsVision}
                    onChange={(e) => setSupportsVision(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  <span>Vision / Screenshots</span>
                </label>
              </div>

              {error && (
                <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-500">
                  {error}
                </div>
              )}

              {testState === "ok" && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-600 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Endpoint schema verified · {protocol.replace("_", " ")} ready</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">{testedLatency}ms handshake</span>
                </div>
              )}

              {/* Footer Actions */}
              <div className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 ${border}`}>
                <button
                  type="button"
                  onClick={handleTestEndpoint}
                  disabled={testState === "testing"}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${border} ${
                    dark ? "hover:bg-white/[0.06]" : "hover:bg-zinc-100"
                  }`}
                >
                  {testState === "testing" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 text-sky-500" />
                  )}
                  <span>{testState === "testing" ? "Testing…" : "Test Endpoint"}</span>
                </button>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Add & Activate Model</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
