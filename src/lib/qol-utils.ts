import type { ActivityBucket, SessionRecord, StreamLogItem, TrackSummary } from "./types";

export type TimeOfDayBucket = "late-night" | "morning" | "afternoon" | "evening";

export function classifyTimeOfDay(isoDate: string, timeZone = "UTC"): TimeOfDayBucket {
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return "evening";
    const hourStr = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hour12: false,
      timeZone,
    }).format(d);
    const hour = Number(hourStr) % 24;
    if (hour < 5 || hour >= 23) return "late-night";
    if (hour < 12) return "morning";
    if (hour < 18) return "afternoon";
    return "evening";
  } catch {
    return "evening";
  }
}

export function formatRelativeTime(isoDate: string, nowMs = Date.now()): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.round((nowMs - ts) / 1000);
  if (diffSec < 60) return diffSec <= 5 ? "Just now" : `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.round(diffDay / 30);
  if (diffMo < 12) return `${diffMo}mo ago`;
  return `${Math.round(diffMo / 12)}y ago`;
}

export interface PeriodDelta {
  label: string;
  current: number;
  previous: number;
  pctChange: number | null;
  formatted: string;
  direction: "up" | "down" | "flat";
}

export function computePeriodDelta(label: string, current: number, previous: number): PeriodDelta {
  if (previous <= 0) {
    return {
      label,
      current,
      previous,
      pctChange: null,
      formatted: current > 0 ? "New" : "0%",
      direction: current > 0 ? "up" : "flat",
    };
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  return {
    label,
    current,
    previous,
    pctChange: pct,
    formatted: `${pct > 0 ? "+" : ""}${pct}%`,
    direction: pct > 0 ? "up" : pct < 0 ? "down" : "flat",
  };
}

export function computeBucketAverage(buckets: ActivityBucket[]): number {
  if (!buckets.length) return 0;
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  return total / buckets.length;
}

export function findPeakBucket(buckets: ActivityBucket[]): { index: number; bucket: ActivityBucket } | null {
  if (!buckets.length) return null;
  let bestIdx = 0;
  for (let i = 1; i < buckets.length; i++) {
    if (buckets[i].count > buckets[bestIdx].count) bestIdx = i;
  }
  return buckets[bestIdx].count > 0 ? { index: bestIdx, bucket: buckets[bestIdx] } : null;
}

export interface RepeatGroupedEntry<T extends StreamLogItem> {
  entry: T;
  repeatCount: number;
  isFirstSeenArtist: boolean;
  isFirstSeenTrack: boolean;
}

export function annotateStreamLog<T extends StreamLogItem>(entries: T[]): RepeatGroupedEntry<T>[] {
  const seenArtists = new Set<string>();
  const seenTracks = new Set<string>();
  // Walk chronologically oldest -> newest to mark first recorded plays in loaded slice.
  const firstTrackIds = new Set<string>();
  const firstArtistKeys = new Set<string>();
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const tKey = `${e.title.toLowerCase()}::${e.artist.toLowerCase()}`;
    const aKey = e.artist.toLowerCase();
    if (!seenTracks.has(tKey)) {
      seenTracks.add(tKey);
      firstTrackIds.add(e.id);
    }
    if (!seenArtists.has(aKey)) {
      seenArtists.add(aKey);
      firstArtistKeys.add(e.id);
    }
  }

  const out: RepeatGroupedEntry<T>[] = [];
  for (let i = 0; i < entries.length; i++) {
    const cur = entries[i];
    const curKey = `${cur.title.toLowerCase()}::${cur.artist.toLowerCase()}`;
    const prev = out[out.length - 1];
    if (
      prev &&
      `${prev.entry.title.toLowerCase()}::${prev.entry.artist.toLowerCase()}` === curKey &&
      !cur.sessionGap
    ) {
      prev.repeatCount += 1;
      continue;
    }
    out.push({
      entry: cur,
      repeatCount: 1,
      isFirstSeenArtist: firstArtistKeys.has(cur.id),
      isFirstSeenTrack: firstTrackIds.has(cur.id),
    });
  }
  return out;
}

export type SessionShapeLabel = "Deep dive" | "Binge" | "Sampler" | "Loop" | "Focused" | "Quick listen";

export function classifySessionShape(session: SessionRecord): SessionShapeLabel {
  const minutes = session.runtimeMs / 60_000;
  const counts = new Map<string, number>();
  let topTrackCount = 0;
  for (const t of session.tracks) {
    const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    if (next > topTrackCount) topTrackCount = next;
  }
  if (session.trackCount >= 3 && topTrackCount >= Math.max(3, Math.floor(session.trackCount * 0.45))) {
    return "Loop";
  }
  if (minutes >= 150) return "Binge";
  if (session.trackCount >= 4 && session.uniqueArtistsCount === 1) return "Deep dive";
  if (session.trackCount >= 8 && session.uniqueArtistsCount >= Math.ceil(session.trackCount * 0.75)) {
    return "Sampler";
  }
  if (minutes < 20) return "Quick listen";
  return "Focused";
}

export function detectAlbumRun(session: SessionRecord): { album: string; artist: string; length: number } | null {
  let best: { album: string; artist: string; length: number } | null = null;
  let runAlbum = "";
  let runArtist = "";
  let runLen = 0;
  for (const t of session.tracks) {
    const a = (t.album || "").trim();
    if (!a) {
      runAlbum = "";
      runLen = 0;
      continue;
    }
    if (a.toLowerCase() === runAlbum.toLowerCase()) {
      runLen += 1;
    } else {
      runAlbum = a;
      runArtist = t.artist;
      runLen = 1;
    }
    if (runLen >= 4 && (!best || runLen > best.length)) {
      best = { album: runAlbum, artist: runArtist, length: runLen };
    }
  }
  return best;
}

export function extractArtistFlow(session: SessionRecord, maxSteps = 6): string[] {
  const flow: string[] = [];
  for (const t of session.tracks) {
    const artist = t.artist.split(",")[0]?.trim() || t.artist;
    if (!artist) continue;
    if (flow[flow.length - 1] !== artist) flow.push(artist);
    if (flow.length >= maxSteps) break;
  }
  return flow;
}

export interface StreakEntry {
  length: number;
  start: string;
  end: string;
}

export function computeStreakLeaderboard(dayCounts: Map<string, number>, graceDaysPerMonth = 0, limit = 5): StreakEntry[] {
  const activeDates = Array.from(dayCounts.entries())
    .filter(([, count]) => count > 0)
    .map(([date]) => date)
    .sort();
  if (!activeDates.length) return [];

  const streaks: StreakEntry[] = [];
  let start = activeDates[0];
  let end = activeDates[0];
  let length = 1;
  let graceUsedInMonth = new Map<string, number>();

  for (let i = 1; i < activeDates.length; i++) {
    const prev = Date.parse(`${activeDates[i - 1]}T00:00:00Z`);
    const cur = Date.parse(`${activeDates[i]}T00:00:00Z`);
    const gapDays = Math.round((cur - prev) / 86_400_000);
    const monthKey = activeDates[i].slice(0, 7);
    const used = graceUsedInMonth.get(monthKey) ?? 0;

    if (gapDays === 1) {
      end = activeDates[i];
      length += 1;
    } else if (graceDaysPerMonth > 0 && gapDays === 2 && used < graceDaysPerMonth) {
      graceUsedInMonth.set(monthKey, used + 1);
      end = activeDates[i];
      length += 1;
    } else {
      streaks.push({ length, start, end });
      start = activeDates[i];
      end = activeDates[i];
      length = 1;
      graceUsedInMonth = new Map<string, number>();
    }
  }
  streaks.push({ length, start, end });
  return streaks.sort((a, b) => b.length - a.length).slice(0, limit);
}

export function findOnThisDayEntries(dayCounts: Map<string, number>, todayIso: string): Array<{ year: string; date: string; count: number }> {
  const mmdd = todayIso.slice(5, 10);
  const thisYear = todayIso.slice(0, 4);
  const hits: Array<{ year: string; date: string; count: number }> = [];
  for (const [date, count] of dayCounts.entries()) {
    if (count > 0 && date.slice(5, 10) === mmdd && date.slice(0, 4) !== thisYear) {
      hits.push({ year: date.slice(0, 4), date, count });
    }
  }
  return hits.sort((a, b) => b.year.localeCompare(a.year));
}

export interface ParsedSearchQuery {
  freeText: string;
  artist?: string;
  album?: string;
  year?: string;
  minPlays?: number;
}

export function parseSearchSyntax(raw: string): ParsedSearchQuery {
  const result: ParsedSearchQuery = { freeText: "" };
  const tokens = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const rest: string[] = [];
  for (const tok of tokens) {
    const clean = tok.replace(/^"|"$/g, "");
    const m = clean.match(/^([a-z]+):(.*)$/i);
    if (!m) {
      rest.push(clean);
      continue;
    }
    const key = m[1].toLowerCase();
    const val = m[2].trim().replace(/^"|"$/g, "");
    if (!val) continue;
    if (key === "artist") result.artist = val;
    else if (key === "album") result.album = val;
    else if (key === "year") result.year = val;
    else if (key === "plays") {
      const n = Number(val.replace(/^[>=]+/, ""));
      if (Number.isFinite(n) && n >= 0) result.minPlays = n;
    } else {
      rest.push(clean);
    }
  }
  result.freeText = rest.join(" ");
  return result;
}

export function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  const t = target.toLowerCase();
  if (!q) return 1;
  if (t.includes(q)) return 100 - (t.indexOf(q) / Math.max(t.length, 1)) * 20;
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      streak++;
      score += 5 + streak * 2;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : 0;
}

export function computeObsessionScore(peakBucketPlays: number, avgBucketPlays: number): {
  ratio: number;
  label: "Timeless" | "Steady" | "Spike" | "Binge";
} {
  if (avgBucketPlays <= 0) return { ratio: 1, label: "Steady" };
  const ratio = Math.round((peakBucketPlays / avgBucketPlays) * 10) / 10;
  if (ratio >= 4) return { ratio, label: "Binge" };
  if (ratio >= 2.2) return { ratio, label: "Spike" };
  if (ratio >= 1.4) return { ratio, label: "Steady" };
  return { ratio, label: "Timeless" };
}

const ISO3_REGION_MAP: Record<string, string> = {
  USA: "North America", CAN: "North America", MEX: "North America",
  BRA: "South America", ARG: "South America", COL: "South America", CHL: "South America", PER: "South America",
  GBR: "Europe", DEU: "Europe", FRA: "Europe", ESP: "Europe", ITA: "Europe", NLD: "Europe",
  SWE: "Europe", NOR: "Europe", DNK: "Europe", FIN: "Europe", POL: "Europe", BEL: "Europe",
  CHE: "Europe", AUT: "Europe", PRT: "Europe", IRL: "Europe", CZE: "Europe", HUN: "Europe",
  GRC: "Europe", ROU: "Europe", UKR: "Europe", RUS: "Europe", TUR: "Europe", ISL: "Europe",
  JPN: "Asia", KOR: "Asia", CHN: "Asia", TWN: "Asia", HKG: "Asia", SGP: "Asia",
  IND: "Asia", IDN: "Asia", PHL: "Asia", THA: "Asia", VNM: "Asia", MYS: "Asia", ISR: "Asia", ARE: "Asia",
  AUS: "Oceania", NZL: "Oceania",
  ZAF: "Africa", NGA: "Africa", EGY: "Africa", KEN: "Africa", MAR: "Africa",
};

export function aggregateContinents(countries: Array<{ code: string; listens: number }>): Array<{ region: string; listens: number; sharePct: number }> {
  const totals = new Map<string, number>();
  let grandTotal = 0;
  for (const c of countries) {
    const region = ISO3_REGION_MAP[c.code] ?? "Other";
    totals.set(region, (totals.get(region) ?? 0) + c.listens);
    grandTotal += c.listens;
  }
  return Array.from(totals.entries())
    .map(([region, listens]) => ({
      region,
      listens,
      sharePct: grandTotal > 0 ? Math.round((listens / grandTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.listens - a.listens);
}

export interface DataAnomalyReport {
  totalChecked: number;
  zeroMsCount: number;
  duplicateCount: number;
  missingArtCount: number;
  duplicateIds: string[];
  zeroMsIds: string[];
}

export function inspectStreamAnomalies(entries: StreamLogItem[]): DataAnomalyReport {
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  const zeroMsIds: string[] = [];
  let missingArtCount = 0;

  for (const e of entries) {
    if (!e.durationMs || e.durationMs <= 0) zeroMsIds.push(e.id);
    if (!e.albumImageUrl) missingArtCount += 1;
    const key = `${e.playedAt}::${e.title.toLowerCase()}::${e.artist.toLowerCase()}`;
    if (seen.has(key)) duplicateIds.push(e.id);
    else seen.add(key);
  }

  return {
    totalChecked: entries.length,
    zeroMsCount: zeroMsIds.length,
    duplicateCount: duplicateIds.length,
    missingArtCount,
    duplicateIds,
    zeroMsIds,
  };
}

export function findDiscoveriesAndFading(tracks: TrackSummary[]): {
  discoveries: TrackSummary[];
  fading: TrackSummary[];
} {
  const discoveries = tracks.filter((t) => t.drift === "NEW").slice(0, 5);
  const fading = tracks.filter((t) => t.drift === "-2" || t.drift === "-1").slice(0, 5);
  return { discoveries, fading };
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  notes: string[];
  mode?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: "2.4",
    date: "2026-12",
    title: "QOL suite & command palette",
    notes: [
      "Command palette (Ctrl/Cmd + K), keyboard tab switching (1–7), and shortcuts modal (?).",
      "Stream log live filter, density toggle, relative timestamps, and repeat grouping.",
      "Session shapes, album-run detector, gap threshold slider, and local notes.",
      "Calendar streak leaderboard, grace-day toggle, On This Day, and colorblind-safe ramps.",
      "Wrapped deck, 2× PNG receipt export, soundscape mixer, OLED mode, and PWA manifest.",
    ],
    mode: 0,
  },
  {
    version: "2.3",
    date: "2026-12",
    title: "Quiet-luxury navigation & sliding indicator",
    notes: [
      "Compact dual frosted capsules on lo-fi themes and open editorial rail on studio themes.",
      "GPU-accelerated sliding active tab indicator and rock-solid metric ledger strip.",
    ],
    mode: 0,
  },
  {
    version: "2.2",
    date: "2026-12",
    title: "Atelier noir & Rainy high-rise atmosphere",
    notes: [
      "Obsidian & champagne-gold Atelier noir theme and misty skyline Rainy high-rise canvas.",
      "Header live radio player backed by Radio Browser API.",
    ],
    mode: 6,
  },
  {
    version: "2.1",
    date: "2026-12",
    title: "Global Atlas & Taste Neighbors",
    notes: [
      "Anonymized dot-matrix listening map, co-listening graph, and taste neighbors explorer.",
    ],
    mode: 6,
  },
];
