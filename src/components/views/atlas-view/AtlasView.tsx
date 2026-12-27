"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Globe, Users, Network, Radio, RefreshCw } from "lucide-react";
import { ATLAS_FALLBACK_DATA } from "@/lib/atlas-fallback";
import type { AtlasChartSong, AtlasPayload, AtlasRange } from "@/lib/atlas-types";
import type { OverviewData, StreamLogItem } from "@/lib/types";
import type { ProfileTarget } from "@/lib/search-types";
import { useConfig } from "@/context/ConfigContext";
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

  const selectedObj = data.countries.find((c) => c.code === selectedCountry);
  const activeIso2 = selectedObj?.iso2 || "";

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

        <div className="flex items-center gap-2 font-mono text-[10px]">
          {activeTab === "map" && (
            <div className="inline-flex border border-[var(--border)]" style={{ borderRadius: "var(--theme-radius)" }}>
              {(["month", "all_time"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-2 py-0.5 border-0 cursor-pointer motion-hover focus-ring ${
                    range === r
                      ? "bg-[var(--surface-inset)] text-music-accent"
                      : "bg-transparent text-[var(--text-subtle)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {r === "month" ? "Month" : "All time"}
                </button>
              ))}
            </div>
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

      {/* Active sub-view */}
      <div data-cipher-section>
      {activeTab === "map" && (
        <ArtistDotMap
          countries={data.countries}
          countryCharts={data.countryCharts}
          selectedCode={selectedCountry}
          onSelectCountry={handleSelectCountry}
          onTuneCountryRadio={handleTuneCountryRadio}
          activeChartSongs={activeIso2 ? liveCharts[activeIso2] : undefined}
          isLoadingChart={Boolean(activeIso2 && loadingChartIso2 === activeIso2)}
        />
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
