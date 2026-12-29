"use client";

import React, { useState } from "react";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, RotateCw } from "lucide-react";
import { introDelayStyle } from "@/lib/choreography";
import {
  balancedLines,
  busiestMoment,
  condensedWidth,
  headlineCover,
  headlineNote,
  headlinePhrase,
  longestWord,
  topAlbumBy,
  type HeadlineCover,
} from "@/lib/headline";
import type { CadenceGranularity, RangeSelection } from "@/lib/range";
import type { ProfileTarget } from "@/lib/search-types";
import type { ActivityBucket, AlbumSummary, ArtistSummary, TrackSummary } from "@/lib/types";

// One statement about the open period, set as large as the theme allows, with
// the artist's cover as the thing to look at and a single accent button. The
// markup is the same in every theme; stage.css arranges it per theme, so the
// server's HTML never has to know which theme the visitor saved.

interface StageHeroProps {
  range: RangeSelection;
  todayKey: string;
  timeZone: string;
  granularity: CadenceGranularity;
  topTracks: TrackSummary[];
  topArtists: ArtistSummary[];
  topAlbums: AlbumSummary[];
  activityCadence: ActivityBucket[];
  isLoading?: boolean;
  /** The request for this period failed, which is not the same as a period without plays. */
  hasFailed?: boolean;
  isRetrying?: boolean;
  onRetry?: () => void;
  onOpenRecap: () => void;
  onOpenProfile: (target: ProfileTarget) => void;
}

const count = (value: number) => value.toLocaleString("en-US");

/** The cover in its sleeve with the disc showing at the edge. */
const RecordArt: React.FC<{ cover: HeadlineCover }> = ({ cover }) => {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [cover.src, cover.fallbackSrc].find((url) => !failed.includes(url));

  return (
    <div className="record" style={{ "--record-tint": cover.swatchColor } as React.CSSProperties}>
      <span className="record-disc" />
      <span className="record-sleeve">
        {src && (
          <Image
            key={src}
            src={src}
            alt=""
            width={640}
            height={640}
            unoptimized
            loading="eager"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onError={() => setFailed((prev) => [...prev, src])}
          />
        )}
      </span>
    </div>
  );
};

/** A top song on glass, with its share of the leader's plays along a ruler. */
const SongCard: React.FC<{
  track: TrackSummary;
  place: string;
  share: number;
  onOpen: () => void;
}> = ({ track, place, share, onOpen }) => (
  <button
    type="button"
    className="song-card focus-ring"
    onClick={onOpen}
    style={{ "--share": share.toFixed(3) } as React.CSSProperties}
  >
    <span className="song-card-head">
      <span className="song-card-title">{track.name}</span>
      <span className="song-card-place">{place}</span>
    </span>
    <span className="song-card-body">
      <span>
        <span className="song-card-key">Plays</span>
        {count(track.plays)}
      </span>
      <span className="song-card-length">{track.duration}</span>
      <span>
        <span className="song-card-key">Artist</span>
        <span className="song-card-artist">{track.artist}</span>
      </span>
    </span>
    <span className="song-card-ruler" aria-hidden="true" />
  </button>
);

export const StageHero: React.FC<StageHeroProps> = ({
  range,
  todayKey,
  timeZone,
  granularity,
  topTracks,
  topArtists,
  topAlbums,
  activityCadence,
  isLoading = false,
  hasFailed = false,
  isRetrying = false,
  onRetry,
  onOpenRecap,
  onOpenProfile,
}) => {
  const artist = topArtists[0];
  const phrase = headlinePhrase(range, todayKey);

  if (isLoading && !artist) {
    return (
      <section className="hero" aria-label="Headline" aria-busy="true">
        <div className="hero-inner">
          <div className="hero-title animate-pulse" aria-hidden="true">
            <span className="hero-lead"><span className="hero-bone w-[9em]" /></span>
            <span className="hero-name"><span className="hero-bone w-[4.4em]" /></span>
          </div>
          <div className="hero-subject animate-pulse" aria-hidden="true">
            <div className="record record-bone" />
          </div>
        </div>
      </section>
    );
  }

  const name = artist?.name ?? (hasFailed ? phrase.period : phrase.quiet);
  const lines = balancedLines(name);
  const artistKey = artist?.key ?? artist?.id;
  const cover = headlineCover(artist, topTracks);
  const note = hasFailed
    ? "You may be offline, or the server may be busy."
    : headlineNote(artist, topTracks[0]);
  const album = topAlbumBy(artist, topAlbums);
  const busiest = busiestMoment(activityCadence, granularity, timeZone);
  const cards = topTracks.slice(0, 2);
  const leaderPlays = Math.max(1, cards[0]?.plays ?? 1);

  const sizing = {
    "--hero-one": condensedWidth(`${name}.`).toFixed(2),
    "--hero-two": Math.max(...lines.map((line, i) => condensedWidth(i === lines.length - 1 ? `${line}.` : line))).toFixed(2),
    "--hero-word": longestWord(`${name}.`),
  } as React.CSSProperties;

  return (
    <section
      className="hero"
      aria-label="Headline"
      role={hasFailed ? "alert" : undefined}
      data-long={name.length > 18 ? "true" : undefined}
      style={sizing}
    >
      <div className="hero-inner">
        <h2 className="hero-title intro-rise">
          <span className="hero-lead">
            {artist ? phrase.lead : hasFailed ? "Couldn't load" : "Nothing played"}
          </span>{" "}
          <span className="hero-name">
            {lines.map((line, i) => (
              <React.Fragment key={i}>
                {i > 0 && " "}
                <span className="hero-line">
                  {line}
                  {i === lines.length - 1 && <span className="hero-stop">.</span>}
                </span>
              </React.Fragment>
            ))}
          </span>
        </h2>

        {note && (
          <p className="hero-note intro-rise" style={introDelayStyle(70)}>
            {note}
          </p>
        )}

        {artist && (
          <div className="hero-actions intro-rise" style={introDelayStyle(120)}>
            <button type="button" className="hero-cta focus-ring" onClick={onOpenRecap}>
              Open the recap
              <ArrowRight aria-hidden="true" />
            </button>
            {artistKey && (
              <button
                type="button"
                className="hero-link focus-ring"
                onClick={() => onOpenProfile({ kind: "artist", key: artistKey })}
              >
                <span className="hero-link-text">See {artist.name}</span>
                <ArrowUpRight aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {hasFailed && onRetry && (
          <div className="hero-actions intro-rise" style={introDelayStyle(120)}>
            <button type="button" className="hero-cta focus-ring" onClick={onRetry} disabled={isRetrying}>
              {isRetrying ? "Trying again…" : "Try again"}
              <RotateCw aria-hidden="true" />
            </button>
          </div>
        )}

        {cover && (
          <div className="hero-subject intro-rise" style={introDelayStyle(90)} aria-hidden="true">
            <RecordArt cover={cover} />
          </div>
        )}

        {artist && (
          <dl className="hero-facts intro-fade" style={introDelayStyle(200)}>
            <div>
              <dt>{artist.count === 1 ? "Play" : "Plays"}</dt>
              <dd>{count(artist.count)}</dd>
            </div>
            {album && (
              <div>
                <dt>Top album</dt>
                <dd>{album.name}</dd>
              </div>
            )}
            {busiest && (
              <div data-private="true">
                <dt>{busiest.label}</dt>
                <dd>{busiest.value}</dd>
              </div>
            )}
          </dl>
        )}

        {cards.length > 0 && (
          <div className="hero-cards intro-rise" style={introDelayStyle(140)}>
            {cards.map((track, i) => (
              <SongCard
                key={track.id}
                track={track}
                place={i === 0 ? "Top song" : "Runner-up"}
                share={track.plays / leaderPlays}
                onOpen={() => onOpenProfile({ kind: "track", key: track.id })}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
