"""
Gyra Localhost Cloud Browser CDP Service (127.0.0.1:3015).
Proxied exclusively via authenticated Next.js /api/coding/browser/*.

Capabilities:
- Isolated per-workspace BrowserContext sessions (cookies/storage/tabs never collide)
- Strict SSRF & DNS-resolution guard (only workspace preview ports 4100-4199 permitted on loopback)
- Live JPEG viewport frame streaming (SSE /session/stream)
- Deterministic element-indexed & selector actions (/session/interact: click, fill, select, press_key, scroll, wait_for)
- Visible page text + interactive DOM element extraction with normalized bounding boxes ([1]..[60])
- Real Console & Network error capture
"""

from __future__ import annotations

import asyncio
import base64
import importlib.metadata
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
from collections import OrderedDict, deque
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from playwright.async_api import Browser, BrowserContext, Page, async_playwright
from pydantic import BaseModel, Field

CHROMIUM_PATH = os.environ.get(
    "GYRA_CHROMIUM_PATH",
    "/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
)
CDP_PORT = int(os.environ.get("GYRA_CDP_PORT", "9224"))
VIEWPORT_W = 1280
VIEWPORT_H = 800
MAX_SESSIONS = int(os.environ.get("GYRA_BROWSER_MAX_SESSIONS", "3"))
SESSION_IDLE_SEC = int(os.environ.get("GYRA_BROWSER_IDLE_SEC", str(5 * 60)))
REAPER_INTERVAL_SEC = 30
PROFILES_ROOT = os.environ.get(
    "GYRA_BROWSER_PROFILES_DIR",
    "/var/opt/projects/gyra/.gyra-browser-profiles",
)
DESKTOP_CHROME_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
)


def _sanitize_session_id(raw: str | None) -> str:
    cleaned = re.sub(r"[^a-z0-9_-]+", "-", (raw or "gyra-starter").strip().lower()).strip("-")
    return (cleaned[:48] or "gyra-starter")


def _is_forbidden_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _validate_url(raw_url: str) -> str:
    url = raw_url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="URL is required.")
    if not url.startswith(("http://", "https://")):
        url = f"https://{url}"
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Only http:// and https:// URLs are permitted.")
    host = parsed.hostname.lower()

    # Permit ONLY isolated workspace preview ports 4100-4199 on loopback (never host services 3000/3001/3015/3055)
    if host in ("localhost", "127.0.0.1"):
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        if not (4100 <= port <= 4199):
            raise HTTPException(
                status_code=403,
                detail="Loopback navigation is restricted to active workspace preview ports (4100-4199).",
            )
        return url

    if host.endswith(".internal") or host == "metadata.google.internal" or host.endswith(".local"):
        raise HTTPException(status_code=403, detail="Internal hostnames are blocked.")

    try:
        ip = ipaddress.ip_address(host)
        if _is_forbidden_ip(str(ip)):
            raise HTTPException(status_code=403, detail="Private or metadata IP addresses are blocked.")
    except ValueError:
        # Resolve DNS and verify every A/AAAA record is a public IP
        try:
            infos = socket.getaddrinfo(host, parsed.port or 80, proto=socket.IPPROTO_TCP)
        except socket.gaierror as exc:
            raise HTTPException(status_code=502, detail=f"DNS resolution failed for {host}: {exc}")
        for info in infos:
            resolved_ip = info[4][0]
            if _is_forbidden_ip(resolved_ip):
                raise HTTPException(
                    status_code=403,
                    detail=f"Host {host} resolves to restricted non-public address.",
                )

    return url


class WorkspaceBrowserSession:
    def __init__(self, session_id: str, context: BrowserContext, page: Page) -> None:
        self.session_id = session_id
        self.context = context
        self.page = page
        self.lock = asyncio.Lock()
        self.console_logs: deque[dict[str, Any]] = deque(maxlen=120)
        self.network_requests: deque[dict[str, Any]] = deque(maxlen=120)
        self.agent_steps: list[dict[str, Any]] = []
        self.agent_running = False
        self.last_frame_b64: str = ""
        self.last_frame_ts: float = 0.0
        self.last_used_ts: float = time.time()
        self.viewport_w = VIEWPORT_W
        self.viewport_h = VIEWPORT_H
        self.recording = False
        self.record_frames: list[bytes] = []
        self.record_started_ts: float = 0.0
        self._record_task: asyncio.Task[Any] | None = None
        self._attach_listeners(page)

    def _attach_listeners(self, page: Page) -> None:
        def on_console(msg: Any) -> None:
            level_map = {"error": "error", "warning": "warn", "info": "info", "log": "info"}
            self.console_logs.append(
                {
                    "id": f"c-{int(time.time()*1000)}-{len(self.console_logs)}",
                    "level": level_map.get(msg.type, "info"),
                    "message": msg.text[:500],
                    "source": (msg.location.get("url") or "page")[:80]
                    if isinstance(msg.location, dict)
                    else "page",
                    "timestamp": time.strftime("%H:%M:%S"),
                }
            )

        def on_pageerror(err: Any) -> None:
            self.console_logs.append(
                {
                    "id": f"pe-{int(time.time()*1000)}",
                    "level": "error",
                    "message": str(err)[:500],
                    "source": "pageerror",
                    "timestamp": time.strftime("%H:%M:%S"),
                }
            )

        def on_response(res: Any) -> None:
            try:
                req = res.request
                self.network_requests.append(
                    {
                        "id": f"n-{int(time.time()*1000)}-{len(self.network_requests)}",
                        "method": req.method,
                        "url": res.url[:180],
                        "status": res.status,
                        "durationMs": 0,
                    }
                )
            except Exception:
                pass

        page.on("console", on_console)
        page.on("pageerror", on_pageerror)
        page.on("response", on_response)

    async def capture_frame(self, force: bool = False) -> str:
        self.last_used_ts = time.time()
        now = self.last_used_ts
        if not force and self.last_frame_b64 and (now - self.last_frame_ts) < 0.32:
            return self.last_frame_b64
        raw = await self.page.screenshot(type="jpeg", quality=70)
        self.last_frame_b64 = base64.b64encode(raw).decode("ascii")
        self.last_frame_ts = now
        return self.last_frame_b64

    async def extract_dom_and_text(self) -> tuple[list[dict[str, Any]], str]:
        script = """
        () => {
          for (const old of document.querySelectorAll('[data-gyra-idx]')) {
            old.removeAttribute('data-gyra-idx');
          }
          const nodes = Array.from(document.querySelectorAll(
            'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="checkbox"], [tabindex="0"]'
          ));
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 800;
          const out = [];
          let idx = 1;
          for (const el of nodes) {
            const rect = el.getBoundingClientRect();
            if (rect.width < 6 || rect.height < 6) continue;
            if (rect.bottom < 0 || rect.top > vh + 200 || rect.right < 0 || rect.left > vw) continue;
            const style = window.getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
            el.setAttribute('data-gyra-idx', String(idx));
            const tag = el.tagName.toLowerCase();
            const inputType = el.getAttribute('type') || undefined;
            const nameAttr = el.getAttribute('name') || el.getAttribute('id') || undefined;
            const placeholder = el.getAttribute('placeholder') || undefined;
            const aria = el.getAttribute('aria-label') || '';
            let associatedLabel = '';
            if (el.id) {
              const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
              if (lbl) associatedLabel = lbl.innerText || '';
            }
            if (!associatedLabel && el.closest('label')) {
              associatedLabel = el.closest('label').innerText || '';
            }
            const rawLabel = (el.innerText || aria || associatedLabel || placeholder || nameAttr || tag).trim().replace(/\\s+/g, ' ').slice(0, 80);
            const val = ('value' in el && typeof el.value === 'string')
              ? (inputType === 'password' && el.value ? '••••••••' : el.value.slice(0, 80))
              : undefined;
            out.push({
              index: idx++,
              tag,
              type: inputType,
              name: nameAttr,
              placeholder,
              label: rawLabel,
              value: val,
              disabled: Boolean(el.disabled),
              x: Math.max(0, rect.left / vw),
              y: Math.max(0, rect.top / vh),
              w: Math.min(1, rect.width / vw),
              h: Math.min(1, rect.height / vh),
              cx: Math.min(1, Math.max(0, (rect.left + rect.width / 2) / vw)),
              cy: Math.min(1, Math.max(0, (rect.top + rect.height / 2) / vh)),
            });
            if (out.length >= 60) break;
          }
          const visibleText = (document.body ? document.body.innerText : '')
            .replace(/\\n{3,}/g, '\\n\\n')
            .trim()
            .slice(0, 2600);
          return { elements: out, visibleText };
        }
        """
        data = await self.page.evaluate(script)
        return data.get("elements", []), data.get("visibleText", "")

    async def get_state(self, force_frame: bool = False) -> dict[str, Any]:
        self.last_used_ts = time.time()
        frame = await self.capture_frame(force=force_frame)
        elements, visible_text = await self.extract_dom_and_text()
        return {
            "session": self.session_id,
            "url": self.page.url,
            "title": await self.page.title(),
            "viewport": {"width": self.viewport_w, "height": self.viewport_h},
            "frame": frame,
            "visibleText": visible_text,
            "elements": elements,
            "consoleLogs": list(self.console_logs)[-40:],
            "networkRequests": list(self.network_requests)[-40:],
            "agentRunning": self.agent_running,
            "agentSteps": self.agent_steps[-20:],
        }

    async def close(self) -> None:
        self.recording = False
        if self._record_task and not self._record_task.done():
            self._record_task.cancel()
        try:
            await self.context.close()
        except Exception:
            pass


def _encode_jpeg_frames_to_mp4(frames: list[bytes], fps: float = 6.0) -> bytes:
    if not frames:
        raise ValueError("No frames captured for recording.")
    tmp_dir = tempfile.mkdtemp(prefix="gyra-rec-")
    try:
        for idx, raw in enumerate(frames):
            with open(os.path.join(tmp_dir, f"frame_{idx:05d}.jpg"), "wb") as f:
                f.write(raw)
        out_mp4 = os.path.join(tmp_dir, "recording.mp4")
        safe_fps = max(2.0, min(15.0, float(fps)))
        cmd = [
            "ffmpeg",
            "-y",
            "-framerate",
            f"{safe_fps:.2f}",
            "-i",
            os.path.join(tmp_dir, "frame_%05d.jpg"),
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            out_mp4,
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=40)
        with open(out_mp4, "rb") as f:
            return f.read()
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


class BrowserSessionPool:
    def __init__(self) -> None:
        self._pw: Any = None
        self._browser: Browser | None = None
        self._pool_lock = asyncio.Lock()
        self._sessions: OrderedDict[str, WorkspaceBrowserSession] = OrderedDict()

    async def _ensure_playwright(self) -> Any:
        if self._pw is None:
            self._pw = await async_playwright().start()
        return self._pw

    async def _ensure_browser(self) -> Browser:
        if self._browser and self._browser.is_connected():
            return self._browser
        pw = await self._ensure_playwright()
        launch_kwargs: dict[str, Any] = {
            "headless": True,
            "args": [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
                f"--remote-debugging-port={CDP_PORT}",
            ],
        }
        if os.path.exists(CHROMIUM_PATH):
            launch_kwargs["executable_path"] = CHROMIUM_PATH
        self._browser = await pw.chromium.launch(**launch_kwargs)
        return self._browser

    async def get_session(self, raw_session_id: str | None = None) -> WorkspaceBrowserSession:
        sid = _sanitize_session_id(raw_session_id)
        async with self._pool_lock:
            now = time.time()
            # Reap idle sessions (persistent profile stays saved on disk so logins survive!)
            stale = [
                k
                for k, sess in self._sessions.items()
                if k != sid and (now - sess.last_used_ts) > SESSION_IDLE_SEC
            ]
            for k in stale:
                old = self._sessions.pop(k)
                await old.close()

            existing = self._sessions.get(sid)
            if existing and not existing.page.is_closed():
                self._sessions.move_to_end(sid)
                existing.last_used_ts = now
                return existing

            if existing:
                self._sessions.pop(sid, None)
                await existing.close()

            while len(self._sessions) >= MAX_SESSIONS:
                _, oldest = self._sessions.popitem(last=False)
                await oldest.close()

            pw = await self._ensure_playwright()
            profile_dir = os.path.join(PROFILES_ROOT, sid)
            os.makedirs(profile_dir, mode=0o700, exist_ok=True)
            # Remove stale Chromium SingletonLock if an earlier container/service crashed
            for lock_name in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
                lock_path = os.path.join(profile_dir, lock_name)
                if os.path.lexists(lock_path):
                    try:
                        os.unlink(lock_path)
                    except Exception:
                        pass

            persistent_kwargs: dict[str, Any] = {
                "headless": True,
                "viewport": {"width": VIEWPORT_W, "height": VIEWPORT_H},
                "device_scale_factor": 1,
                "user_agent": DESKTOP_CHROME_UA,
                "locale": "en-US",
                "args": [
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-dev-shm-usage",
                    "--disable-blink-features=AutomationControlled",
                ],
            }
            if os.path.exists(CHROMIUM_PATH):
                persistent_kwargs["executable_path"] = CHROMIUM_PATH

            try:
                context = await pw.chromium.launch_persistent_context(profile_dir, **persistent_kwargs)
            except Exception:
                # Safe fallback to isolated context if persistent profile dir is locked
                browser = await self._ensure_browser()
                context = await browser.new_context(
                    viewport={"width": VIEWPORT_W, "height": VIEWPORT_H},
                    device_scale_factor=1,
                    user_agent=DESKTOP_CHROME_UA,
                    locale="en-US",
                )

            await context.add_init_script(
                "Object.defineProperty(navigator, 'webdriver', { get: () => undefined });"
            )
            page = context.pages[0] if context.pages else await context.new_page()
            sess = WorkspaceBrowserSession(sid, context, page)
            if not page.url or page.url == "about:blank":
                try:
                    await page.goto("https://example.com", wait_until="domcontentloaded", timeout=12000)
                except Exception:
                    pass
            self._sessions[sid] = sess
            return sess

    async def reap_idle_sessions(self) -> int:
        reaped = 0
        async with self._pool_lock:
            now = time.time()
            stale = [
                k
                for k, sess in self._sessions.items()
                if (now - sess.last_used_ts) > SESSION_IDLE_SEC and not sess.agent_running
            ]
            for k in stale:
                old = self._sessions.pop(k, None)
                if old:
                    try:
                        await old.close()
                    except Exception:
                        pass
                    reaped += 1
            # Free idle Playwright Chromium process completely when zero browser sessions remain
            if len(self._sessions) == 0 and self._browser is not None:
                try:
                    await self._browser.close()
                except Exception:
                    pass
                self._browser = None
        return reaped

    async def close_all(self) -> None:
        for sess in list(self._sessions.values()):
            await sess.close()
        self._sessions.clear()
        if self._browser:
            await self._browser.close()
            self._browser = None
        if self._pw:
            await self._pw.stop()
            self._pw = None


pool = BrowserSessionPool()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    async def _reaper_loop() -> None:
        while True:
            await asyncio.sleep(REAPER_INTERVAL_SEC)
            try:
                await pool.reap_idle_sessions()
            except Exception:
                pass

    reaper_task = asyncio.create_task(_reaper_loop())
    try:
        yield
    finally:
        reaper_task.cancel()
        try:
            await reaper_task
        except asyncio.CancelledError:
            pass
        await pool.close_all()


app = FastAPI(title="Gyra Cloud Browser Service", lifespan=lifespan)


class NavigateReq(BaseModel):
    url: str
    session: str | None = None


class ClickReq(BaseModel):
    x: float = Field(..., ge=0.0, le=1.0)
    y: float = Field(..., ge=0.0, le=1.0)
    session: str | None = None


class TypeReq(BaseModel):
    text: str = ""
    pressEnter: bool = False
    key: str | None = None
    session: str | None = None


class ScrollReq(BaseModel):
    deltaY: int = 320
    session: str | None = None


class ViewportReq(BaseModel):
    width: int = Field(1280, ge=360, le=1600)
    height: int = Field(800, ge=500, le=1200)
    session: str | None = None


class InteractReq(BaseModel):
    session: str | None = None
    action: str  # click | fill | select | press_key | scroll | wait_for
    elementIndex: int | None = None
    selector: str | None = None
    value: str | None = None
    pressEnter: bool = False
    deltaY: int = 360
    timeoutMs: int = Field(6000, ge=250, le=15000)


class RenderHtmlReq(BaseModel):
    url: str
    waitMs: int = Field(600, ge=100, le=5000)


class ScreenshotReq(BaseModel):
    session: str | None = None
    url: str | None = None
    selector: str | None = None
    fullPage: bool = False
    width: int | None = Field(default=None, ge=320, le=1920)
    height: int | None = Field(default=None, ge=320, le=1400)


class RecordReq(BaseModel):
    session: str | None = None
    action: str = "record_clip"  # start | stop | record_clip
    url: str | None = None
    durationSec: float = Field(default=4.0, ge=1.0, le=15.0)
    fps: float = Field(default=6.0, ge=2.0, le=10.0)
    actions: list[dict[str, Any]] | None = None


class AgentRunReq(BaseModel):
    task: str
    url: str | None = None
    session: str | None = None


def _browser_engine_version() -> str:
    try:
        return importlib.metadata.version("browser-use")
    except Exception:
        return "1.0"


def _detect_llm_provider() -> str | None:
    for env_key, label in [
        ("OPENAI_API_KEY", "openai"),
        ("ANTHROPIC_API_KEY", "anthropic"),
        ("GEMINI_API_KEY", "gemini"),
        ("GOOGLE_API_KEY", "gemini"),
        ("GROQ_API_KEY", "groq"),
    ]:
        if os.environ.get(env_key):
            return label
    return None


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "engine": "gyra-cloud-browser",
        "version": _browser_engine_version(),
        "activeSessions": len(pool._sessions),
        "llmConfigured": _detect_llm_provider() is not None,
    }


@app.get("/session/state")
async def session_state(session: str | None = Query(default=None)) -> dict[str, Any]:
    sess = await pool.get_session(session)
    async with sess.lock:
        return await sess.get_state()


@app.post("/session/navigate")
async def session_navigate(req: NavigateReq) -> dict[str, Any]:
    safe_url = _validate_url(req.url)
    sess = await pool.get_session(req.session)
    async with sess.lock:
        sess.console_logs.clear()
        sess.network_requests.clear()
        try:
            await sess.page.goto(safe_url, wait_until="domcontentloaded", timeout=20000)
            await asyncio.sleep(0.25)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Navigation failed: {exc}")
        return await sess.get_state(force_frame=True)


@app.post("/session/click")
async def session_click(req: ClickReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    async with sess.lock:
        px = round(req.x * sess.viewport_w)
        py = round(req.y * sess.viewport_h)
        await sess.page.mouse.click(px, py)
        await asyncio.sleep(0.22)
        return await sess.get_state(force_frame=True)


@app.post("/session/type")
async def session_type(req: TypeReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    async with sess.lock:
        if req.key:
            await sess.page.keyboard.press(req.key)
        if req.text:
            await sess.page.keyboard.type(req.text, delay=12)
        if req.pressEnter:
            await sess.page.keyboard.press("Enter")
        await asyncio.sleep(0.2)
        return await sess.get_state(force_frame=True)


@app.post("/session/viewport")
async def session_viewport(req: ViewportReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    async with sess.lock:
        sess.viewport_w = req.width
        sess.viewport_h = req.height
        await sess.page.set_viewport_size({"width": req.width, "height": req.height})
        await asyncio.sleep(0.18)
        return await sess.get_state(force_frame=True)


@app.post("/session/scroll")
async def session_scroll(req: ScrollReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    async with sess.lock:
        await sess.page.mouse.wheel(0, req.deltaY)
        await asyncio.sleep(0.18)
        return await sess.get_state(force_frame=True)


@app.post("/session/interact")
async def session_interact(req: InteractReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    async with sess.lock:
        # Refresh data-gyra-idx attributes first so elementIndex always resolves accurately
        await sess.extract_dom_and_text()
        target_locator = None
        if req.elementIndex is not None:
            target_locator = sess.page.locator(f'[data-gyra-idx="{req.elementIndex}"]').first
        elif req.selector:
            target_locator = sess.page.locator(req.selector).first

        try:
            if req.action == "click":
                if target_locator is None:
                    raise HTTPException(status_code=400, detail="elementIndex or selector is required for click.")
                await target_locator.scroll_into_view_if_needed(timeout=3000)
                await target_locator.click(timeout=req.timeoutMs)
                await asyncio.sleep(0.3)

            elif req.action == "fill":
                if target_locator is None:
                    raise HTTPException(status_code=400, detail="elementIndex or selector is required for fill.")
                await target_locator.scroll_into_view_if_needed(timeout=3000)
                tag_name = await target_locator.evaluate("el => (el.tagName || '').toLowerCase()")
                if tag_name == "select":
                    await target_locator.select_option(req.value or "", timeout=req.timeoutMs)
                else:
                    await target_locator.fill(req.value or "", timeout=req.timeoutMs)
                    if req.pressEnter:
                        await target_locator.press("Enter")
                await asyncio.sleep(0.25)

            elif req.action == "select":
                if target_locator is None:
                    raise HTTPException(status_code=400, detail="elementIndex or selector is required for select.")
                await target_locator.select_option(req.value or "", timeout=req.timeoutMs)
                await asyncio.sleep(0.2)

            elif req.action == "press_key":
                await sess.page.keyboard.press(req.value or "Enter")
                await asyncio.sleep(0.2)

            elif req.action == "scroll":
                await sess.page.mouse.wheel(0, req.deltaY)
                await asyncio.sleep(0.2)

            elif req.action == "wait_for":
                if req.selector:
                    await sess.page.locator(req.selector).first.wait_for(state="visible", timeout=req.timeoutMs)
                elif req.value:
                    await sess.page.get_by_text(req.value).first.wait_for(state="visible", timeout=req.timeoutMs)
                else:
                    await asyncio.sleep(min(req.timeoutMs / 1000.0, 3.0))
            else:
                raise HTTPException(status_code=400, detail=f"Unsupported interaction action: {req.action}")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Browser {req.action} failed: {exc}")

        return await sess.get_state(force_frame=True)


@app.post("/session/action/{kind}")
async def session_nav_action(kind: str, session: str | None = Query(default=None)) -> dict[str, Any]:
    sess = await pool.get_session(session)
    async with sess.lock:
        if kind == "back":
            await sess.page.go_back(wait_until="domcontentloaded")
        elif kind == "forward":
            await sess.page.go_forward(wait_until="domcontentloaded")
        elif kind == "reload":
            await sess.page.reload(wait_until="domcontentloaded")
        else:
            raise HTTPException(status_code=400, detail="Unsupported action")
        await asyncio.sleep(0.2)
        return await sess.get_state(force_frame=True)


@app.post("/crawl/render")
async def crawl_render_html(req: RenderHtmlReq) -> dict[str, Any]:
    safe_url = _validate_url(req.url)
    browser = await pool._ensure_browser()
    ctx = await browser.new_context(viewport={"width": 1280, "height": 800})
    try:
        page = await ctx.new_page()
        res = await page.goto(safe_url, wait_until="domcontentloaded", timeout=18000)
        await asyncio.sleep(req.waitMs / 1000.0)
        html = await page.content()
        title = await page.title()
        return {
            "ok": True,
            "url": page.url,
            "title": title,
            "status": res.status if res else 200,
            "html": html[:450000],
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Headless render failed: {exc}")
    finally:
        await ctx.close()


@app.get("/session/stream")
async def session_stream(request: Request, session: str | None = Query(default=None)):
    sess = await pool.get_session(session)

    async def event_gen():
        while not await request.is_disconnected():
            try:
                frame = await sess.capture_frame(force=True)
                payload = json.dumps(
                    {
                        "session": sess.session_id,
                        "url": sess.page.url,
                        "title": await sess.page.title(),
                        "frame": frame,
                        "consoleCount": len(sess.console_logs),
                        "errorCount": sum(1 for c in sess.console_logs if c["level"] == "error"),
                        "agentRunning": sess.agent_running,
                    }
                )
                yield f"data: {payload}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            await asyncio.sleep(0.95)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@app.post("/session/screenshot")
async def session_screenshot(req: ScreenshotReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    async with sess.lock:
        if req.width and req.height:
            sess.viewport_w = req.width
            sess.viewport_h = req.height
            await sess.page.set_viewport_size({"width": req.width, "height": req.height})
            await asyncio.sleep(0.15)

        if req.url:
            safe_url = _validate_url(req.url)
            sess.console_logs.clear()
            try:
                await sess.page.goto(safe_url, wait_until="domcontentloaded", timeout=20000)
                await asyncio.sleep(0.3)
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Screenshot navigation failed: {exc}")

        layout_script = """
        () => {
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 800;
          const sw = document.documentElement ? document.documentElement.scrollWidth : vw;
          const sh = document.documentElement ? document.documentElement.scrollHeight : vh;
          const overflowPx = Math.max(0, sw - vw);
          const overflowWarnings = [];
          if (overflowPx > 2) {
            overflowWarnings.push(`Document horizontal overflow: scrollWidth=${sw}px exceeds viewport=${vw}px (+${overflowPx}px)`);
            for (const el of Array.from(document.querySelectorAll('body *')).slice(0, 400)) {
              const r = el.getBoundingClientRect();
              if (r.right > vw + 4 && r.width > 8) {
                const idPart = el.id ? `#${el.id}` : '';
                const clsPart = typeof el.className === 'string' && el.className.trim()
                  ? `.${el.className.trim().split(/\\s+/)[0]}`
                  : '';
                overflowWarnings.push(`<${el.tagName.toLowerCase()}${idPart}${clsPart}> right=${Math.round(r.right)}px`);
                if (overflowWarnings.length >= 8) break;
              }
            }
          }
          const zeroSizeVisibleElements = [];
          for (const el of Array.from(document.querySelectorAll('main, section, header, button, a, input, select, textarea, img, video, svg'))) {
            const st = window.getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) {
              const idPart = el.id ? `#${el.id}` : '';
              zeroSizeVisibleElements.push({
                tag: el.tagName.toLowerCase(),
                selector: `${el.tagName.toLowerCase()}${idPart}`,
                text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim().slice(0, 50),
              });
              if (zeroSizeVisibleElements.length >= 12) break;
            }
          }
          const brokenImages = [];
          for (const img of Array.from(document.querySelectorAll('img'))) {
            if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
              brokenImages.push(String(img.getAttribute('src')).slice(0, 120));
            }
          }
          return {
            viewport: { width: vw, height: vh, scrollWidth: sw, scrollHeight: sh },
            horizontalOverflowPx: overflowPx,
            overflowWarnings,
            zeroSizeVisibleElements,
            brokenImages,
          };
        }
        """
        layout = await sess.page.evaluate(layout_script)
        layout["consoleErrors"] = [
            c["message"] for c in sess.console_logs if c.get("level") == "error"
        ][-15:]

        try:
            if req.selector:
                loc = sess.page.locator(req.selector).first
                await loc.wait_for(state="visible", timeout=6000)
                png_bytes = await loc.screenshot(type="png")
            else:
                png_bytes = await sess.page.screenshot(type="png", full_page=bool(req.fullPage))
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Screenshot capture failed: {exc}")

        await sess.capture_frame(force=True)
        return {
            "ok": True,
            "url": sess.page.url,
            "title": await sess.page.title(),
            "pngBase64": base64.b64encode(png_bytes).decode("ascii"),
            "layout": layout,
        }


@app.post("/session/record")
async def session_record(req: RecordReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    act = (req.action or "record_clip").strip().lower()

    if act == "start":
        if sess.recording:
            return {"ok": True, "recording": True, "frameCount": len(sess.record_frames)}
        sess.record_frames = []
        sess.recording = True
        sess.record_started_ts = time.time()

        async def _capture_loop() -> None:
            try:
                while sess.recording and len(sess.record_frames) < 180:
                    try:
                        raw = await sess.page.screenshot(type="jpeg", quality=76)
                        sess.record_frames.append(raw)
                    except Exception:
                        pass
                    await asyncio.sleep(0.2)
            finally:
                sess.recording = False

        sess._record_task = asyncio.create_task(_capture_loop())
        return {"ok": True, "recording": True, "url": sess.page.url}

    if act == "stop":
        sess.recording = False
        if sess._record_task and not sess._record_task.done():
            try:
                await asyncio.wait_for(sess._record_task, timeout=2.0)
            except Exception:
                sess._record_task.cancel()
        frames = list(sess.record_frames)
        sess.record_frames = []
        elapsed = max(0.5, time.time() - (sess.record_started_ts or time.time()))
        if not frames:
            raw = await sess.page.screenshot(type="jpeg", quality=78)
            frames = [raw, raw]
        eff_fps = max(2.0, min(8.0, len(frames) / elapsed))
        mp4_bytes = await asyncio.to_thread(_encode_jpeg_frames_to_mp4, frames, eff_fps)
        return {
            "ok": True,
            "recording": False,
            "url": sess.page.url,
            "title": await sess.page.title(),
            "durationSec": round(len(frames) / eff_fps, 1),
            "frameCount": len(frames),
            "mp4Base64": base64.b64encode(mp4_bytes).decode("ascii"),
        }

    # Default: one-shot timed recording (`record_clip`) with optional scripted E2E actions
    async with sess.lock:
        if req.url:
            safe_url = _validate_url(req.url)
            try:
                await sess.page.goto(safe_url, wait_until="domcontentloaded", timeout=20000)
                await asyncio.sleep(0.35)
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Recording navigation failed: {exc}")

        fps = max(2.0, min(10.0, float(req.fps or 6.0)))
        interval = 1.0 / fps
        duration_sec = max(1.0, min(15.0, float(req.durationSec or 4.0)))
        frames: list[bytes] = []
        actions_queue = list(req.actions or [])

        async def _capture_for(secs: float) -> None:
            end_ts = time.time() + secs
            while time.time() < end_ts and len(frames) < 120:
                t0 = time.time()
                try:
                    raw = await sess.page.screenshot(type="jpeg", quality=76)
                    frames.append(raw)
                except Exception:
                    break
                sleep_left = interval - (time.time() - t0)
                if sleep_left > 0.01:
                    await asyncio.sleep(sleep_left)

        if actions_queue:
            await _capture_for(0.6)
            for step in actions_queue[:10]:
                s_act = str(step.get("action") or "").lower()
                try:
                    if s_act == "click" and step.get("selector"):
                        await sess.page.locator(str(step["selector"])).first.click(timeout=4000)
                    elif s_act == "fill" and step.get("selector"):
                        await sess.page.locator(str(step["selector"])).first.fill(str(step.get("value") or ""), timeout=4000)
                    elif s_act == "scroll":
                        await sess.page.mouse.wheel(0, int(step.get("deltaY") or 360))
                    elif s_act == "press_key" and step.get("value"):
                        await sess.page.keyboard.press(str(step["value"]))
                except Exception:
                    pass
                wait_s = max(0.3, min(3.0, float(step.get("wait_ms") or 700) / 1000.0))
                await _capture_for(wait_s)
        else:
            await _capture_for(duration_sec)

        if len(frames) < 2:
            raw = await sess.page.screenshot(type="jpeg", quality=78)
            frames.append(raw)

        mp4_bytes = await asyncio.to_thread(_encode_jpeg_frames_to_mp4, frames, fps)
        await sess.capture_frame(force=True)
        return {
            "ok": True,
            "url": sess.page.url,
            "title": await sess.page.title(),
            "durationSec": round(len(frames) / fps, 1),
            "frameCount": len(frames),
            "mp4Base64": base64.b64encode(mp4_bytes).decode("ascii"),
        }


@app.post("/agent/run")
async def run_browser_use_agent(req: AgentRunReq) -> dict[str, Any]:
    sess = await pool.get_session(req.session)
    sess.agent_running = True
    sess.agent_steps = []
    started = time.time()
    try:
        async with sess.lock:
            if req.url:
                safe_url = _validate_url(req.url)
                await sess.page.goto(safe_url, wait_until="domcontentloaded", timeout=20000)
                await asyncio.sleep(0.25)

            elements, visible_text = await sess.extract_dom_and_text()
            title = await sess.page.title()
            err_logs = [c for c in sess.console_logs if c["level"] == "error"]
            failed_reqs = [n for n in sess.network_requests if n.get("status", 200) >= 400]
            sess.agent_steps = [
                {
                    "id": "step-1",
                    "action": f"Inspected live DOM on {sess.page.url}",
                    "detail": f'Title: "{title}" · {len(elements)} interactive controls indexed',
                    "status": "done",
                    "timestamp": time.strftime("%H:%M:%S"),
                },
                {
                    "id": "step-2",
                    "action": "Audited Console & Network telemetry",
                    "detail": f"{len(err_logs)} console errors · {len(failed_reqs)} HTTP >=400 responses",
                    "status": "done",
                    "timestamp": time.strftime("%H:%M:%S"),
                },
            ]
            summary = (
                f'Audited "{title}" ({sess.page.url}) in Gyra Cloud Browser: indexed {len(elements)} '
                f"interactive DOM controls, {len(err_logs)} console errors, and {len(failed_reqs)} failed requests. "
                f"Visible excerpt: {visible_text[:280]}"
            )
            state = await sess.get_state(force_frame=True)
            return {
                "ok": True,
                "mode": "live-audit",
                "durationSec": round(time.time() - started, 2),
                "summary": summary,
                "state": state,
            }
    finally:
        sess.agent_running = False
