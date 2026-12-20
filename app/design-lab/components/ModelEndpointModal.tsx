"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { BrandLogo } from "./BrandFileIcons";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import {
  ENDPOINT_PRESETS,
  formatReasoningEffortLabel,
  getProviderEffortLevels,
  type EndpointProtocol,
  type ModelEndpoint,
} from "../data/prototypeEngine";

interface DiscoveredModelItem {
  id: string;
  label: string;
  ownedBy?: string;
  supportedEfforts?: string[];
  recommended?: boolean;
}

interface DiscoveryResponse {
  ok?: boolean;
  reachable?: boolean;
  requiresKeyForList?: boolean;
  normalizedUrl?: string;
  detectedProvider?: string;
  protocol?: EndpointProtocol;
  latencyMs?: number;
  models?: DiscoveredModelItem[];
  source?: "live" | "catalog";
  hint?: string;
  error?: string;
}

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

  const [view, setView] = useState<"add" | "list">("add");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const [baseUrl, setBaseUrl] = useState<string>("");
  const [detectedProvider, setDetectedProvider] = useState<string>("Custom AI");
  const [protocol, setProtocol] = useState<EndpointProtocol>("openai_compatible");

  // Step 1: URL verify & model discovery state
  const [verifyingUrl, setVerifyingUrl] = useState(false);
  const [urlVerified, setUrlVerified] = useState(false);
  const [requiresKeyForList, setRequiresKeyForList] = useState(false);
  const [verifiedLatency, setVerifiedLatency] = useState<number | null>(null);
  const [urlHint, setUrlHint] = useState<string | null>(null);
  const [modelsSource, setModelsSource] = useState<"live" | "catalog">("catalog");
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModelItem[]>([]);

  // Step 2: Selected model & search filter
  const [modelSearch, setModelSearch] = useState("");
  const [selectedModelId, setSelectedModelId] = useState("");
  const [selectedModelLabel, setSelectedModelLabel] = useState("");
  const [modelListExpanded, setModelListExpanded] = useState(true);
  const [reasoningEffort, setReasoningEffort] = useState<string>("auto");

  // Step 3: API Key
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [keyVerified, setKeyVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifySeqRef = useRef(0);
  const autoDiscoverTimerRef = useRef<number | null>(null);
  const lastProbedSignatureRef = useRef<string>("");

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return discoveredModels;
    return discoveredModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        (m.ownedBy ? m.ownedBy.toLowerCase().includes(q) : false),
    );
  }, [discoveredModels, modelSearch]);

  const selectedDiscoveredModel = useMemo(
    () => discoveredModels.find((m) => m.id === selectedModelId),
    [discoveredModels, selectedModelId],
  );

  const availableEffortLevels = useMemo(
    () =>
      getProviderEffortLevels(
        selectedModelId,
        selectedDiscoveredModel?.ownedBy || detectedProvider,
        selectedDiscoveredModel?.supportedEfforts,
      ),
    [selectedModelId, selectedDiscoveredModel, detectedProvider],
  );

  useEffect(() => {
    if (!availableEffortLevels.includes(reasoningEffort)) {
      setReasoningEffort("auto");
    }
  }, [availableEffortLevels, reasoningEffort]);

  const isLocalEndpoint =
    protocol === "ollama_local" ||
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i.test(baseUrl.trim());

  const runVerifyUrl = async (urlToVerify: string, keyOverride?: string) => {
    const cleanUrl = urlToVerify.trim();
    if (!cleanUrl) {
      setError("Paste an API URL first (for example https://api.openai.com/v1).");
      return;
    }
    const cleanKey = (keyOverride ?? apiKey).trim();
    lastProbedSignatureRef.current = `${cleanUrl}::${cleanKey}`;
    const seq = ++verifySeqRef.current;
    setError(null);
    setVerifyingUrl(true);
    setKeyVerified(false);

    try {
      const res = await fetch("/api/coding/live/capabilities", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          action: "discover_models",
          baseUrl: cleanUrl,
          apiKey: cleanKey,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DiscoveryResponse;
      if (seq !== verifySeqRef.current) return;

      if (data.normalizedUrl) {
        setBaseUrl(data.normalizedUrl);
        lastProbedSignatureRef.current = `${data.normalizedUrl}::${cleanKey}`;
      }
      if (data.detectedProvider) setDetectedProvider(data.detectedProvider);
      if (data.protocol) setProtocol(data.protocol);

      const list = Array.isArray(data.models) ? data.models : [];
      setDiscoveredModels(list);
      setModelsSource(data.source === "live" ? "live" : "catalog");
      setRequiresKeyForList(Boolean(data.requiresKeyForList));
      setVerifiedLatency(typeof data.latencyMs === "number" ? data.latencyMs : null);

      if (!res.ok || !data.ok) {
        setUrlVerified(Boolean(data.reachable));
        setUrlHint(null);
        setError(data.error || "Could not verify that URL. Check the address and try again.");
        if (list.length > 0 && !selectedModelId) {
          setSelectedModelId(list[0].id);
          setSelectedModelLabel(list[0].label);
        }
        return;
      }

      setUrlVerified(true);
      setUrlHint(data.hint || null);
      if (cleanKey && data.source === "live") {
        setKeyVerified(true);
      }

      // Auto-select recommended / first model if none selected or previous model isn't in new list
      if (list.length > 0) {
        setModelListExpanded(true);
        const keepCurrent = list.find((m) => m.id === selectedModelId);
        if (!keepCurrent) {
          const rec = list.find((m) => m.recommended) ?? list[0];
          setSelectedModelId(rec.id);
          setSelectedModelLabel(rec.label);
        }
      }
    } catch (err) {
      if (seq !== verifySeqRef.current) return;
      setUrlVerified(false);
      setError(err instanceof Error ? err.message : "Could not reach that URL.");
    } finally {
      if (seq === verifySeqRef.current) {
        setVerifyingUrl(false);
      }
    }
  };

  // Auto-discover models whenever a valid URL is entered/pasted OR when an API key is pasted/entered!
  useEffect(() => {
    if (!open || view !== "add") return;
    const cleanUrl = baseUrl.trim();
    const cleanKey = apiKey.trim();
    const looksValidUrl =
      /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(cleanUrl) ||
      /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/.*)?$/i.test(cleanUrl);
    if (!looksValidUrl) return;

    const sig = `${cleanUrl}::${cleanKey}`;
    if (sig === lastProbedSignatureRef.current) return;

    // Avoid firing mid-typing a tiny 1-5 char key snippet; fire immediately once key is empty (URL probe) or >= 10 chars
    if (cleanKey.length > 0 && cleanKey.length < 10) return;

    if (autoDiscoverTimerRef.current !== null) {
      window.clearTimeout(autoDiscoverTimerRef.current);
    }
    autoDiscoverTimerRef.current = window.setTimeout(() => {
      autoDiscoverTimerRef.current = null;
      void runVerifyUrl(cleanUrl, cleanKey);
    }, 360);

    return () => {
      if (autoDiscoverTimerRef.current !== null) {
        window.clearTimeout(autoDiscoverTimerRef.current);
        autoDiscoverTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, view, baseUrl, apiKey]);

  const handleSelectCompany = (presetId: string) => {
    if (presetId === "custom") {
      setSelectedPresetId("custom");
      setBaseUrl("");
      setDetectedProvider("Custom AI");
      setProtocol("openai_compatible");
      setUrlVerified(false);
      setRequiresKeyForList(false);
      setVerifiedLatency(null);
      setUrlHint(null);
      setDiscoveredModels([]);
      setSelectedModelId("");
      setSelectedModelLabel("");
      setModelSearch("");
      setError(null);
      lastProbedSignatureRef.current = "";
      return;
    }
    const preset = ENDPOINT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setBaseUrl(preset.baseUrl);
    setDetectedProvider(preset.provider);
    setProtocol(preset.protocol);
    setModelSearch("");
    setSelectedModelId(preset.exampleModelId);
    setSelectedModelLabel(preset.exampleModelId);
    setError(null);
    void runVerifyUrl(preset.baseUrl);
  };

  const handleTestKey = async () => {
    const cleanModel = selectedModelId.trim();
    if (!baseUrl.trim()) {
      setError("Enter and verify an API URL first.");
      return;
    }
    if (!cleanModel) {
      setError("Pick a model first.");
      return;
    }
    if (!isLocalEndpoint && !apiKey.trim()) {
      setError("Paste your API key to test it.");
      return;
    }
    setError(null);
    setTestingKey(true);
    try {
      const res = await fetch("/api/coding/live/capabilities", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          action: "ping_model",
          provider: detectedProvider.toLowerCase(),
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          modelId: cleanModel,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setKeyVerified(false);
        setError(data.error || "API key test failed. Double-check your key and selected model.");
        return;
      }
      setVerifiedLatency(typeof data.latencyMs === "number" ? data.latencyMs : verifiedLatency);
      setKeyVerified(true);
    } catch (err) {
      setKeyVerified(false);
      setError(err instanceof Error ? err.message : "Could not reach endpoint.");
    } finally {
      setTestingKey(false);
    }
  };

  const handleConnectModel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = baseUrl.trim();
    const cleanModel = selectedModelId.trim();
    const cleanKey = apiKey.trim().replace(/^Bearer\s+/i, "");

    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      setError("Paste a valid API URL starting with https:// (or http://localhost for local).");
      return;
    }
    if (!cleanModel) {
      setError("Select a model (or type a model ID) before connecting.");
      return;
    }
    if (!isLocalEndpoint && !cleanKey) {
      setError("Paste your API key to connect this model.");
      return;
    }

    const shortModelName =
      selectedModelLabel && selectedModelLabel !== cleanModel
        ? selectedModelLabel
        : cleanModel.split("/").pop() || cleanModel;
    const providerShort = detectedProvider.split(" ")[0] || "Custom";
    const displayLabel = shortModelName.toLowerCase().includes(providerShort.toLowerCase())
      ? shortModelName
      : `${providerShort} · ${shortModelName}`;

    const created: ModelEndpoint = {
      id: `custom-${Date.now()}`,
      label: displayLabel,
      provider: detectedProvider || "Custom AI",
      protocol: isLocalEndpoint ? "ollama_local" : protocol,
      baseUrl: cleanUrl.replace(/\/+$/, ""),
      modelId: cleanModel,
      contextWindow: "128k",
      tierNote:
        reasoningEffort && reasoningEffort !== "auto"
          ? formatReasoningEffortLabel(reasoningEffort)
          : isLocalEndpoint
            ? "Local"
            : "API",
      isCustom: true,
      authMode: isLocalEndpoint ? "vault_ref" : "session_token",
      authHint: isLocalEndpoint
        ? "Local (no key)"
        : `••••${cleanKey.slice(-4) || "key"}`,
      secretKey: isLocalEndpoint ? undefined : cleanKey,
      supportsStreaming: true,
      supportsTools: true,
      supportsVision: /gpt-4|gpt-5|gpt-6|o3|o4|claude|gemini|grok|vision|vl|pixtral/i.test(
        cleanModel,
      ),
      latencyMs: verifiedLatency ?? 120,
      reasoningEffort,
      supportedEfforts: availableEffortLevels,
    };

    onAddModel(created);
    onClose();
  };

  if (!open) return null;

  const panelBg = dark
    ? "bg-[#111216] border-white/[0.1] text-zinc-100"
    : "bg-white border-zinc-200 text-zinc-900";
  const cardBg = dark
    ? "bg-[#16181E] border-white/[0.08]"
    : "bg-[#F7F6F2] border-zinc-200";
  const inputBg = dark
    ? "bg-[#0B0C10] border-white/[0.1] text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.28]"
    : "bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const border = dark ? "border-white/[0.08]" : "border-zinc-200";
  const presetMeta = ENDPOINT_PRESETS.find((p) => p.id === selectedPresetId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Model Providers"
        data-testid="model-connector-modal"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${panelBg}`}
      >
        {/* Clean Minimal Header */}
        <div className={`flex items-center justify-between gap-3 border-b px-5 py-3.5 ${border}`}>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight">Model Providers</h2>
            <p className={`text-[12px] ${muted}`}>
              Paste any AI API URL, pick an available model, and add your API key.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model connector"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer transition-colors ${
              dark ? "hover:bg-white/[0.08] text-zinc-400" : "hover:bg-black/[0.05] text-zinc-500"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Simple 2-Tab Bar */}
        <div className={`flex items-center justify-between gap-2 border-b px-5 py-2.5 ${border}`}>
          <div
            className={`inline-flex items-center rounded-xl p-1 text-xs font-medium ${
              dark ? "bg-white/[0.04]" : "bg-zinc-100"
            }`}
          >
            <button
              type="button"
              onClick={() => setView("add")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer transition-colors ${
                view === "add"
                  ? dark
                    ? "bg-[#22252E] text-white"
                    : "bg-white text-zinc-950 shadow-xs"
                  : muted
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Model</span>
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 cursor-pointer transition-colors ${
                view === "list"
                  ? dark
                    ? "bg-[#22252E] text-white"
                    : "bg-white text-zinc-950 shadow-xs"
                  : muted
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>My Models ({models.length})</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {view === "list" ? (
            <div className="space-y-2">
              {models.map((m) => {
                const active = m.id === activeModelId;
                return (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                      active
                        ? dark
                          ? "border-white/[0.22] bg-white/[0.06]"
                          : "border-zinc-400 bg-zinc-100/80"
                        : cardBg
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <BrandLogo brand={m.provider} size={14} dark={dark} />
                        <span className="truncate text-[13px] font-medium">{m.label}</span>
                        <span className={`shrink-0 font-mono text-[10.5px] ${muted}`}>
                          {m.isCustom ? m.provider : "Vinsin Cloud"}
                        </span>
                      </div>
                      <div className={`mt-0.5 truncate font-mono text-[11px] ${muted}`}>
                        {m.isCustom ? `${m.modelId} · ${m.authHint}` : `${m.tierNote} · ${m.contextWindow}`}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {active ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          <Check className="h-3 w-3" />
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectModel(m.id);
                            onClose();
                          }}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${border} ${
                            dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                          }`}
                        >
                          Use
                        </button>
                      )}
                      {m.isCustom && (
                        <button
                          type="button"
                          onClick={() => onRemoveModel(m.id)}
                          aria-label={`Remove ${m.label}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                            dark
                              ? "border-rose-500/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                              : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <form onSubmit={handleConnectModel} className="space-y-4">
              {/* Quick Company Chips (14+ AI companies + Custom URL) */}
              <div>
                <div className={`mb-2 text-[11.5px] font-medium ${muted}`}>
                  Pick a provider or paste any custom API URL
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ENDPOINT_PRESETS.map((preset) => {
                    const selected = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`provider-chip-${preset.id}`}
                        onClick={() => handleSelectCompany(preset.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                          selected
                            ? dark
                              ? "border-white/[0.28] bg-white/[0.1] text-white"
                              : "border-zinc-900 bg-zinc-900 text-white"
                            : `${cardBg} ${muted} hover:text-current`
                        }`}
                      >
                        <BrandLogo brand={preset.provider} size={12} dark={dark && !selected ? true : selected ? true : dark} />
                        <span>{preset.provider}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    data-testid="provider-chip-custom"
                    onClick={() => handleSelectCompany("custom")}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                      selectedPresetId === "custom"
                        ? dark
                          ? "border-white/[0.28] bg-white/[0.1] text-white"
                          : "border-zinc-900 bg-zinc-900 text-white"
                        : `${cardBg} ${muted} hover:text-current`
                    }`}
                  >
                    <Globe className="h-3 w-3" />
                    <span>Custom URL</span>
                  </button>
                </div>
              </div>

              {/* STEP 1: Paste API URL (auto-verifies & discovers models on paste) */}
              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-[12px] font-medium">
                  <span>1. API URL</span>
                  {urlVerified && (
                    <span
                      data-testid="url-verified-badge"
                      className="inline-flex items-center gap-1 text-[11px] font-normal text-emerald-400"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>
                        Verified
                        {verifiedLatency ? ` · ${verifiedLatency}ms` : ""}
                        {discoveredModels.length > 0
                          ? ` · ${discoveredModels.length} ${modelsSource === "live" ? "live " : ""}models`
                          : ""}
                      </span>
                    </span>
                  )}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    data-testid="connector-url-input"
                    value={baseUrl}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setBaseUrl(nextVal);
                      const matchedPreset = ENDPOINT_PRESETS.find(
                        (p) => p.baseUrl.toLowerCase() === nextVal.trim().toLowerCase(),
                      );
                      setSelectedPresetId(matchedPreset ? matchedPreset.id : nextVal.trim() ? "custom" : "");
                      setUrlVerified(false);
                      setRequiresKeyForList(false);
                      setUrlHint(null);
                      setError(null);
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData("text/plain")?.trim();
                      if (pasted && /^https?:\/\//i.test(pasted)) {
                        window.setTimeout(() => void runVerifyUrl(pasted, apiKey), 40);
                      }
                    }}
                    placeholder="https://api.openai.com/v1"
                    className={`min-w-0 flex-1 rounded-xl border px-3 py-2 font-mono text-[12px] outline-none transition-colors ${inputBg}`}
                  />
                  <button
                    type="button"
                    data-testid="connector-verify-url-btn"
                    disabled={verifyingUrl || !baseUrl.trim()}
                    onClick={() => void runVerifyUrl(baseUrl, apiKey)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-medium cursor-pointer transition-colors disabled:opacity-50 ${border} ${
                      dark
                        ? "bg-[#1C1F27] text-zinc-100 hover:bg-[#252934]"
                        : "bg-zinc-100 text-zinc-900 hover:bg-zinc-200"
                    }`}
                  >
                    {verifyingUrl ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>{verifyingUrl ? "Checking…" : "Verify"}</span>
                  </button>
                </div>
                {urlHint && <p className={`text-[11.5px] leading-snug ${muted}`}>{urlHint}</p>}
              </div>

              {/* STEP 2: Paste API Key (auto-loads live model list immediately when URL requires auth!) */}
              {!isLocalEndpoint && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[12px] font-medium">
                      <KeyRound className="h-3.5 w-3.5 opacity-75" />
                      <span>2. API Key</span>
                    </label>
                    {apiKey.trim() && (
                      <button
                        type="button"
                        onClick={() => void runVerifyUrl(baseUrl, apiKey)}
                        disabled={verifyingUrl || !baseUrl.trim()}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors disabled:opacity-45 ${border} ${
                          dark ? "text-zinc-300 hover:bg-white/[0.06]" : "text-zinc-700 hover:bg-black/[0.04]"
                        }`}
                      >
                        <RefreshCw className={`h-2.5 w-2.5 ${verifyingUrl ? "animate-spin" : ""}`} />
                        <span>Load models</span>
                      </button>
                    )}
                  </div>
                  <div className="relative flex items-center">
                    <input
                      type={showKey ? "text" : "password"}
                      data-testid="connector-apikey-input"
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setKeyVerified(false);
                        setError(null);
                      }}
                      onPaste={(e) => {
                        const pasted = e.clipboardData?.getData("text/plain")?.trim();
                        if (pasted && baseUrl.trim()) {
                          window.setTimeout(() => void runVerifyUrl(baseUrl, pasted), 40);
                        }
                      }}
                      autoComplete="off"
                      placeholder={
                        presetMeta?.defaultAuthHint
                          ? `Paste your ${detectedProvider} API key (${presetMeta.defaultAuthHint})`
                          : "Paste your API key — models load automatically"
                      }
                      className={`w-full rounded-xl border py-2 pl-3 pr-9 font-mono text-[12px] outline-none transition-colors ${inputBg}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      aria-label={showKey ? "Hide API key" : "Show API key"}
                      className={`absolute right-2 flex h-7 w-7 items-center justify-center rounded-full cursor-pointer ${muted} hover:text-current`}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: Pick an Available Model */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[12px] font-medium">
                    {isLocalEndpoint ? "2. Select Model" : "3. Select Model"}
                  </label>
                  {verifyingUrl ? (
                    <span className={`inline-flex items-center gap-1 text-[11px] ${muted}`}>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Fetching live models…</span>
                    </span>
                  ) : selectedModelId ? (
                    <span className={`truncate max-w-[60%] font-mono text-[11px] ${muted}`}>
                      {selectedModelId}
                    </span>
                  ) : null}
                </div>

                {discoveredModels.length > 0 ? (
                  modelListExpanded ? (
                    <div className={`overflow-hidden rounded-xl border ${border} ${dark ? "bg-[#0B0C10]" : "bg-white"}`}>
                      {discoveredModels.length > 5 && (
                        <div className={`flex items-center gap-2 border-b px-3 py-1.5 ${border}`}>
                          <Search className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                          <input
                            type="text"
                            data-testid="connector-model-search"
                            value={modelSearch}
                            onChange={(e) => setModelSearch(e.target.value)}
                            placeholder={`Search ${discoveredModels.length} ${modelsSource === "live" ? "live " : ""}models…`}
                            className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-zinc-500"
                          />
                          {modelSearch && (
                            <button
                              type="button"
                              onClick={() => setModelSearch("")}
                              className={`text-[11px] cursor-pointer ${muted} hover:text-current`}
                            >
                              Clear
                            </button>
                          )}
                          {selectedModelId && (
                            <button
                              type="button"
                              onClick={() => setModelListExpanded(false)}
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${muted} hover:text-current`}
                            >
                              Close
                            </button>
                          )}
                        </div>
                      )}
                      <div
                        data-testid="connector-model-list"
                        className="gyra-code-scroll max-h-48 overflow-y-auto p-1 space-y-0.5"
                      >
                        {filteredModels.length === 0 ? (
                          <div className={`px-3 py-3 text-center text-[12px] ${muted}`}>
                            No matching models. You can enter any model ID directly below.
                          </div>
                        ) : (
                          filteredModels.slice(0, 200).map((m) => {
                            const isSelected = m.id === selectedModelId;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                data-testid="connector-model-option"
                                data-model-id={m.id}
                                onClick={() => {
                                  setSelectedModelId(m.id);
                                  setSelectedModelLabel(m.label);
                                  setModelListExpanded(false);
                                  setKeyVerified(false);
                                  setError(null);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] cursor-pointer transition-colors ${
                                  isSelected
                                    ? dark
                                      ? "bg-white/[0.11] text-white font-medium"
                                      : "bg-zinc-900 text-white font-medium"
                                    : dark
                                      ? "text-zinc-300 hover:bg-white/[0.05]"
                                      : "text-zinc-700 hover:bg-zinc-100"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="truncate">{m.label}</span>
                                    {m.ownedBy && (
                                      <span
                                        className={`shrink-0 rounded-full px-1.5 py-[0.5px] font-mono text-[9.5px] ${
                                          isSelected
                                            ? "bg-white/15 text-white/85"
                                            : dark
                                              ? "bg-white/[0.06] text-zinc-400"
                                              : "bg-black/[0.06] text-zinc-600"
                                        }`}
                                      >
                                        {m.ownedBy}
                                      </span>
                                    )}
                                  </div>
                                  {m.label !== m.id && (
                                    <div
                                      className={`truncate font-mono text-[10.5px] ${
                                        isSelected ? "opacity-75" : muted
                                      }`}
                                    >
                                      {m.id}
                                    </div>
                                  )}
                                </div>
                                {isSelected ? (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                ) : m.recommended ? (
                                  <span className={`shrink-0 text-[10px] ${muted}`}>Popular</span>
                                ) : null}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : (
                    (() => {
                      const picked = discoveredModels.find((m) => m.id === selectedModelId);
                      return (
                        <button
                          type="button"
                          data-testid="connector-model-collapsed-btn"
                          onClick={() => setModelListExpanded(true)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[12px] cursor-pointer transition-colors ${border} ${
                            dark
                              ? "bg-[#0B0C10] text-zinc-100 hover:border-white/[0.2]"
                              : "bg-white text-zinc-900 hover:border-zinc-400"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            <span className="truncate font-medium">
                              {picked?.label || selectedModelLabel || selectedModelId}
                            </span>
                            {picked?.ownedBy && (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-[0.5px] font-mono text-[9.5px] ${
                                  dark ? "bg-white/[0.07] text-zinc-400" : "bg-black/[0.06] text-zinc-600"
                                }`}
                              >
                                {picked.ownedBy}
                              </span>
                            )}
                          </div>
                          <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] ${muted}`}>
                            <span>Change ({discoveredModels.length})</span>
                            <ChevronDown className="h-3.5 w-3.5" />
                          </span>
                        </button>
                      );
                    })()
                  )
                ) : (
                  <p className={`text-[11.5px] ${muted}`}>
                    {requiresKeyForList
                      ? "This provider requires an API key to list models — paste your key in Step 2 above and the model list will load automatically."
                      : "Paste an API URL and key above to load live models automatically, or enter any model ID below:"}
                  </p>
                )}

                {/* Always allow typing any exact custom model ID cleanly */}
                <input
                  type="text"
                  data-testid="connector-model-id-input"
                  value={selectedModelId}
                  onChange={(e) => {
                    setSelectedModelId(e.target.value);
                    setSelectedModelLabel(e.target.value);
                    setKeyVerified(false);
                    setError(null);
                  }}
                  placeholder={presetMeta ? `Or enter model ID (e.g. ${presetMeta.exampleModelId})` : "Model ID (e.g. claude-fable-5-2, gpt-4.1)"}
                  className={`w-full rounded-xl border px-3 py-1.5 font-mono text-[11.5px] outline-none transition-colors ${inputBg}`}
                />

                {/* Provider-Native Reasoning / Thinking Effort Pills */}
                {selectedModelId.trim() && (
                  <div className="pt-1.5 space-y-1.5" data-testid="connector-effort-selector">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[11.5px] font-medium ${muted}`}>
                        Reasoning effort
                      </span>
                      <span className={`font-mono text-[10.5px] ${muted}`}>
                        {formatReasoningEffortLabel(reasoningEffort)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {availableEffortLevels.map((lvl) => {
                        const activeLvl = reasoningEffort === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            data-testid="connector-effort-pill"
                            data-effort={lvl}
                            aria-pressed={activeLvl}
                            onClick={() => setReasoningEffort(lvl)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                              activeLvl
                                ? dark
                                  ? "border-zinc-100 bg-zinc-100 text-zinc-950"
                                  : "border-zinc-900 bg-zinc-900 text-white"
                                : `${cardBg} ${muted} hover:text-current`
                            }`}
                          >
                            {formatReasoningEffortLabel(lvl)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className={`rounded-xl border px-3 py-2 text-[12px] ${
                    dark
                      ? "border-amber-400/25 bg-amber-500/10 text-amber-200"
                      : "border-amber-300 bg-amber-50 text-amber-900"
                  }`}
                >
                  {error}
                </div>
              )}

              {keyVerified && !error && (
                <div
                  className={`flex items-center gap-1.5 text-[12px] ${
                    dark ? "text-emerald-300" : "text-emerald-700"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Connected and verified{verifiedLatency ? ` (${verifiedLatency}ms)` : ""}. Ready to use.
                  </span>
                </div>
              )}

              {/* Clean Pill Footer Actions */}
              <div className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 ${border}`}>
                <button
                  type="button"
                  onClick={() => void handleTestKey()}
                  disabled={testingKey || !selectedModelId.trim() || (!isLocalEndpoint && !apiKey.trim())}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-medium cursor-pointer transition-colors disabled:opacity-45 ${border} ${
                    dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                  }`}
                >
                  {testingKey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>{testingKey ? "Testing…" : "Test Connection"}</span>
                </button>

                <button
                  type="submit"
                  data-testid="connector-save-btn"
                  disabled={!baseUrl.trim() || !selectedModelId.trim() || (!isLocalEndpoint && !apiKey.trim())}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-semibold cursor-pointer transition-colors disabled:opacity-45 ${
                    dark
                      ? "bg-[#ECEEF2] text-[#0B0C10] hover:bg-white"
                      : "bg-[#111216] text-white hover:bg-[#23252C]"
                  }`}
                >
                  <span>Connect &amp; Use Model</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
