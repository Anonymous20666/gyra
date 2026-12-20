"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConsoleWorkspace } from "../dev-platform/components/console/ConsoleWorkspace";
import {
  DevShell,
  type ConsoleSection,
  type DataSourceMode,
} from "../dev-platform/components/shell/DevShell";
import { DocsReferenceModal } from "../dev-platform/components/shell/DocsReferenceModal";
import { savePlaygroundHandoff } from "../dev-platform/handoff";
import type {
  ActivityRecord,
  ApiKeyRecord,
  WalletBalances,
} from "../dev-platform/lib/analytics";
import {
  buildDemoActivity,
  DEMO_API_KEYS,
  DEMO_WALLETS,
} from "../dev-platform/lib/demoData";
import {
  getCategoryById,
  type ApiCategoryId,
  type HttpMethod,
} from "../dev-platform/lib/gyraCatalog";
import { getAccessToken, isSupabaseConfigured, supabase } from "../supabase";

const EMPTY_WALLETS: WalletBalances = {
  ai: 0,
  media: 0,
  network: 0,
  utilities: 0,
};

const VALID_SECTIONS: ConsoleSection[] = [
  "overview",
  "analytics",
  "keys",
  "activity",
  "billing",
];

const VALID_MODES: DataSourceMode[] = ["demo", "empty", "live"];

function generateDemoSecret(prefix: string): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = prefix;
  for (let i = 0; i < 36; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export default function ConsolePage() {
  const router = useRouter();
  const [section, setSection] = useState<ConsoleSection>("overview");
  const [dataMode, setDataMode] = useState<DataSourceMode>("demo");
  const [explicitModeSelected, setExplicitModeSelected] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);

  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [liveWallets, setLiveWallets] = useState<WalletBalances>(EMPTY_WALLETS);
  const [liveKeys, setLiveKeys] = useState<ApiKeyRecord[]>([]);
  const [liveActivity, setLiveActivity] = useState<ActivityRecord[]>([]);

  const [demoKeys, setDemoKeys] = useState<ApiKeyRecord[]>(DEMO_API_KEYS);
  const [demoActivity, setDemoActivity] = useState<ActivityRecord[]>([]);

  useEffect(() => {
    setDemoActivity(buildDemoActivity());

    // Hydrate section & mode from URL query parameters (e.g. /console?section=keys&mode=live)
    try {
      const params = new URLSearchParams(window.location.search);
      const secParam = params.get("section") as ConsoleSection | null;
      const modeParam = params.get("mode") as DataSourceMode | null;
      if (secParam && VALID_SECTIONS.includes(secParam)) {
        setSection(secParam);
      }
      if (modeParam && VALID_MODES.includes(modeParam)) {
        setDataMode(modeParam);
        setExplicitModeSelected(true);
      }
    } catch {
      // Ignore query parse errors
    }
  }, []);

  // Connect to real main Vinsin backend when authenticated
  useEffect(() => {
    let cancelled = false;

    const loadLiveAccount = async () => {
      if (!isSupabaseConfigured) {
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      const token = await getAccessToken();
      if (cancelled) return;

      if (!token) {
        setAuthToken(null);
        setUserEmail(null);
        setAuthLoading(false);
        return;
      }

      setAuthToken(token);
      setDataMode((prev) => (explicitModeSelected ? prev : "live"));

      const headers = { Authorization: `Bearer ${token}` };

      try {
        const [{ data: userData }, walletsRes, keysRes, actRes] = await Promise.all([
          supabase.auth.getUser(),
          fetch("/api/me/wallets", { headers }),
          fetch("/api/keys", { headers }),
          fetch("/api/me/activity", { headers }),
        ]);

        if (cancelled) return;

        setUserEmail(userData.user?.email ?? null);

        if (walletsRes.ok) {
          const w = (await walletsRes.json()) as Partial<WalletBalances>;
          setLiveWallets({
            ai: Number(w.ai ?? 0),
            media: Number(w.media ?? 0),
            network: Number(w.network ?? 0),
            utilities: Number(w.utilities ?? 0),
          });
        }

        if (keysRes.ok) {
          const kJson = (await keysRes.json()) as { keys?: ApiKeyRecord[] } | ApiKeyRecord[];
          const list = Array.isArray(kJson) ? kJson : kJson.keys ?? [];
          setLiveKeys(list);
        }

        if (actRes.ok) {
          const aJson = (await actRes.json()) as {
            activity?: Array<{
              id: string;
              endpoint: string;
              method?: HttpMethod;
              category?: string;
              status_code?: number;
              cost_usd?: number;
              latency_ms?: number | null;
              model?: string;
              created_at: string;
            }>;
          };
          const mapped: ActivityRecord[] = (aJson.activity ?? []).map((item) => ({
            id: item.id,
            request_id: `req_${String(item.id).slice(0, 8)}`,
            endpoint: item.endpoint,
            method: item.method || (item.endpoint.includes("/status/") ? "GET" : "POST"),
            category: (item.category as ApiCategoryId) || "media",
            status_code: Number(item.status_code ?? 200),
            latency_ms: Number(item.latency_ms ?? 0),
            cost_usd: Number(item.cost_usd ?? 0),
            model: item.model,
            created_at: item.created_at,
          }));
          setLiveActivity(mapped);
        }
      } catch {
        // Keep graceful fallback without crashing UI
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    };

    void loadLiveAccount();

    const { data: sub } = isSupabaseConfigured
      ? supabase.auth.onAuthStateChange((_event, session) => {
          if (session?.access_token) {
            void loadLiveAccount();
          } else {
            setAuthToken(null);
            setUserEmail(null);
            setLiveKeys([]);
            setLiveActivity([]);
            setLiveWallets(EMPTY_WALLETS);
            setAuthLoading(false);
          }
        })
      : { data: { subscription: { unsubscribe: () => {} } } };

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [explicitModeSelected]);

  const handleSelectSection = (nextSection: ConsoleSection) => {
    setSection(nextSection);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("section", nextSection);
      window.history.replaceState({}, "", url.pathname + url.search);
    } catch {}
  };

  const handleChangeDataMode = (nextMode: DataSourceMode) => {
    setExplicitModeSelected(true);
    setDataMode(nextMode);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("mode", nextMode);
      window.history.replaceState({}, "", url.pathname + url.search);
    } catch {}
  };

  const activeWallets = useMemo<WalletBalances>(() => {
    if (dataMode === "demo") return DEMO_WALLETS;
    if (dataMode === "empty") return EMPTY_WALLETS;
    return liveWallets;
  }, [dataMode, liveWallets]);

  const activeKeys = useMemo<ApiKeyRecord[]>(() => {
    if (dataMode === "demo") return demoKeys;
    if (dataMode === "empty") return [];
    return liveKeys;
  }, [dataMode, demoKeys, liveKeys]);

  const activeActivity = useMemo<ActivityRecord[]>(() => {
    if (dataMode === "demo") return demoActivity;
    if (dataMode === "empty") return [];
    return liveActivity;
  }, [dataMode, demoActivity, liveActivity]);

  const handleCreateKey = async (name: string, category: ApiCategoryId) => {
    if (dataMode === "live" && authToken) {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ name, category }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || `Failed to create key (HTTP ${res.status})`);
      }
      const created = (await res.json()) as {
        id: string;
        key: string;
        name: string;
        category: ApiCategoryId;
      };
      const fullKey = created.key;
      const newRecord: ApiKeyRecord = {
        id: created.id,
        name: created.name,
        category: created.category,
        keyPreview: `${fullKey.slice(0, 14)}••••••••${fullKey.slice(-4)}`,
        active: true,
        created_at: new Date().toISOString(),
        last_used: null,
        request_count: 0,
      };
      setLiveKeys((prev) => [newRecord, ...prev]);
      return { id: created.id, fullKey, name: created.name, category: created.category };
    }

    if (dataMode === "live" && !authToken) {
      throw new Error("Sign in to your Vinsin account to create live API keys.");
    }

    const meta = getCategoryById(category);
    const fullKey = generateDemoSecret(meta.keyPrefix);
    const newRecord: ApiKeyRecord = {
      id: `key_${Date.now()}`,
      name,
      category,
      keyPreview: `${fullKey.slice(0, 14)}••••••••${fullKey.slice(-4)}`,
      active: true,
      created_at: new Date().toISOString(),
      last_used: null,
      request_count: 0,
    };
    setDemoKeys((prev) => [newRecord, ...prev]);
    if (dataMode === "empty") {
      setDataMode("demo");
    }
    return { id: newRecord.id, fullKey, name, category };
  };

  const handleRevokeKey = async (id: string) => {
    if (dataMode === "live" && authToken) {
      const res = await fetch(`/api/keys/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || `Failed to revoke key (HTTP ${res.status})`);
      }
      setLiveKeys((prev) => prev.filter((k) => k.id !== id));
      return;
    }
    setDemoKeys((prev) => prev.map((k) => (k.id === id ? { ...k, active: false } : k)));
  };

  const handleOpenPlayground = (opts?: {
    category?: ApiCategoryId;
    endpointPath?: string;
    requestBody?: string;
    apiKey?: string;
    keyId?: string;
  }) => {
    if (opts) savePlaygroundHandoff(opts);
    router.push("/playground");
  };

  return (
    <>
      <DevShell
        route="console"
        consoleSection={section}
        dataMode={dataMode}
        activeKeyCount={activeKeys.filter((k) => k.active).length}
        onNavigateRoute={(r) => {
          if (r === "playground") router.push("/playground");
        }}
        onSelectConsoleSection={handleSelectSection}
        onChangeDataMode={handleChangeDataMode}
        onOpenDocs={() => setDocsOpen(true)}
      >
        <ConsoleWorkspace
          section={section}
          dataMode={dataMode}
          isAuthenticated={Boolean(authToken)}
          authLoading={authLoading}
          userEmail={userEmail}
          wallets={activeWallets}
          keys={activeKeys}
          activity={activeActivity}
          onSelectSection={handleSelectSection}
          onCreateKey={handleCreateKey}
          onRevokeKey={handleRevokeKey}
          onOpenPlayground={handleOpenPlayground}
          onChangeDataMode={handleChangeDataMode}
        />
      </DevShell>

      <DocsReferenceModal
        open={docsOpen}
        onClose={() => setDocsOpen(false)}
        onSelectEndpoint={(ep) => {
          setDocsOpen(false);
          router.push(`/playground?endpoint=${encodeURIComponent(ep.id)}`);
        }}
      />
    </>
  );
}
