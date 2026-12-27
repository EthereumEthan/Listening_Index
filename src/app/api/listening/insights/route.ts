import { NextRequest, NextResponse } from "next/server";
import { getDb, isDbConfigured } from "@/lib/db";
import { MOCK_DATA } from "@/lib/mock/overview-data";
import { attachTraceHeaders, createRequestId, withSpan } from "@/lib/observability";
import { applyRateLimitHeaders, enforceRateLimit, RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import type { ListeningInsightsPayload } from "@/lib/atlas-types";

export const dynamic = "force-dynamic";

function buildDemoInsights(): ListeningInsightsPayload {
  const overview = MOCK_DATA.overview["6m"] || MOCK_DATA.overview["1m"];
  const allTracks = overview.topTracks;
  const totalTopPlays = allTracks.reduce((sum, t) => sum + t.plays, 0);
  const totalArtistPlays = overview.topArtists.reduce((sum, a) => sum + a.count, 0);
  const totalPlays = overview.rawMetrics.trackCount || totalTopPlays || 1;
  const uniqueTracks = Math.max(allTracks.length * 14, Math.round(totalPlays * 0.42));
  const uniqueArtists = overview.rawMetrics.artistCount || Math.max(overview.topArtists.length * 12, 1);

  return {
    source: "demo",
    rangeLabel: "Demo archive · 6m",
    totalPlays,
    uniqueTracks,
    uniqueArtists,
    repeatRatePct: Math.min(95, Math.max(15, Math.round(((totalPlays - uniqueTracks) / totalPlays) * 100))),
    discoveryRatePct: Math.max(5, Math.round((uniqueTracks / totalPlays) * 100)),
    concentrationTop5Pct: Math.min(
      100,
      Math.round((totalArtistPlays / Math.max(totalPlays, 1)) * 100)
    ),
    artistsPer100Plays: Math.round((uniqueArtists / Math.max(totalPlays, 1)) * 1000) / 10,
    peakHour: 22,
    forgottenFavorites: [
      { key: "demo-1", name: "The Beatles", kind: "artist", plays: 94, lastPlayedAt: "2026-08-19T00:00:00Z", daysSince: 127 },
      { key: "demo-2", name: "Beach House", kind: "artist", plays: 62, lastPlayedAt: "2026-09-02T00:00:00Z", daysSince: 113 },
      { key: "demo-3", name: "David Bowie", kind: "artist", plays: 51, lastPlayedAt: "2026-09-18T00:00:00Z", daysSince: 97 },
      { key: "demo-4", name: "Nirvana", kind: "artist", plays: 43, lastPlayedAt: "2026-10-04T00:00:00Z", daysSince: 81 },
    ],
    topLoops: allTracks.slice(0, 5).map((t) => ({
      key: t.id,
      name: t.name,
      artist: t.artist,
      plays: t.plays,
    })),
  };
}

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));

  const { result: rl, blockedResponse } = await enforceRateLimit(request, RATE_LIMIT_POLICIES.read);
  if (blockedResponse) {
    attachTraceHeaders(blockedResponse.headers, requestId, performance.now() - startedAt);
    return blockedResponse;
  }

  const response = await withSpan(
    "GET /api/listening/insights",
    async () => {
      if (process.env.FORCE_MOCK_DATA === "true" || !isDbConfigured()) {
        return NextResponse.json(buildDemoInsights());
      }

      try {
        const sql = getDb();

        const [summaryRows, topArtistRows, loopRows, forgottenRows, peakRows] = await Promise.all([
          sql`
            SELECT
              COUNT(*)::int AS total_plays,
              COUNT(DISTINCT p.track_id)::int AS unique_tracks,
              COUNT(DISTINCT COALESCE(t.artist_id, t.artist_group_key, t.artist_name))::int AS unique_artists
            FROM plays p
            JOIN tracks t ON t.id = p.track_id;
          `,
          sql`
            SELECT SUM(cnt)::int AS top5_plays
            FROM (
              SELECT COUNT(*)::int AS cnt
              FROM plays p
              JOIN tracks t ON t.id = p.track_id
              GROUP BY COALESCE(t.artist_id, t.artist_group_key, t.artist_name)
              ORDER BY cnt DESC
              LIMIT 5
            ) s;
          `,
          sql`
            SELECT
              t.id,
              t.name,
              COALESCE(a.name, t.artist_name, 'Unknown') AS artist,
              COUNT(*)::int AS plays
            FROM plays p
            JOIN tracks t ON t.id = p.track_id
            LEFT JOIN artists a ON a.id = t.artist_id
            GROUP BY t.id, t.name, a.name, t.artist_name
            ORDER BY plays DESC
            LIMIT 5;
          `,
          sql`
            SELECT
              COALESCE(t.artist_id, t.artist_group_key, t.artist_name) AS key,
              MAX(COALESCE(a.name, t.artist_name, 'Unknown')) AS name,
              COUNT(*)::int AS plays,
              MAX(p.played_at) AS last_played_at,
              EXTRACT(DAY FROM (NOW() - MAX(p.played_at)))::int AS days_since
            FROM plays p
            JOIN tracks t ON t.id = p.track_id
            LEFT JOIN artists a ON a.id = t.artist_id
            GROUP BY COALESCE(t.artist_id, t.artist_group_key, t.artist_name)
            HAVING COUNT(*) >= 10 AND MAX(p.played_at) < NOW() - INTERVAL '45 days'
            ORDER BY plays DESC
            LIMIT 6;
          `,
          sql`
            SELECT EXTRACT(HOUR FROM played_at)::int AS hr, COUNT(*)::int AS cnt
            FROM plays
            GROUP BY hr
            ORDER BY cnt DESC
            LIMIT 1;
          `,
        ]);

        const totalPlays = Number(summaryRows[0]?.total_plays || 0);
        if (totalPlays === 0) {
          return NextResponse.json(buildDemoInsights());
        }
        const uniqueTracks = Number(summaryRows[0]?.unique_tracks || 0);
        const uniqueArtists = Number(summaryRows[0]?.unique_artists || 0);
        const top5Plays = Number(topArtistRows[0]?.top5_plays || 0);

        const payload: ListeningInsightsPayload = {
          source: "database",
          rangeLabel: "All recorded plays",
          totalPlays,
          uniqueTracks,
          uniqueArtists,
          repeatRatePct: Math.max(0, Math.min(100, Math.round(((totalPlays - uniqueTracks) / totalPlays) * 100))),
          discoveryRatePct: Math.max(0, Math.min(100, Math.round((uniqueTracks / totalPlays) * 100))),
          concentrationTop5Pct: Math.max(0, Math.min(100, Math.round((top5Plays / totalPlays) * 100))),
          artistsPer100Plays: Math.round((uniqueArtists / totalPlays) * 1000) / 10,
          peakHour: peakRows[0]?.hr != null ? Number(peakRows[0].hr) : null,
          forgottenFavorites: forgottenRows.map((r) => ({
            key: String(r.key || ""),
            name: String(r.name || "Unknown"),
            kind: "artist",
            plays: Number(r.plays || 0),
            lastPlayedAt: new Date(r.last_played_at).toISOString(),
            daysSince: Math.max(0, Number(r.days_since || 0)),
          })),
          topLoops: loopRows.map((r) => ({
            key: String(r.id),
            name: String(r.name || "Unknown"),
            artist: String(r.artist || "Unknown"),
            plays: Number(r.plays || 0),
          })),
        };

        return NextResponse.json(payload);
      } catch (err) {
        console.warn("[INSIGHTS API] Falling back to demo insights:", err);
        return NextResponse.json(buildDemoInsights());
      }
    },
    {
      requestId,
      traceparent: request.headers.get("traceparent"),
      attributes: { "http.route": "/api/listening/insights" },
    }
  );

  applyRateLimitHeaders(response.headers, rl);
  attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
  return response;
}
