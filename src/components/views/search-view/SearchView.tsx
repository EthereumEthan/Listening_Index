"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { Clock, Scale, Sparkles, X } from "lucide-react";
import {
  DEFAULT_SEARCH_FILTER,
  DEFAULT_SEARCH_SORT,
  SEARCH_FILTER_OPTIONS,
  SEARCH_MAX_CHARS,
  type ProfileKind,
  type ProfileTarget,
  type SearchFilter,
  type SearchSort,
} from "@/lib/search-types";
import { formatCompactPlayDate } from "@/lib/profile-stats";
import { getSearchStatusText, resolveDisplayFilter } from "@/lib/search-utils";
import { useQolPrefs, type RecentSearchItem } from "@/lib/qol-prefs";
import { fuzzyScore, parseSearchSyntax } from "@/lib/qol-utils";
import { searchChipClass, SortMenu } from "./SortMenu";
import { useSearch } from "./useSearch";
import { Artwork, getFallbackSwatchColor } from "../../Artwork";

const pageButtonClass = `${searchChipClass} disabled:cursor-default disabled:opacity-40 disabled:hover:text-[#6A6A64] disabled:hover:border-[#26261F]`;

const headingLabelClass = "font-mono text-[12px] text-[#5A5A55]";

const SYNTAX_HINTS = [
  { key: "artist", label: "artist:", example: "artist:" },
  { key: "album", label: "album:", example: "album:" },
  { key: "year", label: "year:", example: "year:" },
  { key: "plays", label: "plays:", example: "plays:" },
] as const;

interface PinnedCompareItem {
  kind: ProfileKind;
  key: string;
  name: string;
  subtitle?: string;
  imageUrl: string | null;
  plays: number;
  lastPlayedAt?: string | null;
  resultRank?: number;
}

function stripSyntaxToken(raw: string, key: "artist" | "album" | "year" | "plays"): string {
  const tokens = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const prefix = `${key.toLowerCase()}:`;
  return tokens
    .filter((tok) => !tok.replace(/^"|"$/g, "").toLowerCase().startsWith(prefix))
    .join(" ")
    .trim();
}

function ResultHeading({
  label,
  afterArtists = false,
  rightHeader = "Plays",
}: {
  label: "Tracks" | "Artists" | "Albums";
  afterArtists?: boolean;
  rightHeader?: string;
}) {
  const spacing = afterArtists
    ? "mt-6 mb-2 md:mt-0 md:mb-0 md:h-[55px] md:items-end md:pb-2"
    : "mb-2";

  return (
    <div className={`flex justify-between items-baseline ${spacing}`}>
      <span className={headingLabelClass}>{label}</span>
      <span className={headingLabelClass}>{rightHeader}</span>
    </div>
  );
}

function ResultRow({
  name,
  imageUrl,
  swatchName = name,
  plays,
  subtitle,
  lastPlayedText,
  onClick,
  disabled,
  isPinned,
  onTogglePin,
  pinDisabled,
  fuzzyMatchBadge,
}: {
  name: string;
  imageUrl: string | null;
  swatchName?: string;
  plays: number;
  subtitle?: React.ReactNode;
  lastPlayedText?: string;
  onClick: () => void;
  disabled?: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  pinDisabled?: boolean;
  fuzzyMatchBadge?: boolean;
}) {
  return (
    <div className="group flex items-center gap-1.5 border-b border-[#191917] h-[54px] md:h-[55px] hover:bg-[#111110] motion-hover">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="flex-1 min-w-0 text-left flex items-center gap-3 pl-1 pr-1 h-full cursor-pointer focus:bg-[#111110] focus:outline-none focus-visible:ring-1 focus-visible:ring-music-accent disabled:cursor-default"
      >
        <Artwork src={imageUrl} alt="" size={38} swatchColor={getFallbackSwatchColor(swatchName)} />
        <div className="min-w-0 flex-1 pl-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="block font-sans text-[14px] tracking-[-0.01em] text-[#EDEDE8] truncate group-hover:text-music-accent motion-hover leading-snug">
              {name}
            </span>
            {fuzzyMatchBadge && (
              <span
                title="Close fuzzy match"
                className="flex-none font-mono text-[10px] text-music-accent/80 border border-music-accent/30 px-1 leading-[15px]"
              >
                ~
              </span>
            )}
          </div>
          {subtitle != null && (
            <div className="font-mono text-[12.5px] text-[#6A6A64] truncate leading-tight mt-0.5">
              {subtitle}
            </div>
          )}
        </div>
        <div className="flex-none flex items-center gap-2 text-right">
          {lastPlayedText && (
            <span className="font-mono text-[11.5px] text-[#5A5A55] tabular-nums">
              {lastPlayedText}
            </span>
          )}
          <span className="font-mono text-[12px] text-[#8A8A83] tabular-nums">
            {plays.toLocaleString()}
          </span>
        </div>
      </button>
      {onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          disabled={disabled || (pinDisabled && !isPinned)}
          aria-pressed={!!isPinned}
          aria-label={isPinned ? `Unpin ${name} from compare` : `Pin ${name} to compare`}
          title={isPinned ? "Remove from compare" : pinDisabled ? "Compare slots full (max 2)" : "Pin to compare"}
          className={`flex-none inline-flex h-7 w-7 items-center justify-center rounded-none cursor-pointer focus-ring motion-hover disabled:cursor-default disabled:opacity-25 ${
            isPinned
              ? "text-music-accent bg-music-accent/10 border border-music-accent/40 opacity-100"
              : "text-[#5A5A55] hover:text-[#EDEDE8] hover:bg-[#191917] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          }`}
        >
          <Scale className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export interface SearchViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onOpenProfile: (target: ProfileTarget) => void;
  sort?: SearchSort;
  page?: number;
  filter?: SearchFilter;
  visitorTimezone?: string;
  onSortChange?: (sort: SearchSort) => void;
  onPageChange?: (page: number) => void;
  onFilterChange?: (filter: SearchFilter) => void;
  onRandomProfile?: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  restoreScrollY?: number | null;
  onScrollRestored?: () => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  query,
  onQueryChange,
  onOpenProfile,
  sort = DEFAULT_SEARCH_SORT,
  page = 1,
  filter = DEFAULT_SEARCH_FILTER,
  visitorTimezone = "UTC",
  onSortChange,
  onPageChange,
  onFilterChange,
  onRandomProfile,
  inputRef,
  restoreScrollY,
  onScrollRestored,
}) => {
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [prefs, updatePrefs] = useQolPrefs();
  const [fuzzyRankEnabled, setFuzzyRankEnabled] = useState(false);
  const [pinnedCompare, setPinnedCompare] = useState<PinnedCompareItem[]>([]);
  const { status, data, dataFilter } = useSearch(query, sort, page, filter);
  const displayFilter = resolveDisplayFilter(status, filter, dataFilter);

  const parsedQuery = useMemo(() => parseSearchSyntax(query), [query]);
  const hasSyntaxFilters = Boolean(
    parsedQuery.artist ||
      parsedQuery.album ||
      parsedQuery.year ||
      parsedQuery.minPlays !== undefined
  );
  const fuzzyTextQuery = parsedQuery.freeText.trim();

  const {
    filteredTracks,
    filteredArtists,
    filteredAlbums,
    fuzzyScoreMap,
    fuzzySubsequenceCount,
    syntaxFilteredOutCount,
  } = useMemo(() => {
    const rawTracks = data?.tracks ?? [];
    const rawArtists = data?.artists ?? [];
    const rawAlbums = data?.albums ?? [];
    const scoreMap = new Map<string, number>();

    const artistTerm = parsedQuery.artist?.toLowerCase();
    const albumTerm = parsedQuery.album?.toLowerCase();
    const yearTerm = parsedQuery.year;
    const minPlays = parsedQuery.minPlays;

    const matchesYear = (iso?: string | null) =>
      !yearTerm || (typeof iso === "string" && iso.startsWith(yearTerm));
    const matchesPlays = (plays: number) =>
      minPlays === undefined || plays >= minPlays;

    let tracks = rawTracks.filter((t) => {
      if (artistTerm && !t.artist.toLowerCase().includes(artistTerm)) return false;
      if (albumTerm && !t.album.toLowerCase().includes(albumTerm)) return false;
      if (!matchesYear(t.lastPlayedAt)) return false;
      if (!matchesPlays(t.plays)) return false;
      return true;
    });

    let artists = rawArtists.filter((a) => {
      if (artistTerm && !a.name.toLowerCase().includes(artistTerm)) return false;
      if (albumTerm && displayFilter === "all") return false;
      if (!matchesYear(a.lastPlayedAt)) return false;
      if (!matchesPlays(a.plays)) return false;
      return true;
    });

    let albumsList = rawAlbums.filter((al) => {
      if (artistTerm && !al.artist.toLowerCase().includes(artistTerm)) return false;
      if (albumTerm && !al.name.toLowerCase().includes(albumTerm)) return false;
      if (!matchesYear(al.lastPlayedAt)) return false;
      if (!matchesPlays(al.plays)) return false;
      return true;
    });

    const filteredOut =
      rawTracks.length -
      tracks.length +
      (rawArtists.length - artists.length) +
      (rawAlbums.length - albumsList.length);

    let subseqCount = 0;
    if (fuzzyTextQuery.length >= 2) {
      for (const t of tracks) {
        const s = Math.max(
          fuzzyScore(fuzzyTextQuery, t.name),
          fuzzyScore(fuzzyTextQuery, `${t.name} ${t.artist} ${t.album}`)
        );
        scoreMap.set(`track:${t.id}`, s);
        if (s > 0 && s < 80) subseqCount += 1;
      }
      for (const a of artists) {
        const s = fuzzyScore(fuzzyTextQuery, a.name);
        scoreMap.set(`artist:${a.key}`, s);
        if (s > 0 && s < 80) subseqCount += 1;
      }
      for (const al of albumsList) {
        const s = Math.max(
          fuzzyScore(fuzzyTextQuery, al.name),
          fuzzyScore(fuzzyTextQuery, `${al.name} ${al.artist}`)
        );
        scoreMap.set(`album:${al.key}`, s);
        if (s > 0 && s < 80) subseqCount += 1;
      }

      if (fuzzyRankEnabled) {
        tracks = [...tracks].sort(
          (a, b) => (scoreMap.get(`track:${b.id}`) ?? 0) - (scoreMap.get(`track:${a.id}`) ?? 0)
        );
        artists = [...artists].sort(
          (a, b) => (scoreMap.get(`artist:${b.key}`) ?? 0) - (scoreMap.get(`artist:${a.key}`) ?? 0)
        );
        albumsList = [...albumsList].sort(
          (a, b) => (scoreMap.get(`album:${b.key}`) ?? 0) - (scoreMap.get(`album:${a.key}`) ?? 0)
        );
      }
    }

    return {
      filteredTracks: tracks,
      filteredArtists: artists,
      filteredAlbums: albumsList,
      fuzzyScoreMap: scoreMap,
      fuzzySubsequenceCount: subseqCount,
      syntaxFilteredOutCount: filteredOut,
    };
  }, [data, parsedQuery, fuzzyTextQuery, fuzzyRankEnabled, displayFilter]);

  const recordRecentSearch = useCallback(
    (item: Omit<RecentSearchItem, "timestamp">) => {
      updatePrefs((prev) => {
        const deduped = prev.recentSearches.filter(
          (entry) => !(entry.kind === item.kind && entry.key === item.key)
        );
        return {
          ...prev,
          recentSearches: [{ ...item, timestamp: Date.now() }, ...deduped].slice(0, 8),
        };
      });
    },
    [updatePrefs]
  );

  const openResultWithHistory = useCallback(
    (target: ProfileTarget, label: string, subtitle?: string) => {
      recordRecentSearch({ kind: target.kind, key: target.key, label, subtitle });
      onOpenProfile(target);
    },
    [onOpenProfile, recordRecentSearch]
  );

  const togglePinCompare = useCallback((item: PinnedCompareItem) => {
    setPinnedCompare((prev) => {
      const exists = prev.some((p) => p.kind === item.kind && p.key === item.key);
      if (exists) {
        return prev.filter((p) => !(p.kind === item.kind && p.key === item.key));
      }
      if (prev.length >= 2) return prev;
      return [...prev, item];
    });
  }, []);

  const isItemPinned = useCallback(
    (kind: ProfileKind, key: string) =>
      pinnedCompare.some((p) => p.kind === kind && p.key === key),
    [pinnedCompare]
  );

  const applySyntaxHint = useCallback(
    (prefix: string) => {
      const trimmed = query.trimEnd();
      const next = trimmed ? `${trimmed} ${prefix}` : prefix;
      onQueryChange(next);
      requestAnimationFrame(() => internalInputRef.current?.focus());
    },
    [query, onQueryChange]
  );

  const removeSyntaxFilter = useCallback(
    (key: "artist" | "album" | "year" | "plays") => {
      onQueryChange(stripSyntaxToken(query, key));
      requestAnimationFrame(() => internalInputRef.current?.focus());
    },
    [query, onQueryChange]
  );

  useEffect(() => {
    if (restoreScrollY == null || status !== "ready") return;
    const rafId = requestAnimationFrame(() => {
      window.scrollTo(0, restoreScrollY);
      onScrollRestored?.();
    });
    return () => cancelAnimationFrame(rafId);
  }, [restoreScrollY, status, onScrollRestored]);

  const setMergedRef = useCallback(
    (element: HTMLInputElement | null) => {
      internalInputRef.current = element;
      if (inputRef) {
        inputRef.current = element;
      }
    },
    [inputRef]
  );

  const albums = filteredAlbums;
  const hasArtists = filteredArtists.length > 0;
  const hasRawResults =
    displayFilter === "all"
      ? (data?.artists.length ?? 0) > 0 || (data?.albums.length ?? 0) > 0 || (data?.tracks.length ?? 0) > 0
      : displayFilter === "tracks"
        ? (data?.tracks.length ?? 0) > 0
        : displayFilter === "artists"
          ? (data?.artists.length ?? 0) > 0
          : (data?.albums.length ?? 0) > 0;
  const hasResults =
    displayFilter === "all"
      ? hasArtists || albums.length > 0 || filteredTracks.length > 0
      : displayFilter === "tracks"
        ? filteredTracks.length > 0
        : displayFilter === "artists"
          ? hasArtists
          : albums.length > 0;

  const statusText = getSearchStatusText({
    status,
    query,
    hasResults: hasResults || (hasSyntaxFilters && hasRawResults),
  });

  let placeholder = "Search tracks, artists or albums";
  let inputAriaLabel = "Search tracks, artists or albums";
  if (filter === "tracks") {
    placeholder = "Search tracks";
    inputAriaLabel = "Search tracks";
  } else if (filter === "artists") {
    placeholder = "Search artists";
    inputAriaLabel = "Search artists";
  } else if (filter === "albums") {
    placeholder = "Search albums";
    inputAriaLabel = "Search albums";
  }

  const isRecencySort = sort === "recent" || sort === "oldest";
  const rightHeader = isRecencySort ? "Last played · plays" : "Plays";

  const formatLastPlayed = (iso?: string | null): string | undefined => {
    if (!isRecencySort || !iso) return undefined;
    const formatted = formatCompactPlayDate(iso, visitorTimezone);
    return formatted !== "--" ? formatted : undefined;
  };

  const getFilterCount = (filterValue: SearchFilter): number | undefined => {
    if (!data?.totals) return undefined;
    if (filterValue === "tracks") return data.totals.tracks;
    if (filterValue === "artists") return data.totals.artists;
    if (filterValue === "albums") return data.totals.albums;
    return undefined;
  };

  const showPagination = page > 1 || !!data?.hasMore || (data?.totalPages ?? 1) > 1;
  const canPrev = page > 1 && status !== "loading";
  const canNext =
    status === "ready" &&
    !!data?.hasMore &&
    (data?.totalPages === undefined || page < data.totalPages);

  useEffect(() => {
    if (!onPageChange) return;
    const pageChange = onPageChange;

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (isSortMenuOpen) return;

      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (
        active instanceof HTMLElement &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable ||
          active.closest('[role="listbox"], [aria-haspopup="listbox"][aria-expanded="true"]'))
      ) {
        return;
      }

      if (event.key === "ArrowLeft") {
        if (canPrev) {
          event.preventDefault();
          pageChange(page - 1);
        }
      } else if (event.key === "ArrowRight") {
        if (canNext) {
          event.preventDefault();
          pageChange(page + 1);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSortMenuOpen, canPrev, canNext, onPageChange, page]);

  const isRowDisabled = status === "loading";

  const compareSlotsFull = pinnedCompare.length >= 2;

  const isFuzzySubseq = (kind: ProfileKind, key: string): boolean => {
    if (fuzzyTextQuery.length < 2) return false;
    const score = fuzzyScoreMap.get(`${kind}:${key}`) ?? 0;
    return score > 0 && score < 80;
  };

  const renderTrackRow = (track: NonNullable<typeof data>["tracks"][number], idx: number): JSX.Element => (
    <ResultRow
      key={track.id}
      name={track.name}
      imageUrl={track.albumImageUrl}
      swatchName={track.album || track.name}
      plays={track.plays}
      lastPlayedText={formatLastPlayed(track.lastPlayedAt)}
      subtitle={
        <>
          <span>{track.artist}</span>
          {" · "}
          <span>{track.album}</span>
        </>
      }
      onClick={() => openResultWithHistory({ kind: "track", key: track.id }, track.name, track.artist)}
      disabled={isRowDisabled}
      isPinned={isItemPinned("track", track.id)}
      pinDisabled={compareSlotsFull}
      fuzzyMatchBadge={isFuzzySubseq("track", track.id)}
      onTogglePin={() =>
        togglePinCompare({
          kind: "track",
          key: track.id,
          name: track.name,
          subtitle: track.artist,
          imageUrl: track.albumImageUrl,
          plays: track.plays,
          lastPlayedAt: track.lastPlayedAt,
          resultRank: idx + 1,
        })
      }
    />
  );

  const renderArtistRow = (artist: NonNullable<typeof data>["artists"][number], idx: number): JSX.Element => (
    <ResultRow
      key={artist.key}
      name={artist.name}
      imageUrl={artist.imageUrl}
      plays={artist.plays}
      lastPlayedText={formatLastPlayed(artist.lastPlayedAt)}
      onClick={() => openResultWithHistory({ kind: "artist", key: artist.key }, artist.name)}
      disabled={isRowDisabled}
      isPinned={isItemPinned("artist", artist.key)}
      pinDisabled={compareSlotsFull}
      fuzzyMatchBadge={isFuzzySubseq("artist", artist.key)}
      onTogglePin={() =>
        togglePinCompare({
          kind: "artist",
          key: artist.key,
          name: artist.name,
          imageUrl: artist.imageUrl,
          plays: artist.plays,
          lastPlayedAt: artist.lastPlayedAt,
          resultRank: idx + 1,
        })
      }
    />
  );

  const renderAlbumRow = (album: NonNullable<typeof data>["albums"][number], idx: number): JSX.Element => (
    <ResultRow
      key={album.key}
      name={album.name}
      imageUrl={album.imageUrl}
      plays={album.plays}
      lastPlayedText={formatLastPlayed(album.lastPlayedAt)}
      subtitle={album.artist}
      onClick={() => openResultWithHistory({ kind: "album", key: album.key }, album.name, album.artist)}
      disabled={isRowDisabled}
      isPinned={isItemPinned("album", album.key)}
      pinDisabled={compareSlotsFull}
      fuzzyMatchBadge={isFuzzySubseq("album", album.key)}
      onTogglePin={() =>
        togglePinCompare({
          kind: "album",
          key: album.key,
          name: album.name,
          subtitle: album.artist,
          imageUrl: album.imageUrl,
          plays: album.plays,
          lastPlayedAt: album.lastPlayedAt,
          resultRank: idx + 1,
        })
      }
    />
  );

  const renderBalancedGrid = (
    label: "Tracks" | "Artists" | "Albums",
    items: JSX.Element[]
  ): JSX.Element => {
    const mid = Math.ceil(items.length / 2);
    return (
      <div className="min-w-0">
        <ResultHeading label={label} rightHeader={rightHeader} />
        <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-[26px]">
          <div className="min-w-0 flex flex-col">{items.slice(0, mid)}</div>
          <div className="min-w-0 flex flex-col">{items.slice(mid)}</div>
        </div>
      </div>
    );
  };

  const renderResults = () => {
    if (status === "loading" && !data) {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-[26px]">
          {[0, 1].map((colIndex) => (
            <div key={colIndex} className="min-w-0 flex flex-col">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={colIndex * 4 + idx}
                  className="flex items-center gap-3 px-1 h-[54px] md:h-[55px] border-b border-[#191917] animate-pulse"
                >
                  <div className="w-[38px] h-[38px] rounded bg-[#141413] flex-none" />
                  <div className="min-w-0 flex-1 pl-1 space-y-1.5">
                    <div className="h-3.5 bg-[#191917] rounded w-36 max-w-[70%]" />
                    <div className="h-2.5 bg-[#141413] rounded w-24 max-w-[50%]" />
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }

    if (!data) return null;

    if (!hasResults) {
      if (hasSyntaxFilters && hasRawResults) {
        return (
          <div className="py-6 px-1 flex flex-wrap items-center justify-between gap-2 border-b border-[#191917]">
            <span className="font-mono text-[12px] text-[#6A6A64]">
              Active syntax filters hid all {syntaxFilteredOutCount} loaded result{syntaxFilteredOutCount === 1 ? "" : "s"}.
            </span>
            <button
              type="button"
              onClick={() => onQueryChange(parsedQuery.freeText)}
              className="font-mono text-[11.5px] text-music-accent border border-music-accent/35 px-2 py-0.5 hover:bg-music-accent/10 cursor-pointer focus-ring motion-hover"
            >
              Clear syntax filters
            </button>
          </div>
        );
      }
      return null;
    }

    if (displayFilter === "all") {
      const tracksOnlyMixed = !hasArtists && albums.length === 0 && filteredTracks.length > 0;

      if (tracksOnlyMixed) {
        return renderBalancedGrid("Tracks", filteredTracks.map(renderTrackRow));
      }

      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-[26px]">
          <div className="min-w-0">
            <ResultHeading label="Tracks" rightHeader={rightHeader} />
            <div className="flex flex-col">
              {filteredTracks.length === 0 ? (
                <div className="font-mono text-[12px] text-[#4A4A46] py-3 px-1 select-none">
                  No tracks
                </div>
              ) : (
                filteredTracks.map(renderTrackRow)
              )}
            </div>
          </div>

          {(hasArtists || albums.length > 0) && (
            <div className="min-w-0">
              {hasArtists && (
                <div>
                  <ResultHeading label="Artists" rightHeader={rightHeader} />
                  <div className="flex flex-col">
                    {filteredArtists.map(renderArtistRow)}
                  </div>
                </div>
              )}
              {albums.length > 0 && (
                <div>
                  <ResultHeading label="Albums" afterArtists={hasArtists} rightHeader={rightHeader} />
                  <div className="flex flex-col">
                    {albums.map(renderAlbumRow)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    if (displayFilter === "tracks") {
      return renderBalancedGrid("Tracks", filteredTracks.map(renderTrackRow));
    }
    if (displayFilter === "artists") {
      return renderBalancedGrid("Artists", filteredArtists.map(renderArtistRow));
    }
    if (displayFilter === "albums") {
      return renderBalancedGrid("Albums", albums.map(renderAlbumRow));
    }
    return null;
  };

  const activeSyntaxPills: Array<{ key: "artist" | "album" | "year" | "plays"; label: string }> = [];
  if (parsedQuery.artist) activeSyntaxPills.push({ key: "artist", label: `Artist: ${parsedQuery.artist}` });
  if (parsedQuery.album) activeSyntaxPills.push({ key: "album", label: `Album: ${parsedQuery.album}` });
  if (parsedQuery.year) activeSyntaxPills.push({ key: "year", label: `Year: ${parsedQuery.year}` });
  if (parsedQuery.minPlays !== undefined) {
    activeSyntaxPills.push({ key: "plays", label: `Plays ≥ ${parsedQuery.minPlays.toLocaleString()}` });
  }

  const compareItemA = pinnedCompare[0];
  const compareItemB = pinnedCompare[1];
  const compareTotalPlays = (compareItemA?.plays ?? 0) + (compareItemB?.plays ?? 0);
  const compareRatio =
    compareItemA && compareItemB && Math.min(compareItemA.plays, compareItemB.plays) > 0
      ? (Math.max(compareItemA.plays, compareItemB.plays) / Math.min(compareItemA.plays, compareItemB.plays)).toFixed(1)
      : null;

  return (
    <div className="w-full flex flex-col select-none">
      {/* Top control strip */}
      <div className="my-3.5 sm:my-4 md:my-5 flex flex-col gap-1 sm:gap-2 sm:flex-row sm:items-center sm:justify-between sm:h-[28px]">
        <div
          role="group"
          aria-label="Filter by type"
          className="flex items-center gap-5 sm:gap-6 h-[28px]"
        >
          {SEARCH_FILTER_OPTIONS.map((opt) => {
            const isActive = filter === opt.value;
            const count = getFilterCount(opt.value);

            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => onFilterChange?.(opt.value)}
                className={`relative inline-flex items-baseline gap-1.5 font-mono text-[12px] whitespace-nowrap bg-transparent border-0 p-0 cursor-pointer motion-hover focus-ring press hit-area ${
                  isActive ? "text-music-accent" : "text-[#6A6A64] hover:text-[#EDEDE8]"
                }`}
              >
                <span>{opt.label}</span>
                {count !== undefined && (
                  <span
                    className={`hidden sm:inline text-[11px] tabular-nums ${
                      isActive ? "text-music-accent/60" : "text-[#4A4A45]"
                    }`}
                  >
                    {count.toLocaleString("en-US")}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4 h-[28px]">
          {onRandomProfile && (
            <button
              type="button"
              onClick={onRandomProfile}
              aria-label="Open random profile"
              className="relative inline-flex items-center font-mono text-[12px] bg-transparent border-0 cursor-pointer p-0 text-[#6A6A64] hover:text-[#EDEDE8] focus-ring focus-visible:text-music-accent press hit-area motion-hover whitespace-nowrap"
            >
              Random
            </button>
          )}
          <SortMenu
            value={sort}
            onChange={(nextSort) => onSortChange?.(nextSort)}
            onOpenChange={setIsSortMenuOpen}
          />
        </div>
      </div>

      {/* Search Input */}
      <div className="flex-none">
        <div className="relative">
          <input
            ref={setMergedRef}
            type="search"
            name="search"
            maxLength={SEARCH_MAX_CHARS * 2}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape" && query) {
                e.preventDefault();
                onQueryChange("");
              }
            }}
            placeholder={placeholder}
            aria-label={inputAriaLabel}
            className="w-full bg-transparent border-0 border-b border-[#1C1C1A] focus:border-music-accent font-mono text-[14px] md:text-[15px] text-[#EDEDE8] placeholder:text-[#5A5A55] py-2 pl-1 pr-10 outline-none motion-hover rounded-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                onQueryChange("");
                internalInputRef.current?.focus();
              }}
              className="absolute right-0 top-0 flex h-full w-10 cursor-pointer items-center justify-center text-[#8A8A83] hover:text-[#EDEDE8] focus-ring motion-hover"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* #52 Syntax helper bar & active filter pills + #51 Fuzzy rank toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 mt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {activeSyntaxPills.map((pill) => (
              <span
                key={pill.key}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-music-accent border border-music-accent/40 bg-music-accent/10 px-2 py-0.5"
              >
                <span>{pill.label}</span>
                <button
                  type="button"
                  onClick={() => removeSyntaxFilter(pill.key)}
                  aria-label={`Remove filter ${pill.label}`}
                  className="inline-flex items-center justify-center text-music-accent/80 hover:text-music-accent cursor-pointer focus-ring"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            ))}

            {SYNTAX_HINTS.filter((h) => !activeSyntaxPills.some((p) => p.key === h.key)).map((hint) => (
              <button
                key={hint.key}
                type="button"
                onClick={() => applySyntaxHint(hint.example)}
                title={`Add ${hint.label} filter`}
                className="font-mono text-[11px] text-[#5A5A55] hover:text-[#EDEDE8] border border-[#1E1E1A] hover:border-[#34342E] px-1.5 py-0.5 cursor-pointer motion-hover focus-ring"
              >
                {hint.label}
              </button>
            ))}
          </div>

          {fuzzyTextQuery.length >= 2 && hasResults && (
            <button
              type="button"
              aria-pressed={fuzzyRankEnabled}
              onClick={() => setFuzzyRankEnabled((prev) => !prev)}
              title="Re-rank loaded results client-side by fuzzy match score"
              className={`inline-flex items-center gap-1 font-mono text-[11px] border px-2 py-0.5 cursor-pointer motion-hover focus-ring ${
                fuzzyRankEnabled
                  ? "text-music-accent border-music-accent/40 bg-music-accent/10"
                  : "text-[#6A6A64] border-[#1E1E1A] hover:text-[#EDEDE8] hover:border-[#34342E]"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {fuzzyRankEnabled ? "Fuzzy ranked" : "Fuzzy rank"}
                {fuzzySubsequenceCount > 0 ? ` · ${fuzzySubsequenceCount} close` : ""}
              </span>
            </button>
          )}
        </div>

        <div className="px-1 font-mono text-[12px] leading-[18px] text-[#8A8A83] min-h-[18px] mt-1.5 flex flex-wrap items-center gap-x-2" role="status">
          <span>{statusText}</span>
          {hasSyntaxFilters && syntaxFilteredOutCount > 0 && hasResults && (
            <span className="text-[11px] text-[#5A5A55] tabular-nums">
              · {syntaxFilteredOutCount} hidden by syntax filter
            </span>
          )}
        </div>
      </div>

      {/* #53 Recent searches strip persisted in QOL prefs */}
      {prefs.recentSearches.length > 0 && !query.trim() && (
        <div className="mt-2 mb-3 px-1 flex flex-wrap items-center gap-1.5 border-b border-[#191917] pb-2.5">
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5A5A55] mr-1">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Recent</span>
          </span>
          {prefs.recentSearches.map((item) => (
            <button
              key={`${item.kind}:${item.key}`}
              type="button"
              onClick={() => openResultWithHistory({ kind: item.kind, key: item.key }, item.label, item.subtitle)}
              className="inline-flex items-center gap-1 max-w-[200px] font-mono text-[11.5px] text-[#A0A099] hover:text-music-accent border border-[#22221D] hover:border-music-accent/40 bg-[#111110]/70 px-2 py-0.5 cursor-pointer motion-hover focus-ring"
              title={item.subtitle ? `${item.label} · ${item.subtitle}` : item.label}
            >
              <span className="truncate">{item.label}</span>
              <span className="text-[10px] text-[#5A5A55] flex-none">
                {item.kind === "track" ? "T" : item.kind === "artist" ? "A" : "L"}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => updatePrefs({ recentSearches: [] })}
            className="ml-auto font-mono text-[11px] text-[#5A5A55] hover:text-[#EDEDE8] cursor-pointer focus-ring motion-hover"
          >
            Clear
          </button>
        </div>
      )}

      {/* #54 Head-to-head quick compare strip */}
      {pinnedCompare.length > 0 && (
        <div
          aria-label="Quick compare"
          className="mb-4 px-2.5 py-2.5 border border-[#24241E] bg-[#0F0F0D]/90"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-music-accent">
              <Scale className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Quick compare</span>
              {compareRatio && (
                <span className="text-[#8A8A83] tabular-nums">
                  · {compareRatio}× gap ({Math.abs((compareItemA?.plays ?? 0) - (compareItemB?.plays ?? 0)).toLocaleString()} plays)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setPinnedCompare([])}
              className="font-mono text-[11px] text-[#6A6A64] hover:text-[#EDEDE8] cursor-pointer focus-ring motion-hover"
            >
              Clear compare
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[compareItemA, compareItemB].map((item, slotIdx) => {
              if (!item) {
                return (
                  <div
                    key={`empty-${slotIdx}`}
                    className="flex items-center justify-center border border-dashed border-[#24241E] px-3 py-2 font-mono text-[11.5px] text-[#5A5A55] min-h-[56px]"
                  >
                    Pin one more result to compare side by side
                  </div>
                );
              }
              const other = slotIdx === 0 ? compareItemB : compareItemA;
              const isLeader = !!other && item.plays > other.plays;
              const sharePct =
                compareItemA && compareItemB && compareTotalPlays > 0
                  ? Math.round((item.plays / compareTotalPlays) * 100)
                  : 100;
              return (
                <div
                  key={`${item.kind}:${item.key}`}
                  className={`flex flex-col gap-1.5 border px-2.5 py-2 ${
                    isLeader ? "border-music-accent/45 bg-music-accent/[0.04]" : "border-[#22221D] bg-[#121210]/60"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Artwork src={item.imageUrl} alt="" size={34} swatchColor={getFallbackSwatchColor(item.name)} />
                    <button
                      type="button"
                      onClick={() => openResultWithHistory({ kind: item.kind, key: item.key }, item.name, item.subtitle)}
                      className="min-w-0 flex-1 text-left cursor-pointer group focus-ring"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-sans text-[13px] text-[#EDEDE8] group-hover:text-music-accent truncate motion-hover">
                          {item.name}
                        </span>
                        {item.resultRank !== undefined && (
                          <span className="font-mono text-[10px] text-[#6A6A64] tabular-nums flex-none">
                            #{item.resultRank}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[#6A6A64] truncate">
                        {item.kind === "track" ? "Track" : item.kind === "artist" ? "Artist" : "Album"}
                        {item.subtitle ? ` · ${item.subtitle}` : ""}
                      </div>
                    </button>
                    <div className="flex-none text-right">
                      <div className={`font-mono text-[13px] tabular-nums ${isLeader ? "text-music-accent" : "text-[#EDEDE8]"}`}>
                        {item.plays.toLocaleString()}
                      </div>
                      <div className="font-mono text-[10px] text-[#5A5A55]">
                        {compareItemA && compareItemB ? `${sharePct}% share` : "plays"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePinCompare(item)}
                      aria-label={`Remove ${item.name} from compare`}
                      className="flex-none inline-flex h-6 w-6 items-center justify-center text-[#5A5A55] hover:text-[#EDEDE8] cursor-pointer focus-ring"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {compareItemA && compareItemB && (
                    <div className="h-[3px] w-full bg-[#1E1E1A] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${isLeader ? "bg-music-accent" : "bg-[#6A6A64]"}`}
                        style={{ width: `${sharePct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Results */}
      <div
        key={page}
        aria-busy={status === "loading" ? "true" : undefined}
        className={`transition-opacity duration-150 ${status === "loading" ? "opacity-60 pointer-events-none" : "opacity-100"}`}
      >
        {renderResults()}
      </div>

      {/* Bottom Hairline Pagination */}
      {showPagination && (
        <div className="w-full py-5 px-1 select-none font-mono text-[12px] flex items-center gap-3">
          <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
          <nav aria-label="Search results pages" className="inline-flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous page"
              disabled={!canPrev}
              onClick={() => onPageChange?.(page - 1)}
              className={pageButtonClass}
            >
              ← Prev
            </button>
            <span className="tabular-nums whitespace-nowrap text-[#8A8A83]">
              <span className="text-[#5A5A55]">Page</span>{" "}
              {String(page).padStart(2, "0")}
              {data?.totalPages !== undefined && (
                <> / {String(data.totalPages).padStart(2, "0")}</>
              )}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={!canNext}
              onClick={() => onPageChange?.(page + 1)}
              className={pageButtonClass}
            >
              Next →
            </button>
          </nav>
          <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
        </div>
      )}
    </div>
  );
};
