import { NextRequest, NextResponse } from "next/server";
import type { RadioStation } from "@/lib/atlas-types";
import { cacheStore } from "@/lib/cache-store";
import { attachTraceHeaders, createRequestId, withSpan } from "@/lib/observability";
import { applyRateLimitHeaders, enforceRateLimit, RATE_LIMIT_POLICIES } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const USER_AGENT = "ListeningIndex/1.0";
const CACHE_TTL_SEC = 10 * 60;

interface RadioBrowserStation {
  stationuuid?: string;
  name?: string;
  url_resolved?: string;
  url?: string;
  country?: string;
  countrycode?: string;
  tags?: string;
  bitrate?: number;
  favicon?: string;
  codec?: string;
  lastcheckok?: number;
}

function isSafeHttpsAudioUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));

  const { result: rl, blockedResponse } = await enforceRateLimit(request, RATE_LIMIT_POLICIES.radio);
  if (blockedResponse) {
    attachTraceHeaders(blockedResponse.headers, requestId, performance.now() - startedAt);
    return blockedResponse;
  }

  const { searchParams } = new URL(request.url);
  const rawCountry = (searchParams.get("country") || "").trim().toUpperCase();
  const rawTag = (searchParams.get("tag") || "").trim().toLowerCase().slice(0, 32);

  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : "";
  const tag = /^[a-z0-9\s-]+$/.test(rawTag) ? rawTag : "";
  const cacheKey = `li:radio:v1:${country}|${tag}`;

  const response = await withSpan(
    "GET /api/listening/radio",
    async () => {
      const cached = await cacheStore.getJson<RadioStation[]>(cacheKey);
      if (cached) {
        return NextResponse.json({ stations: cached, cached: true, backend: cacheStore.getActiveBackend() });
      }

      const query = new URLSearchParams({
        limit: "10",
        order: "votes",
        reverse: "true",
        hidebroken: "true",
        is_https: "true",
      });
      if (country) query.set("countrycode", country);
      if (tag) query.set("tag", tag);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(
          `https://all.api.radio-browser.info/json/stations/search?${query.toString()}`,
          {
            signal: controller.signal,
            headers: {
              "User-Agent": USER_AGENT,
              Accept: "application/json",
            },
            cache: "no-store",
          }
        );
        if (!res.ok) {
          return NextResponse.json({ stations: [], error: `Radio directory HTTP ${res.status}` });
        }
        const raw = (await res.json()) as RadioBrowserStation[];
        const stations: RadioStation[] = (Array.isArray(raw) ? raw : [])
          .filter((s) => s.lastcheckok !== 0 && isSafeHttpsAudioUrl(s.url_resolved || s.url))
          .slice(0, 8)
          .map((s) => ({
            stationuuid: String(s.stationuuid || s.name || Math.random()),
            name: String(s.name || "Untitled station").trim().slice(0, 80),
            url: String(s.url_resolved || s.url),
            country: String(s.country || country || "Global"),
            countrycode: String(s.countrycode || country || ""),
            tags: String(s.tags || "")
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
              .slice(0, 4)
              .join(", "),
            bitrate: Number(s.bitrate) || 0,
            favicon: isSafeHttpsAudioUrl(s.favicon) ? s.favicon : undefined,
            codec: s.codec ? String(s.codec).toUpperCase().slice(0, 10) : undefined,
          }));

        await cacheStore.setJson(cacheKey, stations, CACHE_TTL_SEC);
        return NextResponse.json({ stations, cached: false, backend: cacheStore.getActiveBackend() });
      } catch {
        return NextResponse.json({ stations: [], error: "Live radio directory temporarily unavailable." });
      } finally {
        clearTimeout(timer);
      }
    },
    {
      requestId,
      traceparent: request.headers.get("traceparent"),
      attributes: { "http.route": "/api/listening/radio", "radio.country": country, "radio.tag": tag },
    }
  );

  applyRateLimitHeaders(response.headers, rl);
  attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
  return response;
}
