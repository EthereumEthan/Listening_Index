"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Globe, Users, Network, Radio, RefreshCw } from "lucide-react";
import { ATLAS_FALLBACK_DATA } from "@/lib/atlas-fallback";
import type { AtlasChartSong, AtlasPayload, AtlasRange } from "@/lib/atlas-types";
import type { OverviewData, StreamLogItem } from "@/lib/types";
import type { ProfileTarget } from "@/lib/search-types";
import { useConfig } from "@/context/ConfigContext";
import { aggregateContinents } from "@/lib/qol-utils";
import { ArtistDotMap } from "./ArtistDotMap";
import { TasteNeighborsGraph } from "./TasteNeighborsGraph";
import { CoListeningGraph } from "./CoListeningGraph";
import { RadioInsightsPanel } from "./RadioInsightsPanel";

export type AtlasSubTab = "map" | "neighbors" | "colisten" | "radio";

interface AtlasViewProps {
  overview: OverviewData;
  streamLogEntries: StreamLogItem[];
  rangeLabel: string;
  onOpenProfile?: (target: ProfileTarget) => void;
  onOpenSearchArtist?: (artistName: string) => void;
  onMetricsChange?: (metrics: [string, string, string, string]) => void;
}

const SUB_TABS: Array<{ id: AtlasSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "map", label: "Artist map", icon: Globe },
  { id: "neighbors", label: "Taste neighbors", icon: Users },
  { id: "colisten", label: "Co-listening", icon: Network },
  { id: "radio", label: "Radio & insights", icon: Radio },
];

const RANGE_META: Record<AtlasRange, { label: string; windowNote: string }> = {
  month: { label: "Month", windowNote: "Past 30 days" },
  all_time: { label: "All time", windowNote: "All recorded history" },
};

const CONTINENT_SWATCHES = [
  "var(--music-accent)",
  "color-mix(in srgb, var(--music-accent) 68%, var(--text-secondary))",
  "color-mix(in srgb, var(--music-accent) 44%, var(--text-muted))",
  "color-mix(in srgb, var(--text-secondary) 72%, var(--music-accent))",
  "color-mix(in srgb, var(--text-subtle) 85%, transparent)",
  "var(--text-dim)",
  "var(--text-ghost)",
];

export const AtlasView: React.FC<AtlasViewProps> = ({
  overview,
  streamLogEntries,
  rangeLabel,
  onOpenProfile,
  onOpenSearchArtist,
  onMetricsChange,
}) => {
  const { config } = useConfig();
  const [activeTab, setActiveTab] = useState<AtlasSubTab>("map");
  const [range, setRange] = useState<AtlasRange>("month");
  const [data, setData] = useState<AtlasPayload>(ATLAS_FALLBACK_DATA);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingNeighbors, setIsLoadingNeighbors] = useState(false);

  const [selectedCountry, setSelectedCountry] = useState<string>("USA");
  const [liveCharts, setLiveCharts] = useState<Record<string, AtlasChartSong[]>>({});
  const [loadingChartIso2, setLoadingChartIso2] = useState<string | null>(null);
  const [hoveredRegion, setHoveredRegion] = useState<string | null>(null);

  const [radioCountry, setRadioCountry] = useState<{ iso2: string; name: string } | null>(null);

  const loadAtlas = useCallback(
    async (targetRange: AtlasRange, targetUser?: string) => {
      setIsRefreshing(true);
      try {
        const params = new URLSearchParams({ range: targetRange });
        const lbUser = (targetUser ?? config.listenbrainzUsername ?? "").trim();
        if (lbUser) params.set("user", lbUser);
        const res = await fetch(`/api/listening/atlas?${params.toString()}`);
        if (!res.ok) return;
        const json = (await res.json()) as AtlasPayload;
        if (json && Array.isArray(json.countries) && json.countries.length > 0) {
          setData(json);
        }
      } catch {
        // Keep snapshot fallback seamlessly
      } finally {
        setIsRefreshing(false);
      }
    },
    [config.listenbrainzUsername]
  );

  useEffect(() => {
    void loadAtlas(range);
  }, [range, loadAtlas]);

  // Report summary metrics up to ListeningView's MetricRibbon
  useEffect(() => {
    if (!onMetricsChange) return;
    const totalListens = data.countries.reduce((sum, c) => sum + c.listens, 0);
    const totalArtists = data.countries.reduce((sum, c) => sum + c.artists, 0);
    onMetricsChange([
      String(data.countries.length),
      totalListens >= 1_000_000
        ? `${(totalListens / 1_000_000).toFixed(1)}M`
        : totalListens.toLocaleString(),
      totalArtists.toLocaleString(),
      `${data.neighbors.nodes.length - 1} peers`,
    ]);
  }, [data, onMetricsChange]);

  const handleSelectCountry = useCallback(
    (iso3: string) => {
      setSelectedCountry(iso3);
      const match = data.countries.find((c) => c.code === iso3);
      const iso2 = match?.iso2;
      if (!iso2 || data.countryCharts[iso2]?.length || liveCharts[iso2]?.length) return;
      setLoadingChartIso2(iso2);
      fetch(`/api/listening/atlas?only=chart&chart=${encodeURIComponent(iso2)}`)
        .then((r) => r.json())
        .then((json) => {
          if (Array.isArray(json?.songs) && json.songs.length > 0) {
            setLiveCharts((prev) => ({ ...prev, [iso2]: json.songs }));
          }
        })
        .catch(() => {})
        .finally(() => setLoadingChartIso2((cur) => (cur === iso2 ? null : cur)));
    },
    [data.countries, data.countryCharts, liveCharts]
  );

  // QOL #61: subtle arrow-key shortcut to cycle mapped countries on the map tab
  useEffect(() => {
    if (activeTab !== "map") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const list = data.countries;
      if (list.length === 0) return;
      event.preventDefault();
      const idx = list.findIndex((c) => c.code === selectedCountry);
      const step = event.key === "ArrowRight" ? 1 : -1;
      const nextIdx = idx >= 0 ? (idx + step + list.length) % list.length : 0;
      handleSelectCountry(list[nextIdx].code);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, data.countries, selectedCountry, handleSelectCountry]);

  const handleExploreUser = useCallback(async (username: string) => {
    setIsLoadingNeighbors(true);
    try {
      const res = await fetch(
        `/api/listening/atlas?only=neighbors&user=${encodeURIComponent(username)}`
      );
      if (!res.ok) return;
      const json = await res.json();
      if (json?.neighbors?.nodes?.length) {
        setData((prev) => ({
          ...prev,
          source: json.source === "live" ? "live" : prev.source,
          neighbors: json.neighbors,
        }));
      }
    } catch {
      // Keep current graph
    } finally {
      setIsLoadingNeighbors(false);
    }
  }, []);

  const handleTuneCountryRadio = useCallback((iso2: string, name: string) => {
    setRadioCountry({ iso2, name });
    setActiveTab("radio");
  }, []);

  const continentShares = useMemo(() => aggregateContinents(data.countries), [data.countries]);
  const totalContinentListens = useMemo(
    () => continentShares.reduce((sum, item) => sum + item.listens, 0),
    [continentShares]
  );
  const activeRegionItem = useMemo(
    () => continentShares.find((item) => item.region === hoveredRegion) ?? null,
    [continentShares, hoveredRegion]
  );

  const selectedObj = data.countries.find((c) => c.code === selectedCountry);
  const activeIso2 = selectedObj?.iso2 || "";
  const activeRangeMeta = RANGE_META[range];

  return (
    <div className="mt-4 md:mt-5 space-y-4">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Atlas sub-views">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-1 border cursor-pointer motion-hover focus-ring ${
                  isActive
                    ? "border-music-accent text-music-accent bg-[var(--surface-inset)]"
                    : "border-[var(--border)] text-[var(--text-subtle)] hover:text-[var(--foreground)] bg-transparent"
                }`}
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
          {activeTab === "map" && (
            <>
              <div className="inline-flex border border-[var(--border)]" style={{ borderRadius: "var(--theme-radius)" }}>
                {(["month", "all_time"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={range === r}
                    onClick={() => setRange(r)}
                    className={`px-2 py-0.5 border-0 cursor-pointer motion-hover focus-ring ${
                      range === r
                        ? "bg-[var(--surface-inset)] text-[var(--foreground)]"
                        : "bg-transparent text-[var(--text-subtle)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    {RANGE_META[r].label}
                  </button>
                ))}
              </div>
              {/* QOL #62: synced active window badge */}
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-muted)]"
                style={{ borderRadius: "var(--theme-radius)" }}
                aria-live="polite"
              >
                <span>Window: {activeRangeMeta.windowNote}</span>
              </span>
            </>
          )}

          <button
            type="button"
            onClick={() => void loadAtlas(range)}
            disabled={isRefreshing}
            title="Refresh live public data"
            className="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border)] text-[var(--text-subtle)] hover:text-[var(--foreground)] bg-transparent cursor-pointer motion-hover focus-ring"
            style={{ borderRadius: "var(--theme-radius)" }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-music-accent" : ""}`} />
            <span>{data.source === "live" ? "Live" : "Snapshot"}</span>
          </button>
        </div>
      </div>

      {/* QOL #61: subtle map hint & focus shortcut readout */}
      {activeTab === "map" && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border border-[var(--border-subtle)] bg-[var(--surface-inset)] font-mono text-[10px] text-[var(--text-subtle)]"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <span>
            Click any lit dot to drill in · Press{" "}
            <kbd className="px-1 py-0.5 border border-[var(--border)] text-[var(--text-muted)] bg-[var(--surface)]" style={{ borderRadius: "var(--theme-radius)" }}>
              ←
            </kbd>{" "}
            /{" "}
            <kbd className="px-1 py-0.5 border border-[var(--border)] text-[var(--text-muted)] bg-[var(--surface)]" style={{ borderRadius: "var(--theme-radius)" }}>
              →
            </kbd>{" "}
            to cycle countries
          </span>
          <span className="text-[var(--text-muted)]" aria-live="polite">
            Focused: {selectedObj ? `${selectedObj.name} (${selectedObj.code}) · ${selectedObj.listens.toLocaleString()} listens` : selectedCountry}
          </span>
        </div>
      )}

      {/* Active sub-view */}
      <div data-cipher-section>
      {activeTab === "map" && (
        <div className="space-y-4">
          <ArtistDotMap
            countries={data.countries}
            countryCharts={data.countryCharts}
            selectedCode={selectedCountry}
            onSelectCountry={handleSelectCountry}
            onTuneCountryRadio={handleTuneCountryRadio}
            activeChartSongs={activeIso2 ? liveCharts[activeIso2] : undefined}
            isLoadingChart={Boolean(activeIso2 && loadingChartIso2 === activeIso2)}
          />

          {/* QOL #63: continent breakdown horizontal stacked share bar */}
          {continentShares.length > 0 && (
            <section
              aria-label="Continent breakdown"
              className="border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4 space-y-2.5"
              style={{ borderRadius: "var(--theme-radius)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--foreground)]">
                  <span>Regional share</span>
                  <span className="text-[10px] text-[var(--text-subtle)]">
                    · {activeRangeMeta.windowNote}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-[var(--text-muted)]" aria-live="polite">
                  {activeRegionItem
                    ? `${activeRegionItem.region}: ${activeRegionItem.listens.toLocaleString()} listens (${activeRegionItem.sharePct}%)`
                    : `${totalContinentListens.toLocaleString()} listens across ${continentShares.length} regions`}
                </span>
              </div>

              <div
                className="flex h-3 w-full overflow-hidden border border-[var(--border-subtle)] bg-[var(--surface-inset)]"
                style={{ borderRadius: "var(--theme-radius)" }}
                role="img"
                aria-label={`Regional listening share: ${continentShares.map((c) => `${c.region} ${c.sharePct}%`).join(", ")}`}
              >
                {continentShares.map((item, idx) => {
                  const swatch = CONTINENT_SWATCHES[idx % CONTINENT_SWATCHES.length];
                  const isDimmed = hoveredRegion !== null && hoveredRegion !== item.region;
                  const tooltip = `${item.region}: ${item.listens.toLocaleString()} listens (${item.sharePct}%)`;
                  return (
                    <button
                      key={item.region}
                      type="button"
                      title={tooltip}
                      aria-label={tooltip}
                      onMouseEnter={() => setHoveredRegion(item.region)}
                      onMouseLeave={() => setHoveredRegion(null)}
                      onFocus={() => setHoveredRegion(item.region)}
                      onBlur={() => setHoveredRegion(null)}
                      className="h-full border-0 p-0 cursor-pointer transition-opacity focus-ring"
                      style={{
                        width: `${Math.max(item.sharePct, item.listens > 0 ? 0.6 : 0)}%`,
                        backgroundColor: swatch,
                        opacity: isDimmed ? 0.35 : 1,
                      }}
                    />
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {continentShares.map((item, idx) => {
                  const swatch = CONTINENT_SWATCHES[idx % CONTINENT_SWATCHES.length];
                  const isActive = hoveredRegion === item.region;
                  const tooltip = `${item.region}: ${item.listens.toLocaleString()} listens (${item.sharePct}%)`;
                  return (
                    <button
                      key={item.region}
                      type="button"
                      title={tooltip}
                      onMouseEnter={() => setHoveredRegion(item.region)}
                      onMouseLeave={() => setHoveredRegion(null)}
                      onFocus={() => setHoveredRegion(item.region)}
                      onBlur={() => setHoveredRegion(null)}
                      onClick={() =>
                        setHoveredRegion((cur) => (cur === item.region ? null : item.region))
                      }
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 border font-mono text-[10px] cursor-pointer motion-hover focus-ring ${
                        isActive
                          ? "border-music-accent text-[var(--foreground)] bg-[var(--surface-inset)]"
                          : "border-[var(--border-subtle)] text-[var(--text-muted)] bg-transparent hover:border-[var(--border)]"
                      }`}
                      style={{ borderRadius: "var(--theme-radius)" }}
                    >
                      <span
                        className="w-2 h-2 shrink-0 inline-block"
                        style={{ backgroundColor: swatch, borderRadius: "1px" }}
                        aria-hidden="true"
                      />
                      <span>{item.region}</span>
                      <span className="text-[var(--text-subtle)]">{item.sharePct}%</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === "neighbors" && (
        <TasteNeighborsGraph
          graph={data.neighbors}
          onExploreUser={handleExploreUser}
          isLoadingUser={isLoadingNeighbors}
          defaultUserHint={config.listenbrainzUsername}
        />
      )}

      {activeTab === "colisten" && (
        <CoListeningGraph
          graph={data.coListening}
          onOpenSearchArtist={onOpenSearchArtist}
        />
      )}

      {activeTab === "radio" && (
        <RadioInsightsPanel
          radioCountryIso2={radioCountry?.iso2}
          radioCountryName={radioCountry?.name}
          onClearRadioCountry={() => setRadioCountry(null)}
          overview={overview}
          streamLogEntries={streamLogEntries}
          rangeLabel={rangeLabel}
          onOpenProfile={onOpenProfile}
          onOpenSearchArtist={onOpenSearchArtist}
        />
      )}
      </div>

      <p className="font-mono text-[10px] text-[var(--text-faint)] pt-1">
        Public data powered by ListenBrainz, ListenBrainz Labs, Apple RSS v2, and Radio Browser (no API keys required). Artist map reflects artist origin, not listener location.
      </p>
    </div>
  );
};
