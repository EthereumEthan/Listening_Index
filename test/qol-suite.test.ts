import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyTimeOfDay,
  formatRelativeTime,
  computePeriodDelta,
  computeBucketAverage,
  findPeakBucket,
  annotateStreamLog,
  classifySessionShape,
  detectAlbumRun,
  extractArtistFlow,
  computeStreakLeaderboard,
  findOnThisDayEntries,
  parseSearchSyntax,
  fuzzyScore,
  computeObsessionScore,
  aggregateContinents,
  inspectStreamAnomalies,
  findDiscoveriesAndFading,
  CHANGELOG_ENTRIES,
} from "../src/lib/qol-utils";
import {
  detectHistoryFormat,
  parseExternalHistoryText,
  buildImportDryRunSummary,
} from "../src/lib/history-importers";
import { buildListeningReceiptSvg } from "../src/lib/export-utils";
import type {
  ActivityBucket,
  OverviewData,
  SessionRecord,
  StreamLogItem,
  TrackSummary,
} from "../src/lib/types";

test("qol-utils: time-of-day and relative time formatting", () => {
  assert.equal(classifyTimeOfDay("2026-12-01T02:00:00Z", "UTC"), "late-night");
  assert.equal(classifyTimeOfDay("2026-12-01T09:00:00Z", "UTC"), "morning");
  assert.equal(classifyTimeOfDay("2026-12-01T14:00:00Z", "UTC"), "afternoon");
  assert.equal(classifyTimeOfDay("2026-12-01T20:00:00Z", "UTC"), "evening");

  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(formatRelativeTime("2026-12-10T11:59:58Z", now), "Just now");
  assert.equal(formatRelativeTime("2026-12-10T11:55:00Z", now), "5m ago");
  assert.equal(formatRelativeTime("2026-12-10T09:00:00Z", now), "3h ago");
  assert.equal(formatRelativeTime("2026-12-08T12:00:00Z", now), "2d ago");
});

test("qol-utils: period deltas, bucket average, and peak detection", () => {
  const up = computePeriodDelta("Plays", 150, 100);
  assert.equal(up.direction, "up");
  assert.equal(up.formatted, "+50%");

  const fresh = computePeriodDelta("Plays", 20, 0);
  assert.equal(fresh.formatted, "New");

  const buckets: ActivityBucket[] = [
    { startTime: "2026-12-01T00:00:00Z", endTime: "2026-12-02T00:00:00Z", date: "2026-12-01", count: 10 },
    { startTime: "2026-12-02T00:00:00Z", endTime: "2026-12-03T00:00:00Z", date: "2026-12-02", count: 30 },
    { startTime: "2026-12-03T00:00:00Z", endTime: "2026-12-04T00:00:00Z", date: "2026-12-03", count: 20 },
  ];
  assert.equal(computeBucketAverage(buckets), 20);
  assert.deepEqual(findPeakBucket(buckets), { index: 1, bucket: buckets[1] });
  assert.equal(findPeakBucket([]), null);
});

test("qol-utils: stream log repeat grouping and anomaly inspection", () => {
  const entries: StreamLogItem[] = [
    { id: "1", playedAt: "2026-12-01T12:10:00Z", title: "A", artist: "Art 1", album: "Alb", durationMs: 200000, albumImageUrl: "https://x" },
    { id: "2", playedAt: "2026-12-01T12:05:00Z", title: "A", artist: "Art 1", album: "Alb", durationMs: 200000, albumImageUrl: "https://x" },
    { id: "3", playedAt: "2026-12-01T12:00:00Z", title: "B", artist: "Art 2", album: "Alb", durationMs: 0, albumImageUrl: null },
    { id: "4", playedAt: "2026-12-01T12:00:00Z", title: "B", artist: "Art 2", album: "Alb", durationMs: 180000, albumImageUrl: null },
  ];
  const grouped = annotateStreamLog(entries);
  assert.equal(grouped[0].repeatCount, 2);
  assert.equal(grouped[0].isFirstSeenArtist, false);
  assert.equal(grouped[1].repeatCount, 2);

  const report = inspectStreamAnomalies(entries);
  assert.equal(report.totalChecked, 4);
  assert.equal(report.zeroMsCount, 1);
  assert.equal(report.duplicateCount, 1);
  assert.equal(report.missingArtCount, 2);
});

test("qol-utils: session shape, album run, and artist flow", () => {
  const session: SessionRecord = {
    id: "s1",
    startedAt: "2026-12-01T10:00:00Z",
    endedAt: "2026-12-01T10:40:00Z",
    runtimeMs: 40 * 60_000,
    trackCount: 4,
    uniqueArtistsCount: 1,
    isOpen: false,
    analysis: {
      firstPlaysCount: 0,
      totalTracks: 4,
      topTrack: { title: "1", count: 1 },
      topAlbum: { title: "Kind of Blue", count: 4, artist: "Miles" },
      topArtist: { name: "Miles", count: 4 },
    },
    tracks: [
      { id: "t1", playId: "p1", playedAt: "2026-12-01T10:00:00Z", title: "1", artist: "Miles", album: "Kind of Blue", durationMs: 600000, swatchColor: "#76FF49" },
      { id: "t2", playId: "p2", playedAt: "2026-12-01T10:10:00Z", title: "2", artist: "Miles", album: "Kind of Blue", durationMs: 600000, swatchColor: "#76FF49" },
      { id: "t3", playId: "p3", playedAt: "2026-12-01T10:20:00Z", title: "3", artist: "Miles", album: "Kind of Blue", durationMs: 600000, swatchColor: "#76FF49" },
      { id: "t4", playId: "p4", playedAt: "2026-12-01T10:30:00Z", title: "4", artist: "Miles", album: "Kind of Blue", durationMs: 600000, swatchColor: "#76FF49" },
    ],
  };
  assert.equal(classifySessionShape(session), "Deep dive");
  assert.deepEqual(detectAlbumRun(session), { album: "Kind of Blue", artist: "Miles", length: 4 });
  assert.deepEqual(extractArtistFlow(session), ["Miles"]);
});

test("qol-utils: streak leaderboard with grace day & On This Day", () => {
  const map = new Map<string, number>([
    ["2025-12-10", 12],
    ["2026-12-01", 4],
    ["2026-12-02", 5],
    ["2026-12-04", 3], // 1 missed day (2026-12-03)
  ]);
  const strict = computeStreakLeaderboard(map, 0, 5);
  assert.equal(strict[0].length, 2);

  const lenient = computeStreakLeaderboard(map, 1, 5);
  assert.equal(lenient[0].length, 3);

  const otd = findOnThisDayEntries(map, "2026-12-10");
  assert.deepEqual(otd, [{ year: "2025", date: "2025-12-10", count: 12 }]);
});

test("qol-utils: search syntax, fuzzy score, obsession score, continents, discoveries", () => {
  const parsed = parseSearchSyntax('artist:"Frank Ocean" album:Blonde year:2016 plays:>=10 ivy');
  assert.equal(parsed.artist, "Frank Ocean");
  assert.equal(parsed.album, "Blonde");
  assert.equal(parsed.year, "2016");
  assert.equal(parsed.minPlays, 10);
  assert.equal(parsed.freeText, "ivy");

  assert.ok(fuzzyScore("rhead", "Radiohead") > 0);
  assert.equal(fuzzyScore("zzz", "Radiohead"), 0);

  assert.equal(computeObsessionScore(45, 10).label, "Binge");
  assert.equal(computeObsessionScore(12, 10).label, "Timeless");

  const regions = aggregateContinents([
    { code: "USA", listens: 60 },
    { code: "JPN", listens: 40 },
  ]);
  assert.equal(regions[0].region, "North America");
  assert.equal(regions[0].sharePct, 60);

  const tracks: TrackSummary[] = [
    { id: "1", rank: "01", name: "New Song", artist: "A", album: "X", plays: 10, duration: "3:00", drift: "NEW", swatchColor: "#76FF49" },
    { id: "2", rank: "02", name: "Old Song", artist: "B", album: "Y", plays: 5, duration: "3:00", drift: "-2", swatchColor: "#76FF49" },
  ];
  const { discoveries, fading } = findDiscoveriesAndFading(tracks);
  assert.equal(discoveries.length, 1);
  assert.equal(fading.length, 1);
  assert.ok(CHANGELOG_ENTRIES.length >= 4);
});

test("history-importers: Last.fm CSV, ListenBrainz JSONL, and dry-run summary", () => {
  const csv = "uts,artist,album,track\n1700000000,Radiohead,In Rainbows,Nude\n1700000000,Radiohead,In Rainbows,Nude\n";
  assert.equal(detectHistoryFormat("scrobbles.csv", csv), "lastfm-csv");
  const parsedCsv = parseExternalHistoryText("scrobbles.csv", csv);
  assert.equal(parsedCsv.plays.length, 2);
  const summary = buildImportDryRunSummary(parsedCsv.format, parsedCsv.plays);
  assert.equal(summary.validRows, 1);
  assert.equal(summary.skippedDuplicates, 1);

  const lb = JSON.stringify({ listened_at: 1700000000, track_metadata: { artist_name: "Portishead", track_name: "Roads", release_name: "Dummy" } });
  assert.equal(detectHistoryFormat("lb.jsonl", lb), "listenbrainz-json");
  const parsedLb = parseExternalHistoryText("lb.jsonl", lb);
  assert.equal(parsedLb.plays.length, 1);
  assert.equal(parsedLb.plays[0].master_metadata_track_name, "Roads");
});

test("export-utils: buildListeningReceiptSvg produces valid themed SVG", () => {
  const overview: OverviewData = {
    range: "1w",
    granularity: "day",
    logStartDate: "2026-01-01",
    metrics: ["120m", "30", "12", "4"],
    rawMetrics: { totalMs: 7200000, trackCount: 30, artistCount: 12, elapsedDays: 4 },
    topTracks: [
      { id: "1", rank: "01", name: "Nude", artist: "Radiohead", album: "In Rainbows", plays: 8, duration: "4:15", drift: "·", swatchColor: "#C9A96E" },
    ],
    topArtists: [],
    topAlbums: [],
    activityCadence: [],
  };
  const { svg, width, height } = buildListeningReceiptSvg({
    title: "Listening Index",
    ownerName: "Ethan",
    rangeLabel: "Last 7 days",
    overview,
    themeId: "atelier",
    accentColor: "#C9A96E",
  });
  assert.ok(svg.startsWith("<?xml"));
  assert.ok(svg.includes("Listening Index"));
  assert.ok(svg.includes("Nude"));
  assert.equal(width, 440);
  assert.ok(height > 300);
});
