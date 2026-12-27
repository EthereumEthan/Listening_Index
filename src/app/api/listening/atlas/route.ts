import { NextRequest, NextResponse } from "next/server";
import { ATLAS_COUNTRY_META } from "@/lib/atlas-map-data";
import { ATLAS_FALLBACK_DATA } from "@/lib/atlas-fallback";
import { cacheStore } from "@/lib/cache-store";
import { attachTraceHeaders, createRequestId, withSpan } from "@/lib/observability";
import { applyRateLimitHeaders, enforceRateLimit, RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import type {
  AtlasChartSong,
  AtlasCoListenEdge,
  AtlasCoListenGraph,
  AtlasCoListenNode,
  AtlasCountry,
  AtlasNeighborEdge,
  AtlasNeighborGraph,
  AtlasNeighborNode,
  AtlasPayload,
  AtlasRange,
} from "@/lib/atlas-types";

export const dynamic = "force-dynamic";

const USER_AGENT = "ListeningIndex/1.0";
const CACHE_TTL_SEC = 20 * 60;
const FETCH_TIMEOUT_MS = 4500;
const SIM_ALGO =
  "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30";

const SEED_ARTISTS: ReadonlyArray<{ name: string; mbid: string }> = [
  { name: "Radiohead", mbid: "a74b1b7f-71a5-4011-9441-d0b5e4122711" },
  { name: "Daft Punk", mbid: "056e4f3e-d505-4dad-8ec1-d04f521cbb56" },
  { name: "The Beatles", mbid: "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d" },
  { name: "Kendrick Lamar", mbid: "381086ea-f511-4aba-bdf9-71c753dc5077" },
  { name: "Pink Floyd", mbid: "83d91898-7763-47d7-b03b-b92132375c47" },
];

const DEFAULT_CHART_COUNTRIES = ["US", "GB", "JP", "KR", "BR", "FR", "DE"];

async function getCached<T>(key: string): Promise<T | null> {
  return cacheStore.getJson<T>(`li:atlas:v1:${key}`);
}

async function setCached(key: string, data: unknown, ttlSec = CACHE_TTL_SEC): Promise<void> {
  await cacheStore.setJson(`li:atlas:v1:${key}`, data, ttlSec);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeUsername(raw: string | null): string {
  const clean = (raw || "").trim().slice(0, 64);
  if (!clean || !/^[a-zA-Z0-9._-]+$/.test(clean)) return ATLAS_FALLBACK_DATA.neighbors.root;
  return clean;
}

function sanitizeChartCode(raw: string | null): string | null {
  const clean = (raw || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(clean)) return clean;
  return null;
}

async function fetchArtistMap(range: AtlasRange): Promise<AtlasCountry[] | null> {
  const cacheKey = `map:${range}`;
  const hit = await getCached<AtlasCountry[]>(cacheKey);
  if (hit) return hit;

  try {
    const raw = await fetchJsonWithTimeout<{
      payload?: {
        artist_map?: Array<{
          country: string;
          artist_count: number;
          listen_count: number;
          artists?: Array<{ artist_name: string; listen_count: number }>;
        }>;
      };
    }>(`https://api.listenbrainz.org/1/stats/sitewide/artist-map?range=${range}`);

    const list = raw?.payload?.artist_map;
    if (!Array.isArray(list) || list.length === 0) return null;

    const countries: AtlasCountry[] = list
      .filter((c) => c && typeof c.country === "string" && c.listen_count > 0)
      .sort((a, b) => b.listen_count - a.listen_count)
      .map((c) => {
        const meta = ATLAS_COUNTRY_META[c.country];
        return {
          code: c.country,
          iso2: meta?.iso2 || "",
          name: meta?.name || c.country,
          listens: c.listen_count,
          artists: c.artist_count,
          topArtists: (c.artists || []).slice(0, 5).map((a) => ({
            name: a.artist_name,
            listens: a.listen_count,
          })),
        };
      });

    await setCached(cacheKey, countries);
    return countries;
  } catch {
    return null;
  }
}

async function fetchCountryChart(iso2: string): Promise<AtlasChartSong[]> {
  const cacheKey = `chart:${iso2}`;
  const hit = await getCached<AtlasChartSong[]>(cacheKey);
  if (hit) return hit;

  try {
    const raw = await fetchJsonWithTimeout<{
      feed?: {
        results?: Array<{
          name?: string;
          artistName?: string;
          artworkUrl100?: string;
          url?: string;
        }>;
      };
    }>(
      `https://rss.marketingtools.apple.com/api/v2/${iso2.toLowerCase()}/music/most-played/10/songs.json`,
      3800
    );
    const songs = (raw?.feed?.results || [])
      .filter((r) => r?.name && r?.artistName)
      .slice(0, 10)
      .map((r) => ({
        name: String(r.name),
        artist: String(r.artistName),
        artwork: r.artworkUrl100,
        url: r.url,
      }));
    if (songs.length > 0) await setCached(cacheKey, songs, 30 * 60);
    return songs;
  } catch {
    return ATLAS_FALLBACK_DATA.countryCharts[iso2] || [];
  }
}

async function fetchUserNeighbors(username: string): Promise<AtlasNeighborGraph | null> {
  const cacheKey = `neighbors:${username.toLowerCase()}`;
  const hit = await getCached<AtlasNeighborGraph>(cacheKey);
  if (hit) return hit;

  try {
    const raw = await fetchJsonWithTimeout<{
      payload?: Array<{ user_name: string; similarity: number }>;
    }>(
      `https://api.listenbrainz.org/1/user/${encodeURIComponent(username)}/similar-users`,
      4500
    );
    const top = (raw?.payload || [])
      .filter((n) => n?.user_name && typeof n.similarity === "number")
      .slice(0, 12);

    if (top.length === 0) return null;

    const nodes: AtlasNeighborNode[] = [
      { userName: username, similarity: 1 },
      ...top.map((n) => ({ userName: n.user_name, similarity: n.similarity })),
    ];
    const memberSet = new Set(nodes.map((n) => n.userName));
    const edgeMap = new Map<string, AtlasNeighborEdge>();
    const addEdge = (a: string, b: string, similarity: number) => {
      if (a === b) return;
      const key = [a, b].sort().join("||");
      const prev = edgeMap.get(key);
      if (!prev || prev.similarity < similarity) {
        edgeMap.set(key, { source: a, target: b, similarity });
      }
    };

    for (const n of top) addEdge(username, n.user_name, n.similarity);

    // 2nd hop (capped to top 8 neighbors for speed & politeness)
    const hopResults = await Promise.allSettled(
      top.slice(0, 8).map((n) =>
        fetchJsonWithTimeout<{
          payload?: Array<{ user_name: string; similarity: number }>;
        }>(
          `https://api.listenbrainz.org/1/user/${encodeURIComponent(n.user_name)}/similar-users`,
          3000
        ).then((res) => ({ user: n.user_name, items: res?.payload || [] }))
      )
    );
    for (const result of hopResults) {
      if (result.status !== "fulfilled") continue;
      for (const peer of result.value.items) {
        if (memberSet.has(peer.user_name)) {
          addEdge(result.value.user, peer.user_name, peer.similarity);
        }
      }
    }

    const graph: AtlasNeighborGraph = {
      root: username,
      nodes,
      edges: [...edgeMap.values()],
    };
    await setCached(cacheKey, graph, 15 * 60);
    return graph;
  } catch {
    return null;
  }
}

async function fetchCoListening(): Promise<AtlasCoListenGraph | null> {
  const cacheKey = "colisten:default";
  const hit = await getCached<AtlasCoListenGraph>(cacheKey);
  if (hit) return hit;

  try {
    const results = await Promise.allSettled(
      SEED_ARTISTS.map(async (seed) => {
        const res = await fetchJsonWithTimeout<
          Array<{ artist_name?: string; name?: string; score?: number }>
        >(
          `https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${seed.mbid}&algorithm=${SIM_ALGO}`,
          4500
        );
        return {
          seed: seed.name,
          similar: (Array.isArray(res) ? res : [])
            .map((item) => ({
              name: String(item.artist_name || item.name || "").trim(),
              score: typeof item.score === "number" ? item.score : 0,
            }))
            .filter((s) => s.name && s.name !== seed.name)
            .slice(0, 6),
        };
      })
    );

    const fulfilled = results
      .filter(
        (r): r is PromiseFulfilledResult<{ seed: string; similar: Array<{ name: string; score: number }> }> =>
          r.status === "fulfilled" && r.value.similar.length > 0
      )
      .map((r) => r.value);

    if (fulfilled.length < 3) return null;

    const artistMap = new Map<string, AtlasCoListenNode>();
    const edges: AtlasCoListenEdge[] = [];
    const seenEdge = new Set<string>();
    const seedNames = fulfilled.map((f) => f.seed);

    for (const group of fulfilled) {
      if (!artistMap.has(group.seed)) {
        artistMap.set(group.seed, { id: group.seed, isSeed: true, degree: 0 });
      } else {
        artistMap.get(group.seed)!.isSeed = true;
      }
      for (const sim of group.similar) {
        if (!artistMap.has(sim.name)) {
          artistMap.set(sim.name, { id: sim.name, isSeed: false, degree: 0 });
        }
        const key = [group.seed, sim.name].sort().join("::");
        if (!seenEdge.has(key)) {
          seenEdge.add(key);
          edges.push({ source: group.seed, target: sim.name, score: sim.score });
          artistMap.get(group.seed)!.degree++;
          artistMap.get(sim.name)!.degree++;
        }
      }
    }

    const kept = new Set(seedNames);
    for (const [name, info] of artistMap) {
      if (info.degree >= 2) kept.add(name);
    }
    for (const group of fulfilled) {
      let added = 0;
      for (const sim of group.similar) {
        if (!kept.has(sim.name) && added < 2) {
          kept.add(sim.name);
          added++;
        }
      }
    }

    const graph: AtlasCoListenGraph = {
      seeds: seedNames,
      nodes: [...artistMap.values()].filter((n) => kept.has(n.id)),
      edges: edges.filter((e) => kept.has(e.source) && kept.has(e.target)),
    };
    await setCached(cacheKey, graph, 60 * 60);
    return graph;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));

  const { result: rl, blockedResponse } = await enforceRateLimit(request, RATE_LIMIT_POLICIES.read);
  if (blockedResponse) {
    attachTraceHeaders(blockedResponse.headers, requestId, performance.now() - startedAt);
    return blockedResponse;
  }

  const { searchParams } = new URL(request.url);
  const rangeParam: AtlasRange =
    searchParams.get("range") === "all_time" ? "all_time" : "month";
  const username = sanitizeUsername(searchParams.get("user"));
  const singleChart = sanitizeChartCode(searchParams.get("chart"));
  const only = searchParams.get("only") || "full";

  const response = await withSpan(
    "GET /api/listening/atlas",
    async () => {
      // Lightweight endpoint when clicking a country to lazy-load its live chart
      if (singleChart && only === "chart") {
        const songs = await fetchCountryChart(singleChart);
        return NextResponse.json({ iso2: singleChart, songs });
      }

      // Lightweight endpoint when exploring a custom ListenBrainz username
      if (only === "neighbors") {
        const liveNeighbors = await fetchUserNeighbors(username);
        return NextResponse.json({
          source: liveNeighbors ? "live" : "snapshot",
          neighbors: liveNeighbors || ATLAS_FALLBACK_DATA.neighbors,
        });
      }

      const [countries, neighbors, coListening, chartEntries] = await Promise.all([
        fetchArtistMap(rangeParam),
        fetchUserNeighbors(username),
        fetchCoListening(),
        Promise.all(
          DEFAULT_CHART_COUNTRIES.map(async (cc) => [cc, await fetchCountryChart(cc)] as const)
        ),
      ]);

      const countryCharts: Record<string, AtlasChartSong[]> = {
        ...ATLAS_FALLBACK_DATA.countryCharts,
      };
      for (const [cc, songs] of chartEntries) {
        if (songs.length > 0) countryCharts[cc] = songs;
      }

      const isLive = Boolean(countries || neighbors || coListening);

      const payload: AtlasPayload = {
        source: isLive ? "live" : "snapshot",
        range: rangeParam,
        fetchedAt: new Date().toISOString(),
        countries: countries || ATLAS_FALLBACK_DATA.countries,
        countryCharts,
        neighbors: neighbors || ATLAS_FALLBACK_DATA.neighbors,
        coListening: coListening || ATLAS_FALLBACK_DATA.coListening,
      };

      return NextResponse.json(payload);
    },
    {
      requestId,
      traceparent: request.headers.get("traceparent"),
      attributes: { "http.route": "/api/listening/atlas", "atlas.only": only, "atlas.range": rangeParam },
    }
  );

  applyRateLimitHeaders(response.headers, rl);
  attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
  return response;
}
