import { NextRequest } from "next/server";
import { isDbConfigured } from "@/lib/db";
import { searchCatalog } from "@/lib/db/queries";
import { getOrFetchSearchBrowse } from "@/lib/db/server-cache";
import { getMockSearch } from "@/lib/mock/search-profile";
import { jsonNoCache, handleApiError } from "@/lib/route-utils";
import { checkSearchQuery, parseSearchFilter, parseSearchPage, parseSearchSort } from "@/lib/search-utils";
import { attachTraceHeaders, createRequestId, withSpan } from "@/lib/observability";
import { applyRateLimitHeaders, enforceRateLimit, RATE_LIMIT_POLICIES } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));

  try {
    const { result: rl, blockedResponse } = await enforceRateLimit(request, RATE_LIMIT_POLICIES.search);
    if (blockedResponse) {
      attachTraceHeaders(blockedResponse.headers, requestId, performance.now() - startedAt);
      return blockedResponse;
    }

    const { searchParams } = new URL(request.url);
    const queryCheck = checkSearchQuery(searchParams.get("q") ?? "");
    if (!queryCheck.ok) {
      const bad = jsonNoCache({ error: `Invalid query: ${queryCheck.reason}` }, 400);
      applyRateLimitHeaders(bad.headers, rl);
      attachTraceHeaders(bad.headers, requestId, performance.now() - startedAt);
      return bad;
    }

    const sort = parseSearchSort(searchParams.get("sort"));
    const page = parseSearchPage(searchParams.get("page"));
    const filter = parseSearchFilter(searchParams.get("type"));

    const response = await withSpan(
      "GET /api/listening/search",
      async () => {
        const mock = !isDbConfigured() || process.env.FORCE_MOCK_DATA === "true";
        if (mock) {
          return jsonNoCache(getMockSearch(queryCheck.query, sort, page, filter));
        }

        const fetchResults = () => searchCatalog(queryCheck.query, sort, page, filter);
        const data =
          queryCheck.query === ""
            ? await getOrFetchSearchBrowse(sort, page, filter, fetchResults)
            : await fetchResults();
        return jsonNoCache(data);
      },
      {
        requestId,
        traceparent: request.headers.get("traceparent"),
        attributes: {
          "http.route": "/api/listening/search",
          "search.filter": filter,
          "search.empty_query": queryCheck.query === "",
        },
      }
    );

    applyRateLimitHeaders(response.headers, rl);
    attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
    return response;
  } catch (error: unknown) {
    const res = handleApiError("/api/listening/search", error);
    attachTraceHeaders(res.headers, requestId, performance.now() - startedAt);
    return res;
  }
}
