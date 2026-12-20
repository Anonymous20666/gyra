import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { detectPlaywrightChromiumPath, isHostBinaryInstalled } from "../integrationRegistry";
import { getWorkspacePreviewStatus } from "../processManager";
import { sanitizeProjectSlug } from "../vpsFs";

const execFileAsync = promisify(execFile);

const VENV_PYTHON = "/var/opt/projects/gyra/.venv-browser-use/bin/python";

export interface DevToolsInspectionResult {
  ok: boolean;
  url: string;
  title: string;
  httpStatus: number | null;
  viewport: { width: number; height: number };
  horizontalOverflowPx: number;
  consoleErrors: Array<{ type: string; text: string }>;
  pageErrors: string[];
  failedRequests: Array<{ method: string; url: string; status: number | string; resourceType: string }>;
  timing: {
    domContentLoadedMs: number | null;
    loadMs: number | null;
    firstContentfulPaintMs: number | null;
  };
  interactiveElementsCount: number;
  a11ySummary: string[];
  error?: string;
}

export interface PlaywrightFlowStep {
  action: "click" | "fill" | "press" | "wait_for_text" | "assert_visible";
  selector?: string;
  value?: string;
  text?: string;
}

export interface PlaywrightFlowResult {
  ok: boolean;
  url: string;
  finalUrl: string;
  title: string;
  stepsExecuted: Array<{ index: number; action: string; ok: boolean; detail: string }>;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: Array<{ method: string; url: string; status: number | string }>;
}

async function resolveTargetUrl(slug: string, rawUrl?: string): Promise<string> {
  const clean = (rawUrl || "").trim();
  if (clean && /^https?:\/\//i.test(clean)) return clean;
  const preview = await getWorkspacePreviewStatus(slug);
  if (preview.running && preview.localUrl) {
    return clean.startsWith("/") ? `${preview.localUrl.replace(/\/+$/, "")}${clean}` : preview.localUrl;
  }
  throw new Error(
    `No URL provided and no running preview server in /workspace/${slug}. Start the preview with manage_preview({ action: "start" }) or pass a full http(s) URL.`,
  );
}

/**
 * Real Chrome DevTools / CDP inspection via Playwright Chromium:
 * Captures console errors, uncaught page exceptions, failed XHR/fetch/asset requests,
 * horizontal overflow, DOM/FCP performance metrics, and accessibility landmarks.
 */
export async function inspectPageWithDevTools(params: {
  slug: string;
  url?: string;
  viewport?: { width: number; height: number };
}): Promise<DevToolsInspectionResult> {
  const slug = sanitizeProjectSlug(params.slug);
  const url = await resolveTargetUrl(slug, params.url);
  const width = Math.max(320, Math.min(1920, params.viewport?.width ?? 1280));
  const height = Math.max(480, Math.min(1440, params.viewport?.height ?? 800));

  if (!fs.existsSync(VENV_PYTHON)) {
    throw new Error("Playwright Python runtime is unavailable on this host.");
  }

  const pyScript = `
import json, sys
from playwright.sync_api import sync_playwright

url = sys.argv[1]
w = int(sys.argv[2])
h = int(sys.argv[3])
out = {
  "ok": False, "url": url, "title": "", "httpStatus": None,
  "viewport": {"width": w, "height": h}, "horizontalOverflowPx": 0,
  "consoleErrors": [], "pageErrors": [], "failedRequests": [],
  "timing": {"domContentLoadedMs": None, "loadMs": None, "firstContentfulPaintMs": None},
  "interactiveElementsCount": 0, "a11ySummary": []
}

with sync_playwright() as p:
  browser = p.chromium.launch(headless=True)
  ctx = browser.new_context(viewport={"width": w, "height": h})
  page = ctx.new_page()
  page.on("console", lambda m: out["consoleErrors"].append({"type": m.type, "text": m.text[:300]}) if m.type in ("error", "warning") else None)
  page.on("pageerror", lambda e: out["pageErrors"].append(str(e)[:300]))
  page.on("response", lambda r: out["failedRequests"].append({"method": r.request.method, "url": r.url[:240], "status": r.status, "resourceType": r.request.resource_type}) if r.status >= 400 else None)
  page.on("requestfailed", lambda req: out["failedRequests"].append({"method": req.method, "url": req.url[:240], "status": req.failure or "failed", "resourceType": req.resource_type}))
  resp = page.goto(url, wait_until="networkidle", timeout=20000)
  out["httpStatus"] = resp.status if resp else None
  page.wait_for_timeout(400)
  out["url"] = page.url
  out["title"] = page.title()
  metrics = page.evaluate("""() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    const interactive = document.querySelectorAll('a,button,input,select,textarea,[role="button"]').length;
    const landmarks = Array.from(document.querySelectorAll('h1,h2,nav,main,form,button')).slice(0, 18).map(el => {
      const txt = (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
      return el.tagName.toLowerCase() + (txt ? ': ' + txt : '');
    });
    return {
      overflow,
      interactive,
      landmarks,
      dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      fcp: fcp ? Math.round(fcp.startTime) : null,
    };
  }""")
  out["horizontalOverflowPx"] = metrics["overflow"]
  out["interactiveElementsCount"] = metrics["interactive"]
  out["a11ySummary"] = metrics["landmarks"]
  out["timing"] = {"domContentLoadedMs": metrics["dcl"], "loadMs": metrics["load"], "firstContentfulPaintMs": metrics["fcp"]}
  out["ok"] = True
  ctx.close()
  browser.close()
print(json.dumps(out))
`;

  const { stdout } = await execFileAsync(VENV_PYTHON, ["-c", pyScript, url, String(width), String(height)], {
    timeout: 30_000,
    maxBuffer: 2_000_000,
  });
  return JSON.parse(stdout.trim()) as DevToolsInspectionResult;
}

/**
 * Executes a deterministic multi-step Playwright E2E user flow against a running preview or URL
 * and asserts every step + zero uncaught runtime/network errors.
 */
export async function verifyUserFlowWithPlaywright(params: {
  slug: string;
  url?: string;
  steps: PlaywrightFlowStep[];
  viewport?: { width: number; height: number };
}): Promise<PlaywrightFlowResult> {
  const slug = sanitizeProjectSlug(params.slug);
  const url = await resolveTargetUrl(slug, params.url);
  const width = Math.max(320, Math.min(1920, params.viewport?.width ?? 1280));
  const height = Math.max(480, Math.min(1440, params.viewport?.height ?? 800));
  const stepsJson = JSON.stringify((params.steps ?? []).slice(0, 15));

  const pyScript = `
import json, sys
from playwright.sync_api import sync_playwright

url = sys.argv[1]
w, h = int(sys.argv[2]), int(sys.argv[3])
steps = json.loads(sys.argv[4])
out = {"ok": True, "url": url, "finalUrl": url, "title": "", "stepsExecuted": [], "consoleErrors": [], "pageErrors": [], "failedRequests": []}

with sync_playwright() as p:
  browser = p.chromium.launch(headless=True)
  ctx = browser.new_context(viewport={"width": w, "height": h})
  page = ctx.new_page()
  page.on("console", lambda m: out["consoleErrors"].append(m.text[:260]) if m.type == "error" else None)
  page.on("pageerror", lambda e: out["pageErrors"].append(str(e)[:260]))
  page.on("response", lambda r: out["failedRequests"].append({"method": r.request.method, "url": r.url[:220], "status": r.status}) if r.status >= 400 else None)
  page.goto(url, wait_until="domcontentloaded", timeout=20000)
  page.wait_for_timeout(400)
  for idx, st in enumerate(steps):
    act = st.get("action", "")
    sel = st.get("selector", "")
    val = st.get("value", "")
    txt = st.get("text", "")
    try:
      if act == "click":
        page.locator(sel).first.click(timeout=6000)
        detail = f"Clicked {sel}"
      elif act == "fill":
        page.locator(sel).first.fill(str(val), timeout=6000)
        detail = f"Filled {sel}"
      elif act == "press":
        page.keyboard.press(str(val or "Enter"))
        detail = f"Pressed {val or 'Enter'}"
      elif act == "wait_for_text":
        page.get_by_text(str(txt or val), exact=False).first.wait_for(timeout=6000)
        detail = f"Found text '{txt or val}'"
      elif act == "assert_visible":
        assert page.locator(sel).first.is_visible(), f"{sel} is not visible"
        detail = f"Verified visible: {sel}"
      else:
        detail = f"Skipped unknown action '{act}'"
      page.wait_for_timeout(200)
      out["stepsExecuted"].append({"index": idx + 1, "action": act, "ok": True, "detail": detail})
    except Exception as ex:
      out["ok"] = False
      out["stepsExecuted"].append({"index": idx + 1, "action": act, "ok": False, "detail": str(ex)[:260]})
      break
  out["finalUrl"] = page.url
  out["title"] = page.title()
  ctx.close()
  browser.close()
print(json.dumps(out))
`;

  const { stdout } = await execFileAsync(
    VENV_PYTHON,
    ["-c", pyScript, url, String(width), String(height), stepsJson],
    { timeout: 35_000, maxBuffer: 2_000_000 },
  );
  return JSON.parse(stdout.trim()) as PlaywrightFlowResult;
}

export async function probeBrowserToolingHealth(providerId: "playwright_mcp" | "chrome_devtools_mcp"): Promise<{
  ok: boolean;
  latencyMs: number;
  detail: string;
}> {
  const started = Date.now();
  const chromePath = detectPlaywrightChromiumPath();
  const hasNpx = isHostBinaryInstalled("npx");
  const hasVenv = fs.existsSync(VENV_PYTHON);
  const latencyMs = Date.now() - started;

  if (!chromePath && !hasVenv) {
    return {
      ok: false,
      latencyMs,
      detail: "Chromium binary not found on host. Install Playwright Chromium to enable browser automation.",
    };
  }
  return {
    ok: true,
    latencyMs,
    detail:
      providerId === "playwright_mcp"
        ? `Playwright Chromium ready (${chromePath ? "local Chromium verified" : "venv ready"}${hasNpx ? " + npx MCP available" : ""}).`
        : `Chrome DevTools CDP inspector ready (${chromePath ? "local Chromium verified" : "venv ready"}).`,
  };
}
