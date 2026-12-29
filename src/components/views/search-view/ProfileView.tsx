"use client";

import React, { useMemo, useState } from "react";
import { Activity, ExternalLink, Flame, Maximize2, Sparkles } from "lucide-react";
import type { ProfileData, ProfileKind, ProfileTarget } from "@/lib/search-types";
import { formatHHmmTz, formatDayGroupTz, formatLogStartDate } from "@/lib/db/queries/helpers";
import { formatDurationMs } from "@/lib/format-utils";
import { artistShare, buildShareSegments, formatShare, segmentIdForTrack } from "@/lib/profile-stats";
import { formatRangeLabel, parseRangeParam } from "@/lib/range";
import { computeBucketAverage, computeObsessionScore, findPeakBucket } from "@/lib/qol-utils";
import { ProfileBox, PROFILE_ROW_HEIGHT_CLASS, type ProfileRowSize } from "./ProfileBox";
import { ProfileChart } from "./ProfileChart";
import { ProfileHeader } from "./ProfileHeader";
import { ProportionShareBar, SegmentedShareBar } from "./ShareBar";
import { Artwork, ArtworkLightbox } from "../../Artwork";
import { ActivityChart, type ActivityBucketSelectHandler } from "../ActivityChart";

function CompletionRing({
  completed,
  total,
  label,
}: {
  completed: number;
  total: number;
  label: string;
}) {
  const safeTotal = Math.max(total, 1);
  const ratio = Math.max(0, Math.min(1, completed / safeTotal));
  const pct = Math.round(ratio * 100);
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div
      className="inline-flex items-center gap-2 border border-[#22221D] bg-[#111110]/70 px-2.5 py-1.5"
      title={`${completed.toLocaleString()} of ${total.toLocaleString()} tracks heard (${pct}%)`}
    >
      <svg width={34} height={34} viewBox="0 0 36 36" className="flex-none -rotate-90" aria-hidden="true">
        <circle data-ring-track cx={18} cy={18} r={radius} fill="none" stroke="#22221D" strokeWidth={3} />
        <circle
          cx={18}
          cy={18}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={3}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="butt"
          className="text-music-accent transition-all duration-300"
        />
      </svg>
      <div className="flex flex-col leading-tight">
        <span className="font-mono text-[10px] text-[#5A5A55]">{label}</span>
        <span className="font-mono text-[12px] text-[#EDEDE8] tabular-nums">
          {completed.toLocaleString()}/{total.toLocaleString()} · {pct}%
        </span>
      </div>
    </div>
  );
}

export interface ProfileViewProps {
  data: ProfileData | null;
  status: "loading" | "ready" | "not_found" | "error";
  visitorTimezone: string;
  onOpenProfile: (target: ProfileTarget) => void;
  pendingKind?: ProfileKind;
  rankFormat?: "rank" | "percentile";
  onToggleRankFormat?: () => void;
  onSelectBucket?: ActivityBucketSelectHandler;
}

// Desktop row budgets per profile kind so both columns match height:
// Artist (tall): 10 = 5 + 1 heading row + 4
// Album (compact): 10 = 10
// Track (compact): 11 = 5 + 1 heading row + 5
const ARTIST_RECENT_ROWS = 10;
const ARTIST_TOP_TRACKS_ROWS = 5;
const ARTIST_TOP_ALBUMS_ROWS = 4;

const ALBUM_RECENT_ROWS = 10;
const ALBUM_TOP_TRACKS_ROWS = 10;
const TRACK_RECENT_ROWS = 11;
const TRACK_ALBUM_TRACKS_ROWS = 5;
const TRACK_RELATED_ROWS = 5;

const RECENT_ROWS_BY_KIND: Record<ProfileKind, number> = {
  artist: ARTIST_RECENT_ROWS,
  album: ALBUM_RECENT_ROWS,
  track: TRACK_RECENT_ROWS,
};

const RANKED_MOBILE_LIMIT = 4;

export const ProfileView: React.FC<ProfileViewProps> = ({
  data,
  status,
  visitorTimezone,
  onOpenProfile,
  pendingKind = "track",
  rankFormat,
  onToggleRankFormat,
  onSelectBucket,
}) => {
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [showLoyaltyCurve, setShowLoyaltyCurve] = useState(false);
  const [coverLightboxOpen, setCoverLightboxOpen] = useState(false);
  const profileIdentity = data ? JSON.stringify([data.kind, data.key, data.range]) : null;
  const [previousProfileIdentity, setPreviousProfileIdentity] = useState(profileIdentity);
  if (profileIdentity !== previousProfileIdentity) {
    setPreviousProfileIdentity(profileIdentity);
    setActiveSegmentId(null);
    setCoverLightboxOpen(false);
  }

  const isAlbum = data?.kind === "album";
  const isArtist = data?.kind === "artist";
  const rankedTracks = isArtist || isAlbum ? data.topTracks : undefined;
  const plays = data?.plays ?? 0;
  const segments = useMemo(() => buildShareSegments(rankedTracks ?? [], plays), [rankedTracks, plays]);

  const cadenceForMetrics = useMemo(() => {
    if (!data) return [];
    return data.monthlyCadence && data.monthlyCadence.length > 0
      ? data.monthlyCadence
      : data.activityCadence;
  }, [data]);

  const peakBucketInfo = useMemo(() => findPeakBucket(cadenceForMetrics), [cadenceForMetrics]);
  const avgBucketPlays = useMemo(() => computeBucketAverage(cadenceForMetrics), [cadenceForMetrics]);
  const obsessionScore = useMemo(() => {
    if (!peakBucketInfo || avgBucketPlays <= 0) return null;
    return computeObsessionScore(peakBucketInfo.bucket.count, avgBucketPlays);
  }, [peakBucketInfo, avgBucketPlays]);

  const loyaltySummary = useMemo(() => {
    if (!cadenceForMetrics.length) return null;
    const counts = cadenceForMetrics.map((b) => b.count);
    const activeBuckets = counts.filter((c) => c > 0);
    if (!activeBuckets.length) return null;
    const total = counts.length;
    const activePct = Math.round((activeBuckets.length / total) * 100);
    const meanActive = activeBuckets.reduce((sum, c) => sum + c, 0) / activeBuckets.length;
    const variance =
      counts.reduce((sum, c) => sum + Math.pow(c - avgBucketPlays, 2), 0) / total;
    const stdDev = Math.sqrt(variance);
    const cv = avgBucketPlays > 0 ? stdDev / avgBucketPlays : 0;
    const consistencyScore = Math.max(0, Math.min(100, Math.round(100 - cv * 40)));
    const label =
      consistencyScore >= 70 ? "Steady rotation" : consistencyScore >= 40 ? "Seasonal" : "Bursty spike";
    const maxCount = Math.max(...counts, 1);
    return {
      total,
      activeCount: activeBuckets.length,
      activePct,
      meanActive: Math.round(meanActive * 10) / 10,
      consistencyScore,
      label,
      bars: counts.map((c, idx) => ({
        idx,
        pct: Math.round((c / maxCount) * 100),
        count: c,
        date: cadenceForMetrics[idx]?.date ?? "",
      })),
    };
  }, [cadenceForMetrics, avgBucketPlays]);

  const recentPlaysWithPresentation = useMemo(() => {
    if (!data?.recentPlays) return [];
    let previousDay: string | undefined;
    return data.recentPlays.map((play) => {
      const d = new Date(play.playedAt);
      const day = formatDayGroupTz(d, visitorTimezone);
      const dayGroup = day === previousDay ? undefined : day;
      previousDay = day;
      const timeStr = formatHHmmTz(d, visitorTimezone);
      return { ...play, day, dayGroup, timeStr };
    });
  }, [data?.recentPlays, visitorTimezone]);

  if (status === "not_found" || status === "error") {
    return (
      <div className="mt-4 md:mt-6 select-none">
        <div role="status" className="mt-6 font-mono text-[12px] text-[#5A5A55]">
          {status === "not_found" ? "Not in archive" : "Couldn't load profile"}
        </div>
      </div>
    );
  }

  if (status === "loading" && !data) {
    const skeletonRowSize: ProfileRowSize = pendingKind === "artist" ? "tall" : "compact";
    const skeletonRecentRows = RECENT_ROWS_BY_KIND[pendingKind];
    const loadingScrollKey = `loading-${pendingKind}`;

    return (
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 md:gap-[26px] mt-4 md:mt-6 select-none">
        <div className="min-w-0 md:col-span-full">
          <div className="flex items-center gap-3 md:gap-4">
            <div className="w-[88px] h-[88px] bg-[#141413] animate-pulse flex-none" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3 bg-[#191917] rounded w-16 animate-pulse" />
              <div className="h-6 bg-[#191917] rounded w-48 max-w-[75%] animate-pulse" />
              {pendingKind !== "artist" && (
                <div className="h-3 bg-[#141413] rounded w-32 animate-pulse" />
              )}
            </div>
          </div>
          <div className="mt-3 md:mt-4 border-t border-[#191917] pt-2.5 md:pt-3 min-h-[168px] md:min-h-[80px]">
            <div className="flex flex-wrap md:justify-between gap-x-6 gap-y-2.5">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="flex flex-col gap-1.5 py-0.5">
                  <div className="h-2.5 w-12 bg-[#141413] rounded animate-pulse" />
                  <div className="h-3.5 w-10 bg-[#191917] rounded animate-pulse" />
                </div>
              ))}
            </div>
            <div className="mt-3 h-[18px] w-56 max-w-[75%] bg-[#141413] rounded animate-pulse" />
          </div>
        </div>

        <div className="min-w-0 md:col-span-full">
          <ActivityChart
            granularity="day"
            rangeKey="1m"
            activityCadence={[]}
            isLoading={true}
            label="Plays"
            visitorTimezone={visitorTimezone}
          />
          <div aria-hidden="true" className="mt-1 h-4" />
        </div>

        <div aria-hidden="true" className="min-w-0 md:col-span-full">
          <div className="mb-2 h-[18px] w-24 bg-[#141413] rounded animate-pulse" />
          <div className="h-[10px] w-full bg-[#191917] animate-pulse" />
          <div className="mt-2 flex justify-between gap-2">
            <div className="h-[18px] w-32 bg-[#141413] rounded animate-pulse" />
            <div className="h-[18px] w-16 bg-[#141413] rounded animate-pulse" />
          </div>
        </div>

        <ProfileBox
          heading="Recent plays"
          rows={skeletonRecentRows}
          rowSize={skeletonRowSize}
          itemCount={0}
          scrollKey={`${loadingScrollKey}-recent`}
        >
          {null}
        </ProfileBox>

        {pendingKind === "artist" && (
          <div className="flex min-w-0 flex-col gap-4 md:gap-0">
            <ProfileBox
              heading="Top tracks"
              rightLabel="Plays"
              rows={ARTIST_TOP_TRACKS_ROWS}
              rowSize="tall"
              itemCount={0}
              scrollKey={`${loadingScrollKey}-tracks`}
            >
              {null}
            </ProfileBox>
            <ProfileBox
              heading="Top albums"
              rightLabel="Plays"
              rows={ARTIST_TOP_ALBUMS_ROWS}
              rowSize="tall"
              itemCount={0}
              headingAsRow={true}
              scrollKey={`${loadingScrollKey}-albums`}
            >
              {null}
            </ProfileBox>
          </div>
        )}

        {pendingKind === "album" && (
          <ProfileBox
            heading="Top tracks"
            rightLabel="Plays"
            rows={ALBUM_TOP_TRACKS_ROWS}
            rowSize="compact"
            itemCount={0}
            scrollKey={`${loadingScrollKey}-tracks`}
          >
            {null}
          </ProfileBox>
        )}

        {pendingKind === "track" && (
          <div className="flex min-w-0 flex-col gap-4 md:gap-0">
            <ProfileBox
              heading="From this album"
              rightLabel="Plays"
              rows={TRACK_ALBUM_TRACKS_ROWS}
              rowSize="compact"
              itemCount={0}
              scrollKey={`${loadingScrollKey}-album`}
            >
              {null}
            </ProfileBox>
            <ProfileBox
              heading="Often played with"
              rightLabel="Co-plays"
              rows={TRACK_RELATED_ROWS}
              rowSize="compact"
              itemCount={0}
              headingAsRow={true}
              scrollKey={`${loadingScrollKey}-related`}
            >
              {null}
            </ProfileBox>
          </div>
        )}
      </div>
    );
  }

  if (!data) return null;

  const isTrack = data.kind === "track";
  const albumTracks = data.albumTracks ?? [];
  const relatedTracks = data.relatedTracks ?? [];
  const scrollKey = `${data.kind}-${data.key}-${data.range}`;

  const hours = data.plays > 0 ? data.hourOfDay : undefined;
  const dayOfWeek = data.plays > 0 ? data.dayOfWeek : undefined;

  const parsedRange = parseRangeParam(data.range);
  const chartRangeKey = parsedRange?.kind === "preset" ? parsedRange.key : null;
  const chartRangeLabel = parsedRange ? formatRangeLabel(parsedRange) : undefined;

  const firstListenLabel = data.firstPlayedAt
    ? (() => {
        const d = new Date(data.firstPlayedAt);
        return Number.isNaN(d.getTime()) ? null : formatLogStartDate(d, visitorTimezone);
      })()
    : null;

  const peakLabel = data.stats?.peakDay
    ? `${data.stats.peakDay.date} · ${data.stats.peakDay.plays.toLocaleString()} plays`
    : peakBucketInfo
      ? `${peakBucketInfo.bucket.date || "Peak"} · ${peakBucketInfo.bucket.count.toLocaleString()} plays`
      : null;

  const tracksHeardLifetime = data.stats?.tracksHeardLifetime ?? 0;
  const tracksHeardInRange = data.stats?.tracksHeardInRange ?? 0;
  const showCompletionRing = (isAlbum || isArtist) && tracksHeardLifetime > 0;

  const searchTerms =
    data.kind === "artist"
      ? data.name
      : [data.artistName, data.name].filter(Boolean).join(" ");
  const encodedQuery = encodeURIComponent(searchTerms || data.name);
  const spotifyExternalUrl = /^[a-zA-Z0-9]{22}$/.test(data.key)
    ? `https://open.spotify.com/${data.kind}/${data.key}`
    : `https://open.spotify.com/search/${encodedQuery}`;
  const youtubeMusicUrl = `https://music.youtube.com/search?q=${encodedQuery}`;
  const geniusUrl = `https://genius.com/search?q=${encodedQuery}`;

  const relatedStripItems: Array<{
    key: string;
    kind: ProfileKind;
    label: string;
    meta: string;
    imageUrl?: string | null;
  }> = isTrack
    ? relatedTracks.slice(0, 5).map((t) => ({
        key: t.id,
        kind: "track",
        label: t.name,
        meta: `${t.coPlays.toLocaleString()}×`,
        imageUrl: t.albumImageUrl,
      }))
    : isArtist
      ? (data.moreAlbums && data.moreAlbums.length > 0 ? data.moreAlbums : data.topAlbums)
          .filter((a) => Boolean(a.key))
          .slice(0, 5)
          .map((a) => ({
            key: a.key!,
            kind: "album",
            label: a.name,
            meta: `${a.plays.toLocaleString()} plays`,
            imageUrl: a.imageUrl,
          }))
      : data.topTracks.slice(0, 5).map((t) => ({
          key: t.id,
          kind: "track",
          label: t.name,
          meta: `${t.plays.toLocaleString()} plays`,
          imageUrl: t.albumImageUrl,
        }));

  const relatedStripHeading = isTrack
    ? "Co-played with"
    : isArtist
      ? "Related albums"
      : "Standout tracks";

  const renderTopTrack = (
    track: ProfileData["topTracks"][number],
    idx: number,
    showArtwork: boolean,
    rowSize: ProfileRowSize,
  ) => (
    <button
      key={track.id}
      type="button"
      onClick={() => onOpenProfile({ kind: "track", key: track.id })}
      onMouseEnter={() => setActiveSegmentId(track.id)}
      onMouseLeave={() => setActiveSegmentId(null)}
      className={`group flex items-center gap-3 px-1 ${PROFILE_ROW_HEIGHT_CLASS[rowSize]} w-full text-left cursor-pointer hover:bg-[#111110] focus-ring motion-hover border-b border-[#191917] ${activeSegmentId === track.id ? "bg-[#111110]" : ""}`}
    >
      <span className="font-mono text-[12px] text-[#4A4A46] w-[18px] flex-none tabular-nums select-none">
        {String(idx + 1).padStart(2, "0")}
      </span>
      {showArtwork && (
        <Artwork
          src={track.albumImageUrl}
          alt={track.name}
          size={38}
        />
      )}
      <span className={`font-sans ${rowSize === "compact" ? "text-[13px]" : "text-[14px]"} tracking-[-0.01em] flex-1 truncate group-hover:text-music-accent motion-hover leading-snug ${activeSegmentId === track.id ? "text-music-accent" : "text-[#EDEDE8]"}`}>
        {track.name}
      </span>
      <span className="font-mono text-[12px] text-[#5A5A55] w-[34px] shrink-0 text-right tabular-nums">
        {formatShare(artistShare(track.plays, plays))}
      </span>
      <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums">
        {track.plays.toLocaleString()}
      </span>
    </button>
  );

  const renderAlbumRow = (album: ProfileData["topAlbums"][number], idx: number) => {
    const key = album.key;
    const Row = key ? "button" : "div";
    return (
      <Row
        key={key || album.id || album.name}
        type={key ? "button" : undefined}
        onClick={key ? () => onOpenProfile({ kind: "album", key }) : undefined}
        className={`group flex items-center gap-3 px-1 h-[54px] md:h-[55px] border-b border-[#191917]${
          key ? " w-full text-left cursor-pointer hover:bg-[#111110] focus-ring motion-hover" : ""
        }`}
      >
        <span className="font-mono text-[12px] text-[#4A4A46] w-[18px] flex-none tabular-nums select-none">
          {String(idx + 1).padStart(2, "0")}
        </span>
        <Artwork
          src={album.imageUrl}
          alt={album.name}
          size={38}
        />
        <span className={`font-sans text-[13px] text-[#EDEDE8] flex-1 truncate leading-snug${key ? " group-hover:text-music-accent motion-hover" : ""}`}>
          {album.name}
        </span>
        <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums">
          {album.plays.toLocaleString()}
        </span>
      </Row>
    );
  };

  return (
    <div
      aria-busy={status === "loading" || undefined}
      className={`grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 md:gap-[26px] mt-4 md:mt-6 select-none ${
        status === "loading" ? "opacity-60 pointer-events-none" : ""
      }`}
    >
      <ProfileHeader
        data={data}
        visitorTimezone={visitorTimezone}
        onOpenProfile={onOpenProfile}
        rankFormat={rankFormat}
        onToggleRankFormat={onToggleRankFormat}
      />

      {/* QOL #55–#60 & #88: Profile insights, milestones, loyalty curve, related strip, external links & artwork lightbox */}
      <div className="min-w-0 md:col-span-full flex flex-col gap-2.5 border-t border-[#191917] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* #55 Album / discography completion progress ring */}
          {showCompletionRing && (
            <CompletionRing
              completed={tracksHeardInRange}
              total={tracksHeardLifetime}
              label={isAlbum ? "Album coverage" : "Catalog heard"}
            />
          )}

          {/* #59 Obsession score badge */}
          {obsessionScore && (
            <span
              title={`Peak bucket is ${obsessionScore.ratio}× the average bucket`}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[11.5px] tabular-nums ${
                obsessionScore.label === "Binge" || obsessionScore.label === "Spike"
                  ? "border-music-accent/45 bg-music-accent/10 text-music-accent"
                  : "border-[#22221D] bg-[#111110]/70 text-[#EDEDE8]"
              }`}
            >
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {obsessionScore.label} · {obsessionScore.ratio}×
              </span>
            </span>
          )}

          {/* #56 First-listen / peak-period milestone marker callout badges */}
          {firstListenLabel && (
            <span className="inline-flex items-center gap-1.5 border border-[#22221D] bg-[#111110]/70 px-2.5 py-1 font-mono text-[11.5px] text-[#A0A099]">
              <Sparkles className="w-3.5 h-3.5 text-music-accent/80" aria-hidden="true" />
              <span className="text-[#5A5A55]">First listen</span>
              <span className="text-[#EDEDE8] tabular-nums">{firstListenLabel}</span>
            </span>
          )}
          {peakLabel && (
            <span className="inline-flex items-center gap-1.5 border border-[#22221D] bg-[#111110]/70 px-2.5 py-1 font-mono text-[11.5px] text-[#A0A099]">
              <span className="text-[#5A5A55]">Peak</span>
              <span className="text-[#EDEDE8] tabular-nums">{peakLabel}</span>
            </span>
          )}

          {/* #58 Loyalty curve toggle */}
          {loyaltySummary && (
            <button
              type="button"
              aria-expanded={showLoyaltyCurve}
              onClick={() => setShowLoyaltyCurve((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[11.5px] cursor-pointer motion-hover focus-ring ${
                showLoyaltyCurve
                  ? "border-music-accent/45 bg-music-accent/10 text-music-accent"
                  : "border-[#22221D] bg-[#111110]/70 text-[#8A8A83] hover:text-[#EDEDE8] hover:border-[#34342E]"
              }`}
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Loyalty curve</span>
              <span className="text-[10.5px] tabular-nums opacity-80">
                {loyaltySummary.consistencyScore}%
              </span>
            </button>
          )}

          {/* #88 Artwork lightbox trigger */}
          {data.imageUrl && (
            <button
              type="button"
              onClick={() => setCoverLightboxOpen(true)}
              aria-label={`View full cover art for ${data.name}`}
              className="inline-flex items-center gap-1.5 border border-[#22221D] bg-[#111110]/70 hover:border-music-accent/40 hover:text-music-accent px-2.5 py-1 font-mono text-[11.5px] text-[#8A8A83] cursor-pointer motion-hover focus-ring"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View cover</span>
            </button>
          )}

          {/* #60 External quick links row */}
          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
            <a
              href={spotifyExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 border border-[#22221D] hover:border-music-accent/40 px-2 py-1 font-mono text-[11px] text-[#8A8A83] hover:text-music-accent motion-hover focus-ring"
            >
              <span>Spotify</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            <a
              href={youtubeMusicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 border border-[#22221D] hover:border-music-accent/40 px-2 py-1 font-mono text-[11px] text-[#8A8A83] hover:text-music-accent motion-hover focus-ring"
            >
              <span>YouTube Music</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            <a
              href={geniusUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 border border-[#22221D] hover:border-music-accent/40 px-2 py-1 font-mono text-[11px] text-[#8A8A83] hover:text-music-accent motion-hover focus-ring"
            >
              <span>Genius</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* #58 Loyalty curve expanded consistency summary */}
        {showLoyaltyCurve && loyaltySummary && (
          <div className="border border-[#22221D] bg-[#0E0E0C]/90 px-3 py-2.5 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11.5px]">
              <span className="text-[#EDEDE8]">
                {loyaltySummary.label}{" "}
                <span className="text-[#6A6A64]">
                  · consistency score {loyaltySummary.consistencyScore}/100
                </span>
              </span>
              <span className="text-[#8A8A83] tabular-nums">
                {loyaltySummary.activeCount}/{loyaltySummary.total} active periods ({loyaltySummary.activePct}%) · avg {loyaltySummary.meanActive} plays when active
              </span>
            </div>
            <div
              role="img"
              aria-label={`Loyalty curve showing ${loyaltySummary.activePct}% active periods`}
              className="flex items-end gap-[2px] h-10 w-full pt-1"
            >
              {loyaltySummary.bars.map((bar) => (
                <div
                  key={bar.idx}
                  title={bar.date ? `${bar.date}: ${bar.count} plays` : `${bar.count} plays`}
                  className={`flex-1 min-w-[2px] transition-all duration-200 ${
                    bar.count > 0 ? "bg-music-accent/75 hover:bg-music-accent" : "bg-[#1C1C18]"
                  }`}
                  style={{ height: `${bar.count > 0 ? Math.max(12, bar.pct) : 8}%` }}
                />
              ))}
            </div>
          </div>
        )}

        {/* #57 Co-played / related strip */}
        {relatedStripItems.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <span className="flex-none font-mono text-[11px] text-[#5A5A55]">
              {relatedStripHeading}
            </span>
            {relatedStripItems.map((item) => (
              <button
                key={`${item.kind}:${item.key}`}
                type="button"
                onClick={() => onOpenProfile({ kind: item.kind, key: item.key })}
                className="flex-none inline-flex items-center gap-1.5 border border-[#22221D] bg-[#111110]/70 hover:border-music-accent/45 hover:text-music-accent px-2 py-1 cursor-pointer motion-hover focus-ring max-w-[220px]"
              >
                {item.imageUrl && <Artwork src={item.imageUrl} alt="" size={18} />}
                <span className="font-sans text-[12px] text-[#EDEDE8] truncate">{item.label}</span>
                <span className="font-mono text-[10.5px] text-[#6A6A64] tabular-nums flex-none">
                  {item.meta}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* #88 Fullscreen cover lightbox */}
      <ArtworkLightbox
        isOpen={coverLightboxOpen}
        onClose={() => setCoverLightboxOpen(false)}
        src={data.imageUrl}
        alt={data.name}
        subtitle={[data.artistName, data.albumName].filter(Boolean).join(" · ") || undefined}
      />

      {/* Chart */}
      <div className="min-w-0 md:col-span-full">
        <ProfileChart
          granularity={data.granularity}
          rangeKey={chartRangeKey}
          rangeLabel={chartRangeLabel}
          activityCadence={data.activityCadence}
          monthlyCadence={data.monthlyCadence}
          isLoading={status === "loading"}
          visitorTimezone={visitorTimezone}
          hourOfDay={hours}
          dayOfWeek={dayOfWeek}
          onSelectBucket={onSelectBucket}
        />
      </div>

      {/* Share bars */}
      {isTrack && data.plays > 0 && (
        <div className="min-w-0 md:col-span-full">
          <ProportionShareBar
            heading={`Share of ${data.artistName || "artist"}`}
            part={data.plays}
            total={data.stats?.artistPlays ?? data.trackStats?.artistPlays ?? 0}
          />
        </div>
      )}

      {(isArtist || isAlbum) && data.plays > 0 && (
        <div className="min-w-0 md:col-span-full">
          <SegmentedShareBar
            heading="Share of plays"
            segments={segments}
            total={data.plays}
            activeId={activeSegmentId}
            onActiveChange={setActiveSegmentId}
          />
        </div>
      )}

      {/* Bottom section: zero-plays state or 2-column fixed-height boxes */}
      {data.plays === 0 ? (
        <div className="min-w-0 md:col-span-full">
          <div className="font-mono text-[12px] text-[#5A5A55] py-4 select-none">
            No plays in this range
          </div>
        </div>
      ) : (
        <>
          {/* Left column: recent plays */}
          {isArtist && (
            <ProfileBox
              heading="Recent plays"
              rows={ARTIST_RECENT_ROWS}
              rowSize="tall"
              itemCount={recentPlaysWithPresentation.length}
              scrollKey={scrollKey}
            >
              {recentPlaysWithPresentation.map((play) => {
                const segmentId = segmentIdForTrack(play.trackId, segments);
                const isActive = segmentId !== null && segmentId === activeSegmentId;

                return (
                  <button
                    key={play.id}
                    type="button"
                    aria-label={`Open Track profile for ${play.title}`}
                    onClick={() => onOpenProfile({ kind: "track", key: play.trackId })}
                    onMouseEnter={() => setActiveSegmentId(segmentId)}
                    onMouseLeave={() => setActiveSegmentId(null)}
                    className={`flex w-full items-center gap-3 border-b border-[#191917] px-1 h-[54px] md:h-[55px] text-left cursor-pointer hover:bg-[#111110] focus-ring motion-hover ${isActive ? "bg-[#111110]" : ""}`}
                  >
                    <div className="flex w-[56px] flex-none flex-col justify-center font-mono select-none">
                      {play.dayGroup && (
                        <span className="text-[11px] text-[#5A5A55] leading-tight">
                          {play.dayGroup}
                        </span>
                      )}
                      <span className="text-[12px] text-[#5A5A55] tabular-nums leading-tight">
                        {play.timeStr}
                      </span>
                    </div>
                    <Artwork
                      src={play.albumImageUrl}
                      alt={play.album || play.title}
                      size={38}
                    />
                    <div className="min-w-0 flex-1 pl-1">
                      <span className={`block font-sans text-[14px] tracking-[-0.01em] truncate leading-snug select-none motion-hover ${isActive ? "text-music-accent" : "text-[#EDEDE8]"}`}>
                        {play.title}
                      </span>
                      {play.album && (
                        <span className="block font-mono text-[12.5px] text-[#6A6A64] truncate leading-tight mt-0.5 select-none">
                          {play.album}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </ProfileBox>
          )}

          {isAlbum && (
            <ProfileBox
              heading="Recent plays"
              rows={ALBUM_RECENT_ROWS}
              rowSize="compact"
              itemCount={recentPlaysWithPresentation.length}
              scrollKey={scrollKey}
            >
              {recentPlaysWithPresentation.map((play) => {
                const segmentId = segmentIdForTrack(play.trackId, segments);
                const isActive = segmentId !== null && segmentId === activeSegmentId;
                const hasMsPlayed = play.msPlayed != null && play.msPlayed > 0;

                return (
                  <button
                    key={play.id}
                    type="button"
                    aria-label={`Open Track profile for ${play.title}`}
                    onClick={() => onOpenProfile({ kind: "track", key: play.trackId })}
                    onMouseEnter={() => setActiveSegmentId(segmentId)}
                    onMouseLeave={() => setActiveSegmentId(null)}
                    className={`grid grid-cols-[72px_56px_1fr_auto] items-center h-8 w-full px-1 border-b border-[#191917] text-left cursor-pointer hover:bg-[#111110] focus-ring motion-hover ${isActive ? "bg-[#111110]" : ""}`}
                  >
                    <span className="font-mono text-[12.5px] text-[#5A5A55] select-none">
                      {play.dayGroup ?? null}
                    </span>
                    <span className="font-mono text-[12.5px] text-[#8A8A83] tabular-nums select-none">
                      {play.timeStr}
                    </span>
                    <span className={`min-w-0 font-sans text-[13px] tracking-[-0.01em] truncate leading-snug select-none motion-hover ${isActive ? "text-music-accent" : "text-[#EDEDE8]"}`}>
                      {play.title}
                    </span>
                    <span className="pl-2 font-mono text-[12px] text-[#6A6A64] text-right tabular-nums select-none">
                      {hasMsPlayed ? formatDurationMs(play.msPlayed!) : ""}
                    </span>
                  </button>
                );
              })}
            </ProfileBox>
          )}

          {isTrack && (
            <ProfileBox
              heading="Recent plays"
              rows={TRACK_RECENT_ROWS}
              rowSize="compact"
              itemCount={recentPlaysWithPresentation.length}
              scrollKey={scrollKey}
            >
              {recentPlaysWithPresentation.map((play) => {
                const hasMsPlayed = play.msPlayed != null && play.msPlayed > 0;
                const isPartial = hasMsPlayed && play.durationMs > 0 && play.msPlayed! < play.durationMs * 0.85;
                return (
                  <div
                    key={play.id}
                    className="grid grid-cols-[72px_56px_1fr] items-center h-8 px-1 border-b border-[#191917] font-mono text-[12.5px]"
                  >
                    <span className="text-[#5A5A55]">
                      {play.dayGroup ?? null}
                    </span>
                    <span className="text-[#8A8A83] tabular-nums">{play.timeStr}</span>
                    <span className="text-right tabular-nums text-[#6A6A64]">
                      {hasMsPlayed && (
                        <>
                          {formatDurationMs(play.msPlayed!)}
                          {isPartial && (
                            <span className="ml-1.5 text-[11px] text-[#5A5A55]">Partial</span>
                          )}
                        </>
                      )}
                    </span>
                  </div>
                );
              })}
            </ProfileBox>
          )}

          {/* Right column: Artist */}
          {isArtist && (
            <div className="flex min-w-0 flex-col gap-4 md:gap-0">
              <ProfileBox
                heading="Top tracks"
                rightLabel="Plays"
                rows={ARTIST_TOP_TRACKS_ROWS}
                rowSize="tall"
                itemCount={data.topTracks.length}
                mobileLimit={RANKED_MOBILE_LIMIT}
                scrollKey={scrollKey}
              >
                {data.topTracks.map((track, idx) => renderTopTrack(track, idx, true, "tall"))}
              </ProfileBox>
              <ProfileBox
                heading="Top albums"
                rightLabel="Plays"
                rows={ARTIST_TOP_ALBUMS_ROWS}
                rowSize="tall"
                itemCount={data.topAlbums.length}
                headingAsRow={true}
                mobileLimit={RANKED_MOBILE_LIMIT}
                scrollKey={scrollKey}
              >
                {data.topAlbums.map((album, idx) => renderAlbumRow(album, idx))}
              </ProfileBox>
            </div>
          )}

          {/* Right column: Album */}
          {isAlbum && (
            <ProfileBox
              heading="Top tracks"
              rightLabel="Plays"
              rows={ALBUM_TOP_TRACKS_ROWS}
              rowSize="compact"
              itemCount={data.topTracks.length}
              mobileLimit={RANKED_MOBILE_LIMIT}
              scrollKey={scrollKey}
            >
              {data.topTracks.map((track, idx) => renderTopTrack(track, idx, false, "compact"))}
            </ProfileBox>
          )}

          {/* Right column: Track */}
          {isTrack && (
            <div className="flex min-w-0 flex-col gap-4 md:gap-0">
              <ProfileBox
                heading="From this album"
                rightLabel="Plays"
                rows={TRACK_ALBUM_TRACKS_ROWS}
                rowSize="compact"
                itemCount={albumTracks.length}
                mobileLimit={RANKED_MOBILE_LIMIT}
                scrollKey={scrollKey}
              >
                {albumTracks.map((track, idx) => {
                  const rowClass = "group flex items-center gap-3 px-1 h-8 w-full text-left border-b border-[#191917]";
                  const row = (
                    <>
                      <span className="font-mono text-[12px] text-[#4A4A46] w-[18px] flex-none tabular-nums select-none">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className={`font-sans text-[13px] tracking-[-0.01em] flex-1 truncate leading-snug ${track.isCurrent ? "text-music-accent" : "text-[#EDEDE8] group-hover:text-music-accent motion-hover"}`}>
                        {track.name}
                      </span>
                      <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums">
                        {track.plays.toLocaleString()}
                      </span>
                    </>
                  );

                  return track.isCurrent ? (
                    <div key={track.id} aria-current="true" className={rowClass}>{row}</div>
                  ) : (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => onOpenProfile({ kind: "track", key: track.id })}
                      className={`${rowClass} cursor-pointer hover:bg-[#111110] focus-ring motion-hover`}
                    >
                      {row}
                    </button>
                  );
                })}
              </ProfileBox>
              <ProfileBox
                heading="Often played with"
                rightLabel="Co-plays"
                rows={TRACK_RELATED_ROWS}
                rowSize="compact"
                itemCount={relatedTracks.length}
                headingAsRow={true}
                mobileLimit={RANKED_MOBILE_LIMIT}
                scrollKey={scrollKey}
              >
                {relatedTracks.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onOpenProfile({ kind: "track", key: track.id })}
                    className="group flex items-center gap-2.5 px-1 h-8 w-full text-left cursor-pointer hover:bg-[#111110] focus-ring motion-hover border-b border-[#191917]"
                  >
                    <Artwork
                      src={track.albumImageUrl}
                      alt={track.name}
                      size={24}
                    />
                    <span className="min-w-0 flex-1 truncate leading-snug">
                      <span className="font-sans text-[13px] tracking-[-0.01em] text-[#EDEDE8] group-hover:text-music-accent motion-hover">
                        {track.name}
                      </span>
                      <span className="font-mono text-[12px] text-[#6A6A64]">
                        {` · ${track.artist}`}
                      </span>
                    </span>
                    <span className="font-mono text-[12px] text-[#8A8A83] flex-none tabular-nums">
                      {track.coPlays.toLocaleString()}×
                    </span>
                  </button>
                ))}
              </ProfileBox>
            </div>
          )}
        </>
      )}
    </div>
  );
};
