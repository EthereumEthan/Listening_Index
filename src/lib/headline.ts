import {
  addCalendarDays,
  exactUnitOf,
  getLocalCalendarParts,
  localDateKey,
  normalizeLegacyRange,
  unitBounds,
  weekdayIndex,
  type CadenceGranularity,
  type RangeSelection,
} from "./range";
import type { ActivityBucket, AlbumSummary, ArtistSummary, TrackSummary } from "./types";

// The words and picture for the big statement at the top of Overview:
// "This week sounds like Radiohead."

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
const WEEKDAYS = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
] as const;

const shortDate = (key: string) => {
  const [, month, day] = key.split("-").map(Number);
  return `${MONTHS[month - 1].slice(0, 3)} ${day}`;
};

export interface HeadlinePhrase {
  /** Runs into the artist's name: "This week sounds like". */
  lead: string;
  /** Stands in for the name when nothing was played: "Nothing played" + "in March". */
  quiet: string;
  /** Stands in for the name when the load failed: "Couldn't load" + "March". */
  period: string;
}

export function headlinePhrase(range: RangeSelection, todayKey: string): HeadlinePhrase {
  const sel = normalizeLegacyRange(range, todayKey);
  if (sel.kind === "preset") return { lead: "It always comes back to", quiet: "yet", period: "the full history" };

  const includesToday = sel.from <= todayKey && todayKey <= sel.to;
  const exact = exactUnitOf(sel);
  const [year, month] = sel.from.split("-").map(Number);
  const sameYear = todayKey.startsWith(`${sel.from.slice(0, 4)}-`);

  switch (exact?.unit) {
    case "day": {
      if (includesToday) return { lead: "Today sounds like", quiet: "today", period: "today" };
      if (sel.from === addCalendarDays(todayKey, -1)) {
        return { lead: "Yesterday sounded like", quiet: "yesterday", period: "yesterday" };
      }
      const label = sameYear ? shortDate(sel.from) : `${shortDate(sel.from)}, ${year}`;
      return { lead: `${label} sounded like`, quiet: `on ${label}`, period: label };
    }
    case "week": {
      if (includesToday) return { lead: "This week sounds like", quiet: "this week", period: "this week" };
      const thisWeek = unitBounds(todayKey, "week").from;
      return sel.from === addCalendarDays(thisWeek, -7)
        ? { lead: "Last week sounded like", quiet: "last week", period: "last week" }
        : { lead: "That week sounded like", quiet: "that week", period: "that week" };
    }
    case "month": {
      if (includesToday) return { lead: "This month sounds like", quiet: "this month", period: "this month" };
      const label = sameYear ? MONTHS[month - 1] : `${MONTHS[month - 1]} ${year}`;
      return { lead: `${label} sounded like`, quiet: `in ${label}`, period: label };
    }
    case "year":
      return includesToday
        ? { lead: "This year sounds like", quiet: "this year", period: "this year" }
        : { lead: `${year} sounded like`, quiet: `in ${year}`, period: String(year) };
    default:
      return includesToday
        ? { lead: "These days sound like", quiet: "these days", period: "these days" }
        : { lead: "Those days sounded like", quiet: "in those days", period: "those days" };
  }
}

export interface BusiestMoment {
  label: string;
  value: string;
}

/** The stretch with the most plays, named in the units the chart is drawn in. */
export function busiestMoment(
  buckets: readonly Pick<ActivityBucket, "startTime" | "count">[],
  granularity: CadenceGranularity,
  timeZone: string,
): BusiestMoment | null {
  const totals = new Map<string, number>();
  for (const bucket of buckets) {
    // Six-hour blocks add up to days, which are easier to say out loud.
    const key = granularity === "block6h" ? localDateKey(new Date(bucket.startTime), timeZone) : bucket.startTime;
    totals.set(key, (totals.get(key) ?? 0) + bucket.count);
  }

  let best: string | null = null;
  let most = 0;
  for (const [key, total] of totals) {
    if (total > most) {
      best = key;
      most = total;
    }
  }
  if (best === null) return null;
  if (granularity === "block6h") return { label: "Busiest day", value: WEEKDAYS[weekdayIndex(best)] };

  const start = getLocalCalendarParts(new Date(best), timeZone);
  const dateKey = localDateKey(new Date(best), timeZone);
  switch (granularity) {
    case "hour":
      return { label: "Busiest hour", value: `${start.hour % 12 || 12} ${start.hour < 12 ? "am" : "pm"}` };
    case "day":
      return { label: "Busiest day", value: shortDate(dateKey) };
    case "week":
      return { label: "Busiest week", value: `From ${shortDate(dateKey)}` };
    case "month":
      return { label: "Busiest month", value: MONTHS[start.month - 1] };
    case "year":
      return { label: "Busiest year", value: String(start.year) };
  }
}

/** Spotify's cover addresses carry their size; ask for the 640px one. */
export function largeCoverUrl(url: string): string {
  return url.replace(/(\/image\/ab67616d0000)(?:1e02|4851)(?=[0-9a-f]{24}\b)/i, "$1b273");
}

export interface HeadlineCover {
  src: string;
  /** The size the lists already use, for when the large one fails to load. */
  fallbackSrc: string;
  album: string;
  swatchColor: string;
}

function sameArtist(track: TrackSummary, artist: ArtistSummary): boolean {
  if (artist.id && track.artistId) return artist.id === track.artistId;
  if (artist.key && track.artistKey) return artist.key === track.artistKey;
  return track.artist.trim().toLowerCase() === artist.name.trim().toLowerCase();
}

/** The top artist's own cover when one is loaded, otherwise the top song's. */
export function headlineCover(artist: ArtistSummary | undefined, tracks: readonly TrackSummary[]): HeadlineCover | null {
  const withCover = tracks.filter((track) => track.albumImageUrl);
  const track = (artist && withCover.find((t) => sameArtist(t, artist))) ?? withCover[0];
  if (!track?.albumImageUrl) return null;
  return {
    src: largeCoverUrl(track.albumImageUrl),
    fallbackSrc: track.albumImageUrl,
    album: track.album,
    swatchColor: track.swatchColor,
  };
}

/** One plain sentence under the name. */
export function headlineNote(artist: ArtistSummary | undefined, track: TrackSummary | undefined): string | null {
  if (!track) return null;
  const plays = `${track.plays.toLocaleString("en-US")} ${track.plays === 1 ? "play" : "plays"}`;
  return artist && sameArtist(track, artist)
    ? `${track.name} leads with ${plays}.`
    : `${track.name} by ${track.artist} is the top song, with ${plays}.`;
}

export function topAlbumBy(artist: ArtistSummary | undefined, albums: readonly AlbumSummary[]): AlbumSummary | undefined {
  return (artist && albums.find((album) => album.artist === artist.name)) ?? albums[0];
}

// ── Sizing ──────────────────────────────────────────────────────────────────
// The name is set as large as its column allows. Its width is worked out from
// letter widths, so the server renders the final size and nothing jumps.

/** Splits a name at the space that leaves two lines of the most even length. */
export function balancedLines(text: string): string[] {
  let best: string[] = [text];
  let bestWidth = Infinity;
  for (let i = text.indexOf(" "); i !== -1; i = text.indexOf(" ", i + 1)) {
    const lines = [text.slice(0, i), text.slice(i + 1)];
    const width = Math.max(...lines.map(condensedWidth));
    if (width < bestWidth) {
      best = lines;
      bestWidth = width;
    }
  }
  return best;
}

// Advance widths of Anton capitals in em, for those that differ from 0.49.
const CONDENSED_WIDTHS: Record<string, number> = {
  E: 0.41, F: 0.4, I: 0.23, L: 0.4, M: 0.75, T: 0.4, W: 0.71, Y: 0.45, Z: 0.41, "1": 0.33,
  " ": 0.235, ".": 0.23, ",": 0.24, "'": 0.22, "’": 0.22, "!": 0.23, "-": 0.31, "(": 0.29, ")": 0.29, "/": 0.41,
};

const isWide = (char: string) => /[\u1100-\u11FF\u2E80-\uA4CF\uAC00-\uD7FF\uF900-\uFAFF\uFF00-\uFF60\u{1F300}-\u{1FAFF}]/u.test(char);

/** Width in em of text set in the condensed capitals of the Open sky theme. */
export function condensedWidth(text: string): number {
  let width = 0;
  for (const char of text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase()) {
    width += isWide(char) ? 1 : (CONDENSED_WIDTHS[char] ?? 0.49);
  }
  return width;
}

/**
 * Characters in the longest run that should stay on one line. Wide scripts
 * count double, and past six characters they may break anywhere.
 */
export function longestWord(text: string): number {
  const words = text.split(/[\s-]+/).map((word) => {
    const chars = [...word];
    const wide = chars.filter(isWide).length;
    return wide > 0 ? Math.min(chars.length + wide, 13) : chars.length;
  });
  return Math.max(1, ...words);
}
