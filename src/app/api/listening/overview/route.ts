import { NextRequest, NextResponse } from "next/server";
import { getOverviewData } from "@/lib/db/queries";
import { getOrFetchOverview } from "@/lib/db/server-cache";
import { isDbConfigured } from "@/lib/db";
import { getMockOverview } from "@/lib/mock/overview-data";
import { parseRangeParam } from "@/lib/range";
import { jsonNoCache, effectiveRequestTimezone, handleApiError } from "@/lib/route-utils";
import { attachTraceHeaders, createRequestId, withSpan } from "@/lib/observability";
import { applyRateLimitHeaders, enforceRateLimit, RATE_LIMIT_POLICIES } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));

  try {
    const { result: rl, blockedResponse } = await enforceRateLimit(request, RATE_LIMIT_POLICIES.read);
    if (blockedResponse) {
      attachTraceHeaders(blockedResponse.headers, requestId, performance.now() - startedAt);
      return blockedResponse;
    }

    const { searchParams } = new URL(request.url);
    const rawRange = searchParams.get("range") ?? "1w";
    const sel = parseRangeParam(rawRange);

    if (!sel) {
      const bad = NextResponse.json(
        {
          error: `Invalid range parameter: '${rawRange}'. Use a preset (1d, 1w, 1m, 6m, 1y, all) or YYYY-MM-DD..YYYY-MM-DD.`,
        },
        { status: 400 }
      );
      applyRateLimitHeaders(bad.headers, rl);
      attachTraceHeaders(bad.headers, requestId, performance.now() - startedAt);
      return bad;
    }

    const tz = effectiveRequestTimezone(request);

    const response = await withSpan(
      "GET /api/listening/overview",
      async () => {
        // Zero-config preview fallback when DATABASE_URL is not configured or FORCE_MOCK_DATA is enabled
        if (!isDbConfigured() || process.env.FORCE_MOCK_DATA === "true") {
          return jsonNoCache(getMockOverview(sel, tz));
        }

        const overviewData = await getOrFetchOverview(sel, tz || "", () =>
          getOverviewData(sel, tz)
        );

        return jsonNoCache(overviewData);
      },
      {
        requestId,
        traceparent: request.headers.get("traceparent"),
        attributes: { "http.route": "/api/listening/overview", "query.range": rawRange },
      }
    );

    applyRateLimitHeaders(response.headers, rl);
    attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
    return response;
  } catch (error: unknown) {
    const res = handleApiError("/api/listening/overview", error);
    attachTraceHeaders(res.headers, requestId, performance.now() - startedAt);
    return res;
  }
}
