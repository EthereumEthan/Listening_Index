import { revalidateTag } from "next/cache";
import type { OverviewData, StreamLogData, SessionData } from "./queries/types";
import type { CalendarData } from "@/lib/calendar";
import type { TastePhasesData } from "@/lib/taste/types";
import type { SearchFilter, SearchResponse, SearchSort } from "@/lib/search-types";
import { formatRangeParam, type RangeSelection } from "@/lib/range";
import { KeyedAsyncCache } from "../async-utils";
import { cacheStore as distributedCache } from "../cache-store";
import { incrementCounter } from "../observability";
import { sanitizeTimezone } from "./queries/helpers";

type ListeningData =
  | OverviewData
  | StreamLogData
  | SessionData
  | CalendarData
  | SearchResponse;
const globalForCache = globalThis as unknown as {
  __boundedListeningCache?: KeyedAsyncCache<ListeningData>;
  __tasteCache?: KeyedAsyncCache<TastePhasesData>;
};
// One refresh asks for six Overview ranges, the Stream Log and Sessions, keyed by timezone,
// so the default of 16 in-flight keys turns a few concurrent visitors into 429s.
const MAX_CACHE_ENTRIES = 128;
const MAX_IN_FLIGHT_KEYS = 64;
const LISTENING_CACHE_TTL_SEC = 60;
const cacheStore = globalForCache.__boundedListeningCache ??=
  new KeyedAsyncCache<ListeningData>(LISTENING_CACHE_TTL_SEC * 1000, MAX_CACHE_ENTRIES, MAX_IN_FLIGHT_KEYS);
let cacheEpoch = 0;

/**
 * Taste phases describe months of listening, so a sync's few new Plays don't move them.
 * They keep for a day in their own cache, which syncs and enrichment leave alone.
 * Only a history upload, which can rewrite years of Plays, clears it (`clearTasteCache`).
 */
export const TASTE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TASTE_CACHE_TTL_SEC = Math.floor(TASTE_CACHE_TTL_MS / 1000);
const tasteStore = globalForCache.__tasteCache ??=
  new KeyedAsyncCache<TastePhasesData>(TASTE_CACHE_TTL_MS, 32, 16);
let tasteEpoch = 0;

export function clearTasteCache(): void {
  tasteEpoch++;
  tasteStore.clear();
  if (distributedCache.getActiveBackend() === "redis") {
    void distributedCache.bumpEpoch("taste");
  }
}
const cacheClearListeners: Array<() => void> = [];

function timezoneIdentity(timezone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: sanitizeTimezone(timezone),
  }).resolvedOptions().timeZone;
}

export function registerCacheClearListener(listener: () => void): void {
  cacheClearListeners.push(listener);
}

export function clearServerCache(): void {
  cacheEpoch++;
  cacheStore.clear();
  if (distributedCache.getActiveBackend() === "redis") {
    void distributedCache.bumpEpoch("listening");
  }
  for (const listener of cacheClearListeners) listener();
  try {
    revalidateTag("listening-data", "max");
  } catch {
    // Cache invalidation also runs outside a Next.js request.
  }
}

function withDistributedL2<T>(
  namespace: "listening" | "taste",
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): () => Promise<T> {
  if (distributedCache.getActiveBackend() !== "redis") {
    return () => {
      incrementCounter(`cache.${namespace}.miss`);
      return fetcher();
    };
  }
  return async () => {
    const remoteEpoch = await distributedCache.getEpoch(namespace);
    const redisKey = `li:v1:${namespace}:${remoteEpoch}:${key}`;
    const hit = await distributedCache.getJson<T>(redisKey);
    if (hit !== null) {
      incrementCounter(`cache.${namespace}.redis_hit`);
      return hit;
    }
    incrementCounter(`cache.${namespace}.miss`);
    const fresh = await fetcher();
    await distributedCache.setJson(redisKey, fresh, ttlSeconds);
    return fresh;
  };
}

export function getOrFetchOverview<T extends OverviewData = OverviewData>(
  sel: RangeSelection,
  timezone: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const logicalKey = JSON.stringify(["overview", formatRangeParam(sel), timezoneIdentity(timezone)]);
  return cacheStore.getOrFetch(
    JSON.stringify([cacheEpoch, logicalKey]),
    withDistributedL2("listening", logicalKey, LISTENING_CACHE_TTL_SEC, fetcher),
    () => cacheEpoch
  ) as Promise<T>;
}

export interface StreamLogPageIdentity {
  cursor?: string;
  cursorId?: string;
  prevPlayedAt?: string;
}

export function getOrFetchStreamLog<T extends StreamLogData = StreamLogData>(
  limit: number,
  timezone: string,
  fetcher: () => Promise<T>,
  page: StreamLogPageIdentity = {}
): Promise<T> {
  if (limit > 250) return fetcher();
  const logicalKey = JSON.stringify([
    "stream-log",
    limit,
    timezoneIdentity(timezone),
    page.cursor ?? null,
    page.cursorId ?? null,
    page.prevPlayedAt ?? null,
  ]);
  const key = JSON.stringify([cacheEpoch, logicalKey]);
  return cacheStore.getOrFetch(
    key,
    withDistributedL2("listening", logicalKey, LISTENING_CACHE_TTL_SEC, fetcher),
    () => cacheEpoch
  ) as Promise<T>;
}

export function getOrFetchSession<T extends SessionData = SessionData>(
  fetcher: () => Promise<T>
): Promise<T> {
  const logicalKey = JSON.stringify(["session"]);
  return cacheStore.getOrFetch(
    JSON.stringify([cacheEpoch, logicalKey]),
    withDistributedL2("listening", logicalKey, LISTENING_CACHE_TTL_SEC, fetcher),
    () => cacheEpoch
  ) as Promise<T>;
}

export function getOrFetchCalendar<T extends CalendarData = CalendarData>(
  timezone: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const logicalKey = JSON.stringify(["calendar", timezoneIdentity(timezone)]);
  const key = JSON.stringify([cacheEpoch, logicalKey]);
  return cacheStore.getOrFetch(
    key,
    withDistributedL2("listening", logicalKey, LISTENING_CACHE_TTL_SEC, fetcher),
    () => cacheEpoch
  ) as Promise<T>;
}

export function getOrFetchTaste<T extends TastePhasesData = TastePhasesData>(
  timezone: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const logicalKey = JSON.stringify(["taste", timezoneIdentity(timezone)]);
  const key = JSON.stringify([tasteEpoch, logicalKey]);
  return tasteStore.getOrFetch(
    key,
    withDistributedL2("taste", logicalKey, TASTE_CACHE_TTL_SEC, fetcher),
    () => tasteEpoch
  ) as Promise<T>;
}

/** Caches the empty-query Search browse, which every visit to Search opens on. Typed queries are not cached. */
export function getOrFetchSearchBrowse<T extends SearchResponse = SearchResponse>(
  sort: SearchSort,
  page: number,
  filter: SearchFilter,
  fetcher: () => Promise<T>
): Promise<T> {
  const logicalKey = JSON.stringify(["search-browse", sort, page, filter]);
  const key = JSON.stringify([cacheEpoch, logicalKey]);
  return cacheStore.getOrFetch(
    key,
    withDistributedL2("listening", logicalKey, LISTENING_CACHE_TTL_SEC, fetcher),
    () => cacheEpoch
  ) as Promise<T>;
}
