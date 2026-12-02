"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PlaygroundWorkspace } from "../dev-platform/components/playground/PlaygroundWorkspace";
import {
  DevShell,
  type ConsoleSection,
  type DataSourceMode,
} from "../dev-platform/components/shell/DevShell";
import { DocsReferenceModal } from "../dev-platform/components/shell/DocsReferenceModal";
import {
  consumePlaygroundHandoff,
  type PlaygroundHandoff,
} from "../dev-platform/handoff";
import type { ApiKeyRecord } from "../dev-platform/lib/analytics";
import {
  GYRA_ENDPOINTS,
  type ApiCategoryId,
} from "../dev-platform/lib/gyraCatalog";
import { getAccessToken, isSupabaseConfigured, supabase } from "../supabase";

export default function PlaygroundPage() {
  const router = useRouter();
  const [dataMode, setDataMode] = useState<DataSourceMode>("live");
  const [docsOpen, setDocsOpen] = useState(false);
  const [handoff, setHandoff] = useState<PlaygroundHandoff | null>(null);
  const [initialEndpointId, setInitialEndpointId] = useState<string | undefined>(undefined);
  const [mountKey, setMountKey] = useState(0);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [accountKeys, setAccountKeys] = useState<ApiKeyRecord[]>([]);

  const loadAccountContext = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setSessionToken(null);
      setUserEmail(null);
      setAccountKeys([]);
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setSessionToken(null);
      setUserEmail(null);
      setAccountKeys([]);
      return;
    }

    setSessionToken(token);

    try {
      const [{ data: userData }, keysRes] = await Promise.all([
        supabase.auth.getUser(),
        fetch("/api/keys", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      setUserEmail(userData.user?.email ?? null);

      if (keysRes.ok) {
        const kJson = (await keysRes.json()) as { keys?: ApiKeyRecord[] } | ApiKeyRecord[];
        const list = Array.isArray(kJson) ? kJson : kJson.keys ?? [];
        setAccountKeys(list);
      }
    } catch {
      // Keep Playground usable even if key listing fails transiently
    }
  }, []);

  useEffect(() => {
    void loadAccountContext();

    if (!isSupabaseConfigured) return;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        void loadAccountContext();
      } else {
        setSessionToken(null);
        setUserEmail(null);
        setAccountKeys([]);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [loadAccountContext]);

  useEffect(() => {
    const stored = consumePlaygroundHandoff();
    const params = new URLSearchParams(window.location.search);
    const epParam = params.get("endpoint") || undefined;
    const catParam = (params.get("category") as ApiCategoryId | null) || undefined;
    const keyIdParam = params.get("keyId") || undefined;

    if (stored) {
      setHandoff({
        ...stored,
        keyId: stored.keyId || keyIdParam,
      });
      if (stored.endpointPath) {
        const matched = GYRA_ENDPOINTS.find((e) => e.path === stored.endpointPath);
        if (matched) setInitialEndpointId(matched.id);
      } else if (epParam) {
        setInitialEndpointId(epParam);
      }
      setMountKey((k) => k + 1);
    } else if (epParam || catParam || keyIdParam) {
      if (epParam) setInitialEndpointId(epParam);
      if (catParam || keyIdParam) {
        setHandoff({ category: catParam, keyId: keyIdParam });
      }
      setMountKey((k) => k + 1);
    }
  }, []);

  const navigateToConsole = (section: ConsoleSection, mode: DataSourceMode = dataMode) => {
    const qs = new URLSearchParams({ section, mode });
    router.push(`/console?${qs.toString()}`);
  };

  const activeKeyCount = accountKeys.filter((k) => k.active).length;

  return (
    <>
      <DevShell
        route="playground"
        consoleSection="overview"
        dataMode={dataMode}
        activeKeyCount={activeKeyCount}
        onNavigateRoute={(r) => {
          if (r === "console") navigateToConsole("overview");
        }}
        onSelectConsoleSection={(section) => navigateToConsole(section)}
        onChangeDataMode={(mode) => {
          setDataMode(mode);
          navigateToConsole("overview", mode);
        }}
        onOpenDocs={() => setDocsOpen(true)}
      >
        <PlaygroundWorkspace
          key={mountKey}
          apiBaseUrl=""
          initialCategory={handoff?.category}
          initialEndpointId={initialEndpointId}
          initialRequestBody={handoff?.requestBody}
          initialApiKey={handoff?.apiKey}
          initialKeyId={handoff?.keyId}
          isAuthenticated={Boolean(sessionToken)}
          userEmail={userEmail}
          sessionToken={sessionToken}
          accountKeys={accountKeys}
          onRefreshAccount={loadAccountContext}
          onGoToKeys={() => navigateToConsole("keys", "live")}
        />
      </DevShell>

      <DocsReferenceModal
        open={docsOpen}
        onClose={() => setDocsOpen(false)}
        onSelectEndpoint={(ep) => {
          setDocsOpen(false);
          setInitialEndpointId(ep.id);
          setHandoff((prev) => (prev?.keyId ? { keyId: prev.keyId } : null));
          setMountKey((k) => k + 1);
        }}
      />
    </>
  );
}
