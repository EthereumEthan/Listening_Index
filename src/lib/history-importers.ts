export interface NormalizedImportPlay {
  ts: string;
  master_metadata_track_name: string;
  master_metadata_album_artist_name: string;
  master_metadata_album_album_name: string;
  ms_played: number;
  spotify_track_uri: string | null;
}

export interface ImportDryRunSummary {
  format: "spotify" | "lastfm-csv" | "apple-csv" | "listenbrainz-json" | "unknown";
  totalRows: number;
  validRows: number;
  skippedDuplicates: number;
  zeroMsRows: number;
  earliestDate: string | null;
  latestDate: string | null;
  uniqueArtists: number;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && inQuotes && line[i + 1] === '"') {
      cur += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function detectHistoryFormat(filename: string, sampleText: string): ImportDryRunSummary["format"] {
  const lower = filename.toLowerCase();
  const trimmed = sampleText.trim();
  if (lower.endsWith(".csv")) {
    const firstLine = trimmed.split(/\r?\n/)[0]?.toLowerCase() ?? "";
    if (firstLine.includes("uts") || firstLine.includes("artist,album,track")) return "lastfm-csv";
    if (firstLine.includes("apple music") || firstLine.includes("play duration milliseconds")) return "apple-csv";
    return "lastfm-csv";
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    if (trimmed.includes("track_metadata") && trimmed.includes("listened_at")) return "listenbrainz-json";
    if (trimmed.includes("master_metadata_track_name") || trimmed.includes("endTime")) return "spotify";
  }
  if (trimmed.includes('"listened_at"') && trimmed.includes('"track_metadata"')) return "listenbrainz-json";
  return "unknown";
}

export function parseExternalHistoryText(filename: string, text: string): {
  format: ImportDryRunSummary["format"];
  plays: NormalizedImportPlay[];
} {
  const format = detectHistoryFormat(filename, text);
  const plays: NormalizedImportPlay[] = [];

  if (format === "lastfm-csv" || format === "apple-csv") {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return { format, plays };
    const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)));
    const artistCol = idx(["artist name", "artist"]);
    const trackCol = idx(["song name", "track name", "track", "title", "content name"]);
    const albumCol = idx(["album name", "album", "container name"]);
    const dateCol = idx(["uts", "event end timestamp", "date", "played_at", "timestamp"]);
    const msCol = idx(["play duration milliseconds", "ms_played", "duration"]);

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const title = trackCol >= 0 ? cols[trackCol] : "";
      const artist = artistCol >= 0 ? cols[artistCol] : "";
      if (!title || !artist) continue;
      const rawDate = dateCol >= 0 ? cols[dateCol] : "";
      let ts = new Date().toISOString();
      if (/^\d{9,11}$/.test(rawDate)) {
        ts = new Date(Number(rawDate) * 1000).toISOString();
      } else if (rawDate) {
        const parsed = Date.parse(rawDate);
        if (Number.isFinite(parsed)) ts = new Date(parsed).toISOString();
      }
      const ms = msCol >= 0 ? Math.max(0, Number(cols[msCol]) || 180000) : 180000;
      plays.push({
        ts,
        master_metadata_track_name: title,
        master_metadata_album_artist_name: artist,
        master_metadata_album_album_name: albumCol >= 0 ? cols[albumCol] || "" : "",
        ms_played: ms,
        spotify_track_uri: null,
      });
    }
    return { format, plays };
  }

  if (format === "listenbrainz-json") {
    const rows: Array<Record<string, unknown>> = [];
    const trimmed = text.trim();
    if (trimmed.startsWith("[")) {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) rows.push(...arr);
    } else {
      for (const line of trimmed.split(/\r?\n/)) {
        const l = line.trim();
        if (!l) continue;
        try { rows.push(JSON.parse(l)); } catch {}
      }
    }
    for (const row of rows) {
      const meta = (row.track_metadata ?? {}) as Record<string, unknown>;
      const title = typeof meta.track_name === "string" ? meta.track_name : "";
      const artist = typeof meta.artist_name === "string" ? meta.artist_name : "";
      if (!title || !artist) continue;
      const listenedAt = Number(row.listened_at);
      const ts = Number.isFinite(listenedAt)
        ? new Date(listenedAt * 1000).toISOString()
        : new Date().toISOString();
      plays.push({
        ts,
        master_metadata_track_name: title,
        master_metadata_album_artist_name: artist,
        master_metadata_album_album_name: typeof meta.release_name === "string" ? meta.release_name : "",
        ms_played: 180000,
        spotify_track_uri: null,
      });
    }
    return { format, plays };
  }

  return { format, plays };
}

export function buildImportDryRunSummary(
  format: ImportDryRunSummary["format"],
  plays: Array<{ ts?: string; endTime?: string; ms_played?: number; msPlayed?: number; master_metadata_track_name?: string | null; trackName?: string; master_metadata_album_artist_name?: string | null; artistName?: string }>
): ImportDryRunSummary {
  const seen = new Set<string>();
  const artists = new Set<string>();
  let skippedDuplicates = 0;
  let zeroMsRows = 0;
  let earliestDate: string | null = null;
  let latestDate: string | null = null;
  let validRows = 0;

  for (const p of plays) {
    const title = (p.master_metadata_track_name ?? p.trackName ?? "").trim();
    const artist = (p.master_metadata_album_artist_name ?? p.artistName ?? "").trim();
    const ts = p.ts ?? p.endTime ?? "";
    const ms = Number(p.ms_played ?? p.msPlayed ?? 0);
    if (!title || !artist) continue;
    if (ms <= 0) zeroMsRows += 1;
    const key = `${ts}::${title.toLowerCase()}::${artist.toLowerCase()}`;
    if (seen.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    seen.add(key);
    validRows += 1;
    artists.add(artist.toLowerCase());
    if (ts) {
      if (!earliestDate || ts < earliestDate) earliestDate = ts;
      if (!latestDate || ts > latestDate) latestDate = ts;
    }
  }

  return {
    format,
    totalRows: plays.length,
    validRows,
    skippedDuplicates,
    zeroMsRows,
    earliestDate: earliestDate ? earliestDate.slice(0, 10) : null,
    latestDate: latestDate ? latestDate.slice(0, 10) : null,
    uniqueArtists: artists.size,
  };
}
