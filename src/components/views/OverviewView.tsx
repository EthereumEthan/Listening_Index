"use client";

import React, { useState } from "react";
import { TrackSummary, ArtistSummary, AlbumSummary, RangeKey, ActivityDay } from "@/lib/types";
import type { CadenceGranularity } from "@/lib/range";
import type { ProfileKind, ProfileTarget } from "@/lib/search-types";
import { Artwork } from "../Artwork";
import { ActivityChart, type ActivityBucketSelectHandler } from "./ActivityChart";
import { INDEX_INTRO_DELAY_MS, introDelayStyle, trackRowIntroDelay } from "@/lib/choreography";
import { DEFAULT_QOL_PREFS, useQolPrefs } from "@/lib/qol-prefs";
import { computePeriodDelta, findDiscoveriesAndFading, type PeriodDelta } from "@/lib/qol-utils";

export interface OverviewViewProps {
  granularity: CadenceGranularity;
  rangeKey?: RangeKey | null;
  rangeLabel?: string;
  topTracks: TrackSummary[];
  topArtists: ArtistSummary[];
  topAlbums: AlbumSummary[];
  activityCadence?: ActivityDay[];
  isLoading?: boolean;
  onOpenProfile?: (target: ProfileTarget) => void;
  onSelectBucket?: ActivityBucketSelectHandler;
}

type TrackSortKey = "plays" | "title" | "drift";
type IndexSortKey = "plays" | "title";
type SortDir = "asc" | "desc";

const LIST_LIMITS: ReadonlyArray<10 | 25 | 50> = [10, 25, 50];
const KIND_LABEL: Record<ProfileKind, string> = { track: "Track", artist: "Artist", album: "Album" };

function parseDriftScore(drift: TrackSummary["drift"]): number {
  if (drift === "NEW") return 100;
  if (drift === "·") return 0;
  const parsed = Number.parseInt(drift, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function useSafeOverviewState() {
  try {
    const [prefs, updatePrefs] = useQolPrefs();
    const [trackSort, setTrackSort] = useState<TrackSortKey>("plays");
    const [trackSortDir, setTrackSortDir] = useState<SortDir>("desc");
    const [artistSort, setArtistSort] = useState<IndexSortKey>("plays");
    const [artistSortDir, setArtistSortDir] = useState<SortDir>("desc");
    const [albumSort, setAlbumSort] = useState<IndexSortKey>("plays");
    const [albumSortDir, setAlbumSortDir] = useState<SortDir>("desc");
    return {
      prefs,
      updatePrefs,
      trackSort,
      setTrackSort,
      trackSortDir,
      setTrackSortDir,
      artistSort,
      setArtistSort,
      artistSortDir,
      setArtistSortDir,
      albumSort,
      setAlbumSort,
      albumSortDir,
      setAlbumSortDir,
    };
  } catch {
    // Allow direct function invocation in unit tests outside a React dispatcher.
    const noop = () => {};
    return {
      prefs: DEFAULT_QOL_PREFS,
      updatePrefs: noop,
      trackSort: "plays" as TrackSortKey,
      setTrackSort: noop,
      trackSortDir: "desc" as SortDir,
      setTrackSortDir: noop,
      artistSort: "plays" as IndexSortKey,
      setArtistSort: noop,
      artistSortDir: "desc" as SortDir,
      setArtistSortDir: noop,
      albumSort: "plays" as IndexSortKey,
      setAlbumSort: noop,
      albumSortDir: "desc" as SortDir,
      setAlbumSortDir: noop,
    };
  }
}

function deltaBadgeClass(direction: PeriodDelta["direction"]): string {
  if (direction === "up") return "border-music-accent/50 text-music-accent bg-[#111110]";
  if (direction === "down") return "border-[#2A2622] text-[#A89A8E] bg-[#0E0D0C]";
  return "border-[#1C1C1A] text-[#6A6A64] bg-[#0A0A09]";
}

// Inline names stay spans so the parent's truncation still applies; the row's own click
// handler is skipped so a name opens its own profile.
function profileLinkProps(
  kind: ProfileKind,
  key: string,
  name: string,
  onOpenProfile?: (target: ProfileTarget) => void
) {
  const open = (event: { stopPropagation(): void }) => {
    event.stopPropagation();
    onOpenProfile?.({ kind, key });
  };
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": `Open ${KIND_LABEL[kind]} profile for ${name}`,
    onClick: open,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open(event);
      }
    },
  };
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  granularity,
  rangeKey = null,
  rangeLabel,
  topTracks,
  topArtists,
  topAlbums,
  activityCadence = [],
  isLoading = false,
  onOpenProfile,
  onSelectBucket,
}) => {
  const {
    prefs,
    updatePrefs,
    trackSort,
    setTrackSort,
    trackSortDir,
    setTrackSortDir,
    artistSort,
    setArtistSort,
    artistSortDir,
    setArtistSortDir,
    albumSort,
    setAlbumSort,
    albumSortDir,
    setAlbumSortDir,
  } = useSafeOverviewState();

  const listLimit = prefs.overviewListLimit;
  const comparePrevious = prefs.comparePreviousPeriod;

  const toggleTrackSort = (key: TrackSortKey) => {
    if (trackSort === key) {
      setTrackSortDir(trackSortDir === "desc" ? "asc" : "desc");
    } else {
      setTrackSort(key);
      setTrackSortDir(key === "title" ? "asc" : "desc");
    }
  };

  const toggleArtistSort = (key: IndexSortKey) => {
    if (artistSort === key) {
      setArtistSortDir(artistSortDir === "desc" ? "asc" : "desc");
    } else {
      setArtistSort(key);
      setArtistSortDir(key === "title" ? "asc" : "desc");
    }
  };

  const toggleAlbumSort = (key: IndexSortKey) => {
    if (albumSort === key) {
      setAlbumSortDir(albumSortDir === "desc" ? "asc" : "desc");
    } else {
      setAlbumSort(key);
      setAlbumSortDir(key === "title" ? "asc" : "desc");
    }
  };

  const sortedTracks = [...topTracks].sort((a, b) => {
    const sign = trackSortDir === "asc" ? 1 : -1;
    if (trackSort === "title") return sign * a.name.localeCompare(b.name);
    if (trackSort === "drift") {
      const diff = parseDriftScore(a.drift) - parseDriftScore(b.drift);
      return diff !== 0 ? sign * diff : b.plays - a.plays;
    }
    return sign * (a.plays - b.plays);
  });

  const sortedArtists = [...topArtists].sort((a, b) => {
    const sign = artistSortDir === "asc" ? 1 : -1;
    if (artistSort === "title") return sign * a.name.localeCompare(b.name);
    return sign * (a.count - b.count);
  });

  const sortedAlbums = [...topAlbums].sort((a, b) => {
    const sign = albumSortDir === "asc" ? 1 : -1;
    if (albumSort === "title") return sign * a.name.localeCompare(b.name);
    return sign * (a.count - b.count);
  });

  const displayTracks = sortedTracks.slice(0, listLimit);
  const isTracksSkeleton = isLoading && topTracks.length === 0;
  const isArtistsSkeleton = isLoading && topArtists.length === 0;
  const isAlbumsSkeleton = isLoading && topAlbums.length === 0;

  const trackPlaceholderCount = Math.max(0, Math.min(10, listLimit) - displayTracks.length);
  const artistPlaceholderCount = Math.max(0, 5 - sortedArtists.length);
  const albumPlaceholderCount = Math.max(0, 5 - sortedAlbums.length);

  // QOL #11 & #12: Half-vs-half period comparison from loaded activity buckets.
  const hasComparison = activityCadence.length >= 2;
  const splitIdx = Math.floor(activityCadence.length / 2);
  const earlierBuckets = hasComparison ? activityCadence.slice(0, splitIdx) : [];
  const recentBuckets = hasComparison ? activityCadence.slice(splitIdx) : [];
  const earlierTotal = earlierBuckets.reduce((sum, b) => sum + b.count, 0);
  const recentTotal = recentBuckets.reduce((sum, b) => sum + b.count, 0);
  const earlierPeak = earlierBuckets.reduce((max, b) => Math.max(max, b.count), 0);
  const recentPeak = recentBuckets.reduce((max, b) => Math.max(max, b.count), 0);
  const earlierActive = earlierBuckets.filter((b) => b.count > 0).length;
  const recentActive = recentBuckets.filter((b) => b.count > 0).length;
  const earlierAvg = earlierBuckets.length ? Math.round((earlierTotal / earlierBuckets.length) * 10) / 10 : 0;
  const recentAvg = recentBuckets.length ? Math.round((recentTotal / recentBuckets.length) * 10) / 10 : 0;
  const periodDeltas = hasComparison
    ? [
        computePeriodDelta("Volume", recentTotal, earlierTotal),
        computePeriodDelta("Peak", recentPeak, earlierPeak),
        computePeriodDelta("Active", recentActive, earlierActive),
      ]
    : [];
  const compareMax = Math.max(recentTotal, earlierTotal, 1);

  // QOL #17: Unique vs repeat ratio micro-strip from loaded top tracks & artists.
  const totalListedPlays = topTracks.reduce((sum, t) => sum + t.plays, 0);
  const uniqueTrackCount = topTracks.length;
  const repeatTrackPlays = Math.max(0, totalListedPlays - uniqueTrackCount);
  const uniqueSharePct = totalListedPlays > 0 ? Math.round((uniqueTrackCount / totalListedPlays) * 100) : 0;
  const repeatSharePct = totalListedPlays > 0 ? 100 - uniqueSharePct : 0;
  const uniqueArtistCount = new Set(topTracks.map((t) => t.artist.toLowerCase())).size || topArtists.length;

  // QOL #18 & #19: Discoveries & Fading favorites cards.
  const { discoveries, fading } = findDiscoveriesAndFading(topTracks);
  const showHighlightCards = !isTracksSkeleton && (discoveries.length > 0 || fading.length > 0);
  const hasSummaryRow = hasComparison || totalListedPlays > 0;

  return (
    <div className="mt-4 md:mt-6 space-y-4">
      {/* QOL #11, #12, #17: Compact Overview Summary Strip */}
      {hasSummaryRow && (
        <div className="flex flex-col gap-2.5 px-2.5 py-2 border border-[#1C1C1A] bg-[#0A0A09]/70 rounded-[var(--theme-radius)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Period delta pills */}
            <div className="flex flex-wrap items-center gap-1.5 select-none">
              <span className="font-mono text-[10.5px] text-[#5A5A55]">
                Period trend
              </span>
              {periodDeltas.length > 0 ? (
                periodDeltas.map((delta) => (
                  <span
                    key={delta.label}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--theme-radius)] border font-mono text-[10.5px] tabular-nums ${deltaBadgeClass(delta.direction)}`}
                    title={`${delta.label}: recent half ${delta.current.toLocaleString()} vs earlier half ${delta.previous.toLocaleString()}`}
                  >
                    <span className="text-[#6A6A64]">{delta.label}</span>
                    <span>
                      {delta.direction === "up" ? "↑" : delta.direction === "down" ? "↓" : "·"}{" "}
                      {delta.formatted}
                    </span>
                  </span>
                ))
              ) : (
                <span className="font-mono text-[10.5px] text-[#4A4A46]">
                  Snapshot loaded
                </span>
              )}
            </div>

            {/* Compare previous period toggle */}
            {hasComparison && (
              <button
                type="button"
                aria-pressed={comparePrevious}
                onClick={() => updatePrefs({ comparePreviousPeriod: !comparePrevious })}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--theme-radius)] border font-mono text-[10.5px] cursor-pointer motion-hover select-none ${
                  comparePrevious
                    ? "border-music-accent/60 text-music-accent bg-[#111110]"
                    : "border-[#1C1C1A] text-[#6A6A64] hover:text-[#EDEDE8] bg-[#0A0A09]"
                }`}
                title="Compare recent half of the active range against the earlier half"
              >
                <span
                  aria-hidden="true"
                  className={`w-2.5 border-t border-dashed ${
                    comparePrevious ? "border-music-accent" : "border-[#5A5A55]"
                  }`}
                />
                Compare prev
              </button>
            )}
          </div>

          {/* Inline previous-period baseline comparison */}
          {hasComparison && comparePrevious && (
            <div className="pt-2 border-t border-[#191917] flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#6A6A64] tabular-nums">
                <span>
                  Recent half: <strong className="font-normal text-[#EDEDE8]">{recentTotal.toLocaleString()}</strong> plays (avg {recentAvg}/bucket)
                </span>
                <span>
                  Earlier half: <strong className="font-normal text-[#8A8A83]">{earlierTotal.toLocaleString()}</strong> plays (avg {earlierAvg}/bucket)
                </span>
              </div>
              <div className="relative h-2 w-full bg-[#141413] overflow-hidden rounded-[var(--theme-radius)]" aria-hidden="true">
                <div
                  className="absolute inset-y-0 left-0 bg-music-accent/75 origin-left"
                  style={{ transform: `scaleX(${Math.max(0.02, recentTotal / compareMax)})` }}
                />
                <div
                  className="absolute inset-y-0 left-0 border-r border-dashed border-[#EDEDE8]/70 bg-[#5A5A55]/25 origin-left"
                  style={{ transform: `scaleX(${Math.max(0.02, earlierTotal / compareMax)})` }}
                />
              </div>
            </div>
          )}

          {/* Unique vs repeat ratio micro-strip */}
          {totalListedPlays > 0 && (
            <div className="pt-1.5 border-t border-[#191917] flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#6A6A64] tabular-nums">
                <span>
                  Unique vs repeat: {uniqueTrackCount} tracks ({uniqueSharePct}%) · {repeatTrackPlays.toLocaleString()} repeats ({repeatSharePct}%)
                </span>
                <span>
                  {uniqueArtistCount} {uniqueArtistCount === 1 ? "artist" : "artists"} in list
                </span>
              </div>
              <div
                className="flex h-[3px] w-full overflow-hidden rounded-[var(--theme-radius)] bg-[#141413]"
                role="img"
                aria-label={`Unique tracks ${uniqueSharePct}%, repeat plays ${repeatSharePct}%`}
              >
                <div
                  className="h-full bg-music-accent"
                  style={{ flexGrow: Math.max(1, uniqueSharePct) }}
                />
                <div
                  className="h-full bg-[#2E2E2A]"
                  style={{ flexGrow: Math.max(0, repeatSharePct) }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 md:gap-[26px]">
        {/* Left Column: Top Tracks (1.5fr) */}
        <div className="min-w-0" data-cipher-section>
          <div className="flex flex-wrap justify-between items-center gap-2 mb-2 select-none">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[12px] text-[#5A5A55]">
                Top tracks
              </span>
              {/* QOL #20: Expandable top list length */}
              <div
                role="group"
                aria-label="Top tracks limit"
                className="inline-flex items-center rounded-[var(--theme-radius)] border border-[#1C1C1A] bg-[#0A0A09] p-[1px]"
              >
                {LIST_LIMITS.map((limit) => {
                  const active = listLimit === limit;
                  return (
                    <button
                      key={limit}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updatePrefs({ overviewListLimit: limit })}
                      className={`px-1.5 py-0.5 font-mono text-[10px] leading-tight rounded-[var(--theme-radius)] cursor-pointer motion-hover tabular-nums ${
                        active
                          ? "bg-[#1C1C1A] text-music-accent"
                          : "text-[#6A6A64] hover:text-[#EDEDE8]"
                      }`}
                    >
                      {limit}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* QOL #16: Interactive sort selector */}
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#5A5A55]">
              {(
                [
                  { key: "title", label: "Title" },
                  { key: "drift", label: "Drift" },
                  { key: "plays", label: "Plays" },
                ] as const
              ).map(({ key, label }) => {
                const active = trackSort === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTrackSort(key)}
                    className={`cursor-pointer motion-hover hover:text-[#EDEDE8] ${
                      active ? "text-music-accent" : "text-[#5A5A55]"
                    }`}
                  >
                    {label}
                    {active ? (trackSortDir === "desc" ? " ↓" : " ↑") : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col" role="list">
            {isTracksSkeleton ? (
              Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className={`flex items-center gap-3 px-1 h-[54px] md:h-[55px] animate-pulse ${idx === 9 ? "border-b-0" : "border-b border-[#191917]"
                    }`}
                >
                  <span className="font-mono text-[12px] text-[#2E2E2A] w-[18px] flex-none">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <span className="font-mono text-[11.5px] w-[22px] flex-none text-center text-[#2E2E2A]">
                    ·
                  </span>
                  <div className="w-[38px] h-[38px] rounded bg-[#141413] flex-none" />
                  <div className="min-w-0 flex-1 pl-1 space-y-1.5">
                    <div className="h-3.5 bg-[#191917] rounded w-36 max-w-[70%]" />
                    <div className="h-2.5 bg-[#141413] rounded w-24 max-w-[50%]" />
                  </div>
                  <div className="h-3 bg-[#141413] rounded w-8 flex-none" />
                </div>
              ))
            ) : (
              <>
                {displayTracks.map((track, idx) => {
                  const isLast = idx === displayTracks.length - 1 && displayTracks.length >= Math.min(10, listLimit);
                  const isNew = track.drift === "NEW";
                  const isNeutral = track.drift === "·";

                  return (
                    <div
                      key={track.id}
                      role="listitem"
                      data-profile-kind="track"
                      onClick={() => onOpenProfile?.({ kind: "track", key: track.id })}
                      className={`group flex items-center gap-3 px-1 h-[54px] md:h-[55px] cursor-pointer motion-hover hover:bg-[#111110] ${isLast ? "border-b-0" : "border-b border-[#191917]"
                        } intro-row`}
                      style={introDelayStyle(trackRowIntroDelay(idx))}
                    >
                      {/* Rank Index */}
                      <span className="font-mono text-[12px] text-[#4A4A46] w-[18px] flex-none tabular-nums select-none">
                        {track.rank}
                      </span>

                      {/* 2-Character Rank Drift Indicator */}
                      <span
                        className={`font-mono text-[11.5px] w-[22px] flex-none text-center tabular-nums select-none ${isNew
                            ? "text-music-accent font-medium"
                            : isNeutral
                              ? "text-[#4A4A46]"
                              : "text-[#8A8A83]"
                          }`}
                        title={`Rank drift: ${track.drift}`}
                      >
                        {isNew ? "New" : track.drift}
                      </span>

                      {/* 38px Square Real Album Art with Color Swatch Fallback */}
                      <Artwork
                        src={track.albumImageUrl}
                        alt={track.album || track.name}
                        size={38}
                        swatchColor={track.swatchColor}
                      />

                      {/* Stacked Track Title & Metadata */}
                      <div className="min-w-0 flex-1 pl-1">
                        <span
                          {...profileLinkProps("track", track.id, track.name, onOpenProfile)}
                          className="block font-sans text-[14px] tracking-[-0.01em] text-[#EDEDE8] truncate group-hover:text-music-accent motion-hover leading-snug select-none focus-visible:outline-music-accent"
                        >
                          {track.name}
                        </span>
                        <div className="font-mono text-[12.5px] text-[#6A6A64] truncate leading-tight mt-0.5 select-none">
                          {track.artistKey ? (
                            <span
                              {...profileLinkProps("artist", track.artistKey, track.artist, onOpenProfile)}
                              className="hover:text-[#EDEDE8] hover:underline hover:decoration-dotted text-inherit focus-visible:outline-music-accent"
                            >
                              {track.artist}
                            </span>
                          ) : (
                            <span>{track.artist}</span>
                          )}
                          {" • "}
                          {track.albumKey ? (
                            <span
                              {...profileLinkProps("album", track.albumKey, track.album, onOpenProfile)}
                              className="hover:text-[#EDEDE8] hover:underline hover:decoration-dotted text-inherit focus-visible:outline-music-accent"
                            >
                              {track.album}
                            </span>
                          ) : (
                            <span>{track.album}</span>
                          )}
                          {" • "}
                          <span>{track.duration}</span>
                        </div>
                      </div>

                      {/* Play Count */}
                      <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums select-all">
                        {track.plays.toLocaleString()}
                      </span>
                    </div>
                  );
                })}
                {Array.from({ length: trackPlaceholderCount }).map((_, idx) => (
                  <div
                    key={`track-ph-${idx}`}
                    className={`h-[54px] md:h-[55px] ${idx === trackPlaceholderCount - 1
                        ? "border-b-0"
                        : "border-b border-[#191917]"
                      }`}
                    aria-hidden="true"
                  />
                ))}
                {listLimit > 10 && topTracks.length > 0 && topTracks.length < listLimit && (
                  <div className="pt-1.5 px-1 font-mono text-[10.5px] text-[#5A5A55] tabular-nums select-none">
                    Showing {displayTracks.length} of {topTracks.length} loaded tracks
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right Column: Artist Index, Album Index, Activity Tracker (1fr) */}
        <div className="flex flex-col gap-4 md:gap-0 md:justify-between h-full min-w-0">
          {/* Artist index (top 5) */}
          <div data-cipher-section>
            <div className="flex justify-between items-baseline mb-2 select-none">
              <span className="font-mono text-[12px] text-[#5A5A55]">
                Artist index
              </span>
              <div className="flex items-center gap-2 font-mono text-[10.5px] text-[#5A5A55]">
                <button
                  type="button"
                  aria-pressed={artistSort === "title"}
                  onClick={() => toggleArtistSort("title")}
                  className={`cursor-pointer motion-hover hover:text-[#EDEDE8] ${artistSort === "title" ? "text-music-accent" : "text-[#5A5A55]"}`}
                >
                  Name{artistSort === "title" ? (artistSortDir === "desc" ? " ↓" : " ↑") : ""}
                </button>
                <button
                  type="button"
                  aria-pressed={artistSort === "plays"}
                  onClick={() => toggleArtistSort("plays")}
                  className={`cursor-pointer motion-hover hover:text-[#EDEDE8] ${artistSort === "plays" ? "text-music-accent" : "text-[#5A5A55]"}`}
                >
                  Plays{artistSort === "plays" ? (artistSortDir === "desc" ? " ↓" : " ↑") : ""}
                </button>
              </div>
            </div>
            <div
              className={`flex flex-col ${isArtistsSkeleton ? "" : "intro-fade"}`}
              style={introDelayStyle(INDEX_INTRO_DELAY_MS)}
              role="list"
            >
              {isArtistsSkeleton ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`flex items-baseline gap-2.5 py-2 px-1 animate-pulse ${idx === 4 ? "border-b-0" : "border-b border-[#191917]"
                      }`}
                  >
                    <span className="font-mono text-[12px] text-[#2E2E2A] w-[18px] flex-none tabular-nums select-none">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="h-3 bg-[#191917] rounded w-28 flex-1" />
                    <div className="h-3 bg-[#141413] rounded w-6 flex-none" />
                  </div>
                ))
              ) : (
                <>
                  {sortedArtists.map((artist, idx) => {
                    const isLast = idx === sortedArtists.length - 1 && sortedArtists.length >= 5;
                    const artistKey = artist.key ?? artist.id;
                    return (
                      <div
                        key={artist.name}
                        role="listitem"
                        data-profile-kind={artistKey ? "artist" : undefined}
                        onClick={artistKey ? () => onOpenProfile?.({ kind: "artist", key: artistKey }) : undefined}
                        className={`group flex items-baseline gap-2.5 py-2 px-1 motion-hover ${artistKey ? "cursor-pointer hover:bg-[#111110]" : ""} ${isLast ? "border-b-0" : "border-b border-[#191917]"
                          }`}
                      >
                        <span className="font-mono text-[12px] text-[#4A4A46] w-[18px] flex-none tabular-nums select-none">
                          {artist.rank}
                        </span>
                        <span
                          {...(artistKey ? profileLinkProps("artist", artistKey, artist.name, onOpenProfile) : {})}
                          className="font-sans text-[13px] text-[#EDEDE8] flex-1 truncate group-hover:text-music-accent motion-hover focus-visible:outline-music-accent"
                        >
                          {artist.name}
                        </span>
                        <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums select-all">
                          {artist.count.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                  {Array.from({ length: artistPlaceholderCount }).map((_, idx) => (
                    <div
                      key={`artist-ph-${idx}`}
                      className={`h-[35px] ${idx === artistPlaceholderCount - 1
                          ? "border-b-0"
                          : "border-b border-[#191917]"
                        }`}
                      aria-hidden="true"
                    />
                  ))}
                </>
              )}
            </div>
          </div>

          {/* Album index (top 5) */}
          <div data-cipher-section>
            <div className="flex justify-between items-baseline mb-2 select-none">
              <span className="font-mono text-[12px] text-[#5A5A55]">
                Album index
              </span>
              <div className="flex items-center gap-2 font-mono text-[10.5px] text-[#5A5A55]">
                <button
                  type="button"
                  aria-pressed={albumSort === "title"}
                  onClick={() => toggleAlbumSort("title")}
                  className={`cursor-pointer motion-hover hover:text-[#EDEDE8] ${albumSort === "title" ? "text-music-accent" : "text-[#5A5A55]"}`}
                >
                  Title{albumSort === "title" ? (albumSortDir === "desc" ? " ↓" : " ↑") : ""}
                </button>
                <button
                  type="button"
                  aria-pressed={albumSort === "plays"}
                  onClick={() => toggleAlbumSort("plays")}
                  className={`cursor-pointer motion-hover hover:text-[#EDEDE8] ${albumSort === "plays" ? "text-music-accent" : "text-[#5A5A55]"}`}
                >
                  Plays{albumSort === "plays" ? (albumSortDir === "desc" ? " ↓" : " ↑") : ""}
                </button>
              </div>
            </div>
            <div
              className={`flex flex-col ${isAlbumsSkeleton ? "" : "intro-fade"}`}
              style={introDelayStyle(INDEX_INTRO_DELAY_MS)}
              role="list"
            >
              {isAlbumsSkeleton ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`flex items-baseline gap-2.5 py-2 px-1 animate-pulse ${idx === 4 ? "border-b-0" : "border-b border-[#191917]"
                      }`}
                  >
                    <span className="font-mono text-[12px] text-[#2E2E2A] w-[18px] flex-none tabular-nums select-none">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="h-3 bg-[#191917] rounded w-32 flex-1" />
                    <div className="h-3 bg-[#141413] rounded w-6 flex-none" />
                  </div>
                ))
              ) : (
                <>
                  {sortedAlbums.map((album, idx) => {
                    const isLast = idx === sortedAlbums.length - 1 && sortedAlbums.length >= 5;
                    const albumKey = album.key ?? album.id;
                    const albumArtistKey = album.artistKey ?? album.artistId;
                    return (
                      <div
                        key={album.name}
                        role="listitem"
                        data-profile-kind={albumKey ? "album" : undefined}
                        onClick={albumKey ? () => onOpenProfile?.({ kind: "album", key: albumKey }) : undefined}
                        className={`group flex items-baseline gap-2.5 py-2 px-1 motion-hover ${albumKey ? "cursor-pointer hover:bg-[#111110]" : ""} ${isLast ? "border-b-0" : "border-b border-[#191917]"
                          }`}
                      >
                        <span className="font-mono text-[12px] text-[#4A4A46] w-[18px] flex-none tabular-nums select-none">
                          {album.rank}
                        </span>
                        <div className="flex-1 min-w-0 flex items-baseline gap-2 overflow-hidden">
                          <span
                            {...(albumKey ? profileLinkProps("album", albumKey, album.name, onOpenProfile) : {})}
                            className="font-sans text-[13px] text-[#EDEDE8] truncate group-hover:text-music-accent motion-hover focus-visible:outline-music-accent"
                          >
                            {album.name}
                          </span>
                          <span
                            {...(albumArtistKey ? profileLinkProps("artist", albumArtistKey, album.artist, onOpenProfile) : {})}
                            className={`font-mono text-[12px] text-[#6A6A64] truncate focus-visible:outline-music-accent ${albumArtistKey ? "hover:text-[#EDEDE8] hover:underline hover:decoration-dotted" : ""}`}
                          >
                            {album.artist}
                          </span>
                        </div>
                        <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums select-all">
                          {album.count.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                  {Array.from({ length: albumPlaceholderCount }).map((_, idx) => (
                    <div
                      key={`album-ph-${idx}`}
                      className={`h-[35px] ${idx === albumPlaceholderCount - 1
                          ? "border-b-0"
                          : "border-b border-[#191917]"
                        }`}
                      aria-hidden="true"
                    />
                  ))}
                </>
              )}
            </div>
          </div>

          {/* Activity Tracker */}
          <ActivityChart
            granularity={granularity}
            rangeKey={rangeKey}
            rangeLabel={rangeLabel}
            activityCadence={activityCadence}
            isLoading={isLoading}
            onSelectBucket={onSelectBucket}
          />
        </div>
      </div>

      {/* QOL #18 & #19: Top new discoveries & Fading favorites cards */}
      {showHighlightCards && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {/* Top new discoveries card */}
          <div className="border border-[#1C1C1A] bg-[#0A0A09]/60 rounded-[var(--theme-radius)] p-3">
            <div className="flex items-center justify-between mb-2 select-none">
              <span className="font-mono text-[11.5px] text-[#EDEDE8]">
                Top new discoveries
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[var(--theme-radius)] border border-music-accent/40 text-music-accent tabular-nums">
                {discoveries.length} new
              </span>
            </div>
            {discoveries.length === 0 ? (
              <div className="py-3 font-mono text-[11px] text-[#5A5A55]">
                No new entries in this range
              </div>
            ) : (
              <div className="flex flex-col">
                {discoveries.map((track, idx) => (
                  <button
                    key={track.id}
                    type="button"
                    disabled={!onOpenProfile}
                    onClick={() => onOpenProfile?.({ kind: "track", key: track.id })}
                    className={`w-full text-left flex items-center gap-2.5 py-1.5 px-1 motion-hover ${
                      onOpenProfile ? "cursor-pointer hover:bg-[#111110]" : "cursor-default"
                    } ${idx === discoveries.length - 1 ? "border-b-0" : "border-b border-[#191917]"}`}
                  >
                    <Artwork
                      src={track.albumImageUrl}
                      alt={track.album || track.name}
                      size={26}
                      swatchColor={track.swatchColor}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-sans text-[12.5px] text-[#EDEDE8] truncate leading-tight">
                        {track.name}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#6A6A64] truncate">
                        {track.artist}
                      </div>
                    </div>
                    <span className="font-mono text-[10.5px] text-music-accent tabular-nums flex-none">
                      {track.plays.toLocaleString()} plays
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Fading favorites card */}
          <div className="border border-[#1C1C1A] bg-[#0A0A09]/60 rounded-[var(--theme-radius)] p-3">
            <div className="flex items-center justify-between mb-2 select-none">
              <span className="font-mono text-[11.5px] text-[#EDEDE8]">
                Fading favorites
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[var(--theme-radius)] border border-[#2A2622] text-[#A89A8E] tabular-nums">
                {fading.length} slipping
              </span>
            </div>
            {fading.length === 0 ? (
              <div className="py-3 font-mono text-[11px] text-[#5A5A55]">
                No slipping tracks in this range
              </div>
            ) : (
              <div className="flex flex-col">
                {fading.map((track, idx) => (
                  <button
                    key={track.id}
                    type="button"
                    disabled={!onOpenProfile}
                    onClick={() => onOpenProfile?.({ kind: "track", key: track.id })}
                    className={`w-full text-left flex items-center gap-2.5 py-1.5 px-1 motion-hover ${
                      onOpenProfile ? "cursor-pointer hover:bg-[#111110]" : "cursor-default"
                    } ${idx === fading.length - 1 ? "border-b-0" : "border-b border-[#191917]"}`}
                  >
                    <Artwork
                      src={track.albumImageUrl}
                      alt={track.album || track.name}
                      size={26}
                      swatchColor={track.swatchColor}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-sans text-[12.5px] text-[#EDEDE8] truncate leading-tight">
                        {track.name}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#6A6A64] truncate">
                        {track.artist}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] px-1 py-0.5 rounded-[var(--theme-radius)] border border-[#2A2622] text-[#A89A8E] tabular-nums flex-none">
                      {track.drift}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#8A8A83] tabular-nums flex-none">
                      {track.plays.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
