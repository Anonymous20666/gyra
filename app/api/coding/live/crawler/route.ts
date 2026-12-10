import { NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { runLiveWebCrawl } from "@/app/lib/coding/liveCrawler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-crawler",
    limitPerMin: 20,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      url?: string;
      strategy?: "adaptive" | "bfs_docs" | "focused";
      maxDepth?: number;
      maxPages?: number;
      jsRender?: boolean;
    };

    if (!body.url?.trim()) {
      return NextResponse.json({ ok: false, error: "Target URL is required." }, { status: 400 });
    }

    const result = await runLiveWebCrawl({
      url: body.url,
      strategy: body.strategy,
      maxDepth: body.maxDepth,
      maxPages: body.maxPages,
      jsRender: body.jsRender,
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Crawl failed" },
      { status: 422 },
    );
  }
}
