"use client";

import React, { useEffect, useRef, useState } from "react";
import { Radio, Play, Square, Download, FileJson, Receipt, Sparkles, Clock } from "lucide-react";
import type { ListeningInsightsPayload, RadioStation } from "@/lib/atlas-types";
import type { OverviewData, StreamLogItem } from "@/lib/types";
import type { ProfileTarget } from "@/lib/search-types";
import { useConfig } from "@/context/ConfigContext";
import {
  exportListeningJson,
  exportListeningReceiptSvg,
  exportStreamLogCsv,
} from "@/lib/export-utils";

interface RadioInsightsPanelProps {
  radioCountryIso2?: string;
  radioCountryName?: string;
  onClearRadioCountry: () => void;
  overview: OverviewData;
  streamLogEntries: StreamLogItem[];
  rangeLabel: string;
  onOpenProfile?: (target: ProfileTarget) => void;
  onOpenSearchArtist?: (name: string) => void;
}

const RADIO_TAGS = ["jazz", "ambient", "shoegaze", "lofi", "city pop", "indie", "hip hop", "electronic"];

function formatHour(hour: number | null): string {
  if (hour === null || !Number.isFinite(hour)) return "--";
  const h = ((hour % 24) + 24) % 24;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${period}`;
}

export const RadioInsightsPanel: React.FC<RadioInsightsPanelProps> = ({
  radioCountryIso2,
  radioCountryName,
  onClearRadioCountry,
  overview,
  streamLogEntries,
  rangeLabel,
  onOpenProfile,
  onOpenSearchArtist,
}) => {
  const { config } = useConfig();
  const [activeTag, setActiveTag] = useState<string>("jazz");
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [isLoadingRadio, setIsLoadingRadio] = useState(false);
  const [radioError, setRadioError] = useState<string | null>(null);
  const [playingStation, setPlayingStation] = useState<RadioStation | null>(null);
  const [audioStatus, setAudioStatus] = useState<"idle" | "loading" | "playing" | "error">("idle");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [insights, setInsights] = useState<ListeningInsightsPayload | null>(null);
  const [isLoadingInsights, setIsLoadingInsights] = useState(false);

  // Load live radio stations by country (if jumped from Atlas map) or tag
  useEffect(() => {
    let cancelled = false;
    setIsLoadingRadio(true);
    setRadioError(null);
    const params = new URLSearchParams();
    if (radioCountryIso2) {
      params.set("country", radioCountryIso2);
    } else if (activeTag) {
      params.set("tag", activeTag);
    }
    fetch(`/api/listening/radio?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setStations(Array.isArray(data?.stations) ? data.stations : []);
        if (data?.error) setRadioError(String(data.error));
      })
      .catch(() => {
        if (!cancelled) setRadioError("Unable to reach the radio directory right now.");
      })
      .finally(() => {
        if (!cancelled) setIsLoadingRadio(false);
      });
    return () => {
      cancelled = true;
    };
  }, [radioCountryIso2, activeTag]);

  // Load Spotify-missing insights
  useEffect(() => {
    let cancelled = false;
    setIsLoadingInsights(true);
    fetch("/api/listening/insights")
      .then((r) => r.json())
      .then((data: ListeningInsightsPayload) => {
        if (!cancelled && data && typeof data.totalPlays === "number") {
          setInsights(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingInsights(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Clean up audio on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) {
        audio.pause();
        audio.src = "";
      }
    };
  }, []);

  const handleToggleStation = (station: RadioStation) => {
    const audio = audioRef.current;
    if (!audio) return;

    if (playingStation?.stationuuid === station.stationuuid && audioStatus !== "error") {
      audio.pause();
      audio.src = "";
      setPlayingStation(null);
      setAudioStatus("idle");
      return;
    }

    setPlayingStation(station);
    setAudioStatus("loading");
    audio.src = station.url;
    void audio.play().then(
      () => setAudioStatus("playing"),
      () => setAudioStatus("error")
    );
  };

  return (
    <div className="space-y-4">
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => setAudioStatus("playing")}
        onError={() => setAudioStatus("error")}
      />

      {/* Row 1: Spotify-Missing Insights + Instant Export */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-3.5">
        {/* Repeat vs Discovery + Concentration */}
        <div
          className="border border-[var(--border)] bg-[var(--surface)] p-4"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[var(--foreground)]">
              <Sparkles className="w-3.5 h-3.5 text-music-accent" />
              <span>Loyalty &amp; discovery insights</span>
            </div>
            <span className="font-mono text-[10px] text-[var(--text-faint)]">
              {insights ? insights.rangeLabel : isLoadingInsights ? "Loading…" : "Stats Spotify hides"}
            </span>
          </div>

          {insights ? (
            <div className="space-y-4">
              {/* Repeat vs Discovery split bar */}
              <div>
                <div className="flex items-center justify-between font-mono text-[11px] mb-1.5">
                  <span className="text-[var(--foreground)]">
                    Repeat obsession <span className="text-music-accent tabular-nums">{insights.repeatRatePct}%</span>
                  </span>
                  <span className="text-[var(--text-muted)]">
                    First-time plays <span className="tabular-nums">{insights.discoveryRatePct}%</span>
                  </span>
                </div>
                <div className="flex h-[10px] gap-[2px]">
                  <div
                    className="bg-music-accent transition-all duration-300"
                    style={{ flexGrow: Math.max(1, insights.repeatRatePct) }}
                  />
                  <div
                    className="bg-[var(--taste-tone-b)] transition-all duration-300"
                    style={{ flexGrow: Math.max(1, insights.discoveryRatePct) }}
                  />
                </div>
              </div>

              {/* Compact 3-stat strip */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5" style={{ borderRadius: "var(--theme-radius)" }}>
                  <div className="font-mono text-[10px] text-[var(--text-subtle)]">Top 5 share</div>
                  <div className="font-display text-[17px] text-[var(--foreground)] tabular-nums mt-0.5">
                    {insights.concentrationTop5Pct}%
                  </div>
                </div>
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5" style={{ borderRadius: "var(--theme-radius)" }}>
                  <div className="font-mono text-[10px] text-[var(--text-subtle)]">Artists / 100</div>
                  <div className="font-display text-[17px] text-[var(--foreground)] tabular-nums mt-0.5">
                    {insights.artistsPer100Plays}
                  </div>
                </div>
                <div className="border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5" style={{ borderRadius: "var(--theme-radius)" }}>
                  <div className="font-mono text-[10px] text-[var(--text-subtle)] inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Peak hour</span>
                  </div>
                  <div className="font-display text-[17px] text-[var(--foreground)] tabular-nums mt-0.5">
                    {formatHour(insights.peakHour)}
                  </div>
                </div>
              </div>

              {/* Forgotten favorites */}
              <div>
                <div className="font-mono text-[11px] text-[var(--text-muted)] mb-2">
                  Forgotten favorites (45+ days quiet)
                </div>
                {insights.forgottenFavorites.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {insights.forgottenFavorites.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          if (insights.source === "database" && onOpenProfile) {
                            onOpenProfile({ kind: item.kind, key: item.key });
                          } else if (onOpenSearchArtist) {
                            onOpenSearchArtist(item.name);
                          }
                        }}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 border border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-music-accent text-left cursor-pointer motion-hover focus-ring"
                        style={{ borderRadius: "var(--theme-radius)" }}
                      >
                        <div className="min-w-0">
                          <div className="font-sans text-[12px] text-[var(--foreground)] truncate">
                            {item.name}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--text-faint)] tabular-nums">
                            {item.plays} plays · {item.daysSince}d ago
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="font-mono text-[11px] text-[var(--text-subtle)]">
                    No dormant favorites detected yet — keep logging plays!
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="h-32 bg-[var(--surface-skeleton)] animate-pulse" />
          )}
        </div>

        {/* Instant Export & Receipt Card */}
        <div
          className="border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <div>
            <div className="font-mono text-[12px] text-[var(--foreground)] mb-1">
              Instant export &amp; receipt
            </div>
            <p className="font-mono text-[10px] text-[var(--text-subtle)] leading-relaxed mb-3.5">
              Spotify makes you wait days for a privacy export. Download your live data or a shareable receipt styled in your active theme instantly.
            </p>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  exportListeningReceiptSvg({
                    title: config.title,
                    ownerName: config.ownerName,
                    rangeLabel,
                    overview,
                    themeId: config.theme,
                    accentColor: config.accentColor,
                  })
                }
                className="w-full flex items-center justify-between gap-2 px-3 py-2 border border-music-accent text-music-accent hover:bg-music-accent/15 bg-transparent font-mono text-[11px] cursor-pointer motion-hover focus-ring"
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                <span className="inline-flex items-center gap-2">
                  <Receipt className="w-4 h-4" />
                  <span>Download themed receipt (SVG)</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => exportStreamLogCsv(streamLogEntries)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 border border-[var(--border-strong)] text-[var(--foreground)] hover:border-music-accent hover:text-music-accent bg-[var(--surface-inset)] font-mono text-[11px] cursor-pointer motion-hover focus-ring"
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                <span className="inline-flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  <span>Export stream log (CSV)</span>
                </span>
                <span className="text-[10px] text-[var(--text-faint)] tabular-nums">
                  {streamLogEntries.length} rows
                </span>
              </button>

              <button
                type="button"
                onClick={() => exportListeningJson(overview, streamLogEntries, config.title)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 border border-[var(--border-strong)] text-[var(--foreground)] hover:border-music-accent hover:text-music-accent bg-[var(--surface-inset)] font-mono text-[11px] cursor-pointer motion-hover focus-ring"
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                <span className="inline-flex items-center gap-2">
                  <FileJson className="w-4 h-4" />
                  <span>Export full snapshot (JSON)</span>
                </span>
              </button>
            </div>
          </div>

          <div className="font-mono text-[10px] text-[var(--text-faint)] mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
            Client-side generation · zero server tracking
          </div>
        </div>
      </div>

      {/* Row 2: Live World Radio Tuner */}
      <div
        className="border border-[var(--border)] bg-[var(--surface)] p-4"
        style={{ borderRadius: "var(--theme-radius)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="inline-flex items-center gap-2 font-mono text-[12px] text-[var(--foreground)]">
            <Radio className="w-4 h-4 text-music-accent" />
            <span>
              Live world radio
              {radioCountryName ? ` · ${radioCountryName}` : ` · ${activeTag}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {radioCountryIso2 && (
              <button
                type="button"
                onClick={onClearRadioCountry}
                className="font-mono text-[10px] px-2 py-0.5 border border-music-accent text-music-accent bg-transparent cursor-pointer motion-hover focus-ring"
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                Clear country
              </button>
            )}
            {RADIO_TAGS.map((tag) => {
              const isSel = !radioCountryIso2 && activeTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    onClearRadioCountry();
                    setActiveTag(tag);
                  }}
                  className={`font-mono text-[10px] px-2 py-0.5 border cursor-pointer motion-hover focus-ring ${
                    isSel
                      ? "border-music-accent text-music-accent bg-[var(--surface-inset)]"
                      : "border-[var(--border)] text-[var(--text-subtle)] hover:text-[var(--foreground)] bg-transparent"
                  }`}
                  style={{ borderRadius: "var(--theme-radius)" }}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        {/* Now Playing Strip */}
        {playingStation && (
          <div
            className="mb-3 px-3 py-2 border border-music-accent bg-[var(--surface-inset)] flex items-center justify-between gap-3"
            style={{ borderRadius: "var(--theme-radius)" }}
          >
            <div className="min-w-0">
              <div className="font-mono text-[11px] text-music-accent truncate">
                {audioStatus === "loading"
                  ? "Connecting stream…"
                  : audioStatus === "error"
                    ? "Stream blocked or offline — try another station"
                    : `Live · ${playingStation.name}`}
              </div>
              <div className="font-mono text-[10px] text-[var(--text-subtle)] truncate">
                {playingStation.country}
                {playingStation.bitrate ? ` · ${playingStation.bitrate} kbps` : ""}
                {playingStation.tags ? ` · ${playingStation.tags}` : ""}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleToggleStation(playingStation)}
              className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-1 border border-music-accent text-music-accent bg-transparent cursor-pointer focus-ring shrink-0"
              style={{ borderRadius: "var(--theme-radius)" }}
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          </div>
        )}

        {isLoadingRadio ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-[68px] bg-[var(--surface-skeleton)] animate-pulse" />
            ))}
          </div>
        ) : stations.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {stations.map((s) => {
              const isCurrent = playingStation?.stationuuid === s.stationuuid;
              return (
                <button
                  key={s.stationuuid}
                  type="button"
                  onClick={() => handleToggleStation(s)}
                  className={`text-left p-2.5 border cursor-pointer motion-hover focus-ring flex flex-col justify-between min-h-[70px] ${
                    isCurrent
                      ? "border-music-accent bg-[var(--surface-inset)]"
                      : "border-[var(--border)] bg-[var(--surface-inset)]/60 hover:border-[var(--border-hover)]"
                  }`}
                  style={{ borderRadius: "var(--theme-radius)" }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-sans text-[12px] text-[var(--foreground)] line-clamp-1">
                      {s.name}
                    </span>
                    {isCurrent ? (
                      <Square className="w-3.5 h-3.5 text-music-accent shrink-0 mt-0.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0 mt-0.5" />
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-faint)] truncate mt-1.5">
                    {s.countrycode || s.country}
                    {s.bitrate ? ` · ${s.bitrate}k` : ""}
                    {s.codec ? ` · ${s.codec}` : ""}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="font-mono text-[11px] text-[var(--text-subtle)] py-4 text-center">
            {radioError || "No HTTPS stations found for this filter. Try another genre or country."}
          </div>
        )}
      </div>
    </div>
  );
};
