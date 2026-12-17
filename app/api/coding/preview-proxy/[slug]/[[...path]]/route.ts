import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  runtimeGetPreviewStatus,
  runtimeTouchPreviewForProxy,
} from "@/app/lib/coding/runtimeClient";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

function rewriteHtmlForProxyBase(html: string, baseHref: string): string {
  let out = html;
  // Rewrite root-relative src/href/action ("/foo" -> "/api/coding/preview-proxy/<slug>/foo")
  // Avoid protocol-relative "//..." and already-rewritten "/api/coding/preview-proxy/..."
  out = out.replace(
    /\b(src|href|action)=(["'])\/(?!\/|api\/coding\/preview-proxy\/)([^"']*)\2/gi,
    (_m, attr: string, quote: string, rest: string) => `${attr}=${quote}${baseHref}${rest}${quote}`,
  );

  // Rewrite root-relative client JS fetch("/..."), XHR open(..., "/..."), and EventSource("/...")
  // because browser <base href> only resolves relative URLs, not root-relative ("/...") JS requests.
  const proxyShim = `<script>(function(){var B=${JSON.stringify(baseHref)};function rw(u){if(typeof u==="string"&&u.charCodeAt(0)===47&&u.charCodeAt(1)!==47&&u.indexOf("/api/coding/")!==0){return B+u.slice(1);}return u;}var f=window.fetch;if(typeof f==="function"){window.fetch=function(i,o){if(typeof i==="string"){return f.call(this,rw(i),o);}if(i&&typeof Request!=="undefined"&&i instanceof Request){try{var u=new URL(i.url);if(u.origin===location.origin&&u.pathname.indexOf("/api/coding/")!==0){return f.call(this,new Request(B+u.pathname.slice(1)+u.search,i),o);}}catch(_){}}return f.call(this,i,o);};}if(typeof XMLHttpRequest!=="undefined"){var xo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){var a=Array.prototype.slice.call(arguments);a[1]=rw(u);return xo.apply(this,a);};}if(typeof EventSource!=="undefined"){var ES=window.EventSource;window.EventSource=function(u,c){return new ES(rw(u),c);};window.EventSource.prototype=ES.prototype;}})();</script>`;

  const headInject = (!/<base\s/i.test(out) ? `<base href="${baseHref}">` : "") + proxyShim;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>${headInject}`);
  } else {
    out = `${headInject}\n${out}`;
  }
  return out;
}

async function handleProxy(
  req: Request,
  context: { params: Promise<{ slug: string; path?: string[] }> },
): Promise<Response> {
  const guard = await guardCodingRoute(req, {
    bucket: "preview-proxy",
    limitPerMin: 240,
    requireCsrfHeader: false,
  });
  if (!guard.ok) return guard.response;

  const { slug: rawSlug, path: pathParts } = await context.params;
  const slug = sanitizeProjectSlug(rawSlug);
  const proc = await runtimeTouchPreviewForProxy(slug);

  if (!proc) {
    const status = await runtimeGetPreviewStatus(slug).catch(() => null);
    const isSuspended = status?.lifecycleState === "suspended";
    const safeSlugJson = JSON.stringify(slug);
    return new Response(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${isSuspended ? "Preview Paused" : "Preview Offline"}</title><style>body{margin:0;background:#0b0b0d;color:#e4e4e7;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;text-align:center}.card{max-width:420px;width:100%;border:1px solid rgba(255,255,255,0.1);background:#121318;border-radius:16px;padding:24px}code{background:#18181b;padding:2px 6px;border-radius:6px;font-size:12.5px}p{margin:10px 0 0;color:#a1a1aa;font-size:13px;line-height:1.55}button{margin-top:16px;background:#2563eb;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer}button:hover{background:#1d4ed8}button:disabled{opacity:.6;cursor:default}#st{margin-top:10px;font-size:12px;color:#93c5fd;min-height:16px}</style></head><body><div class="card"><h3 style="margin:0;font-size:16px;font-weight:600">${isSuspended ? `Preview paused for <code>${slug}</code>` : `Preview offline for <code>${slug}</code>`}</h3><p>${isSuspended ? "Paused automatically after 20 minutes of inactivity to save compute. Your files and configuration are intact." : "The preview server is currently stopped. Click below to start it up."}</p><button id="wakeBtn" type="button">${isSuspended ? "Wake Preview" : "Start Preview"}</button><div id="st"></div></div><script>(function(){var btn=document.getElementById("wakeBtn");var st=document.getElementById("st");btn.addEventListener("click",async function(){btn.disabled=true;btn.textContent="Waking server…";st.textContent="";try{var r=await fetch("/api/coding/live/preview",{method:"POST",headers:{"Content-Type":"application/json","x-gyra-client":"gyra-forge"},body:JSON.stringify({project:${safeSlugJson},action:"start"})});var d=await r.json().catch(function(){return{};});if(r.ok&&d.preview&&d.preview.running){st.textContent="Ready — loading preview…";location.reload();}else{st.textContent=d.error||"Unable to start preview. Open Gyra Terminal/Logs to inspect.";btn.disabled=false;btn.textContent="Retry Wake";}}catch(e){st.textContent="Network error while waking preview.";btn.disabled=false;btn.textContent="Retry Wake";}});})();</script></body></html>`,
      {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      },
    );
  }

  const reqUrl = new URL(req.url);
  const subPath = (pathParts ?? []).join("/");
  const targetUrl = `http://127.0.0.1:${proc.port}/${subPath}${reqUrl.search}`;
  const baseHref = `/api/coding/preview-proxy/${slug}/`;

  const forwardHeaders = new Headers();
  for (const [k, v] of req.headers.entries()) {
    const lk = k.toLowerCase();
    if (lk === "host" || lk === "connection" || lk === "content-length" || lk === "cookie") continue;
    forwardHeaders.set(k, v);
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const bodyBuf = hasBody ? await req.arrayBuffer() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body: bodyBuf,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });

    const respHeaders = new Headers();
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    respHeaders.set("Content-Type", contentType);
    respHeaders.set("Cache-Control", "no-store");

    const location = upstream.headers.get("location");
    if (location && location.startsWith("/")) {
      respHeaders.set("Location", `${baseHref}${location.slice(1)}`);
    } else if (location) {
      respHeaders.set("Location", location);
    }

    if (contentType.includes("text/html")) {
      const html = await upstream.text();
      return new Response(rewriteHtmlForProxyBase(html, baseHref), {
        status: upstream.status,
        headers: respHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch (err) {
    return new Response(
      `Preview upstream error: ${err instanceof Error ? err.message : "Unable to reach workspace server"}`,
      { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const HEAD = handleProxy;
