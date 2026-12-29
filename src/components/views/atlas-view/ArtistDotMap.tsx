"use client";

import React, { useMemo, useState } from "react";
import { Radio, Music2, ExternalLink } from "lucide-react";
import {
  ATLAS_CODE_ALPHABET,
  ATLAS_COUNTRY_CODES,
  ATLAS_COUNTRY_META,
  ATLAS_DOT_GRID,
  ATLAS_GRID_COLS,
  ATLAS_GRID_ROWS,
} from "@/lib/atlas-map-data";
import type { AtlasChartSong, AtlasCountry } from "@/lib/atlas-types";

interface ArtistDotMapProps {
  countries: AtlasCountry[];
  countryCharts: Record<string, AtlasChartSong[]>;
  selectedCode: string;
  onSelectCountry: (code: string) => void;
  onTuneCountryRadio: (iso2: string, countryName: string) => void;
  activeChartSongs?: AtlasChartSong[];
  isLoadingChart?: boolean;
}

const STEP = 9;
const PAD = 10;
const SVG_W = ATLAS_GRID_COLS * STEP + PAD * 2;
const SVG_H = ATLAS_GRID_ROWS * STEP + PAD * 2;

export const ArtistDotMap: React.FC<ArtistDotMapProps> = ({
  countries,
  countryCharts,
  selectedCode,
  onSelectCountry,
  onTuneCountryRadio,
  activeChartSongs,
  isLoadingChart = false,
}) => {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const byCode = useMemo(() => {
    const map = new Map<string, AtlasCountry>();
    for (const c of countries) map.set(c.code, c);
    return map;
  }, [countries]);

  const maxLog = useMemo(() => {
    const max = Math.max(1, ...countries.map((c) => c.listens));
    return Math.log10(max + 1);
  }, [countries]);

  const activeCode = hoveredCode || selectedCode || countries[0]?.code || "USA";
  const activeCountry = byCode.get(activeCode) || countries[0];
  const chartIso2 = activeCountry?.iso2 || ATLAS_COUNTRY_META[activeCode]?.iso2 || "";
  const chartSongs =
    activeChartSongs && activeChartSongs.length > 0
      ? activeChartSongs
      : chartIso2
        ? countryCharts[chartIso2] || []
        : [];

  const dots = useMemo(() => {
    const out: Array<{ x: number; y: number; code: string | null; listens: number }> = [];
    for (let r = 0; r < ATLAS_GRID_ROWS; r++) {
      const row = ATLAS_DOT_GRID[r];
      for (let c = 0; c < ATLAS_GRID_COLS; c++) {
        const ch = row[c];
        if (ch === ".") continue;
        const x = PAD + c * STEP + STEP / 2;
        const y = PAD + r * STEP + STEP / 2;
        if (ch === "_") {
          out.push({ x, y, code: null, listens: 0 });
        } else {
          const idx = ATLAS_CODE_ALPHABET.indexOf(ch);
          const iso3 = idx >= 0 ? ATLAS_COUNTRY_CODES[idx] : null;
          const country = iso3 ? byCode.get(iso3) : undefined;
          out.push({
            x,
            y,
            code: country ? iso3 : null,
            listens: country ? country.listens : 0,
          });
        }
      }
    }
    return out;
  }, [byCode]);

  const topMaxListens = activeCountry?.topArtists[0]?.listens || 1;

  return (
    <div className="space-y-4">
      {/* Dot-matrix world map */}
      <div
        className="border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4"
        style={{ borderRadius: "var(--theme-radius)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div>
            <span className="font-mono text-[12px] text-[var(--foreground)]">
              Artist origin density
            </span>
            <span className="font-mono text-[10px] text-[var(--text-subtle)] ml-2">
              {countries.length} countries mapped · click any lit dot
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono text-[10px] text-[var(--text-subtle)]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{ backgroundColor: "var(--text-ghost)" }}
              />
              No data
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full inline-block opacity-45"
                style={{ backgroundColor: "var(--data-ink)" }}
              />
              Active
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{ backgroundColor: "var(--music-accent)" }}
              />
              Top hub
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label="Dot matrix world map of artist origins"
        >
          {dots.map((d, i) => {
            if (!d.code) {
              return (
                <circle
                  key={i}
                  cx={d.x}
                  cy={d.y}
                  r={1.7}
                  fill="var(--text-muted)"
                  opacity={0.22}
                />
              );
            }
            const intensity = Math.max(0.24, Math.log10(d.listens + 1) / maxLog);
            const isActive = d.code === activeCode;
            return (
              <circle
                key={i}
                cx={d.x}
                cy={d.y}
                r={isActive ? 3.6 : 1.9 + intensity * 1.45}
                fill={isActive ? "var(--music-accent)" : "var(--data-ink)"}
                opacity={isActive ? 1 : 0.25 + intensity * 0.72}
                className="cursor-pointer transition-opacity duration-100"
                onMouseEnter={() => setHoveredCode(d.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onClick={() => onSelectCountry(d.code!)}
              >
                <title>
                  {`${ATLAS_COUNTRY_META[d.code]?.name || d.code}: ${d.listens.toLocaleString()} listens`}
                </title>
              </circle>
            );
          })}

          {/* Overlay hub rings so small island nations (PRI, JAM, TWN, ISR) stay clickable */}
          {countries.map((c) => {
            const meta = ATLAS_COUNTRY_META[c.code];
            if (!meta) return null;
            const x = PAD + meta.gx * STEP + STEP / 2;
            const y = PAD + meta.gy * STEP + STEP / 2;
            const isSelected = c.code === activeCode;
            if (!isSelected && !["PRI", "JAM", "TWN", "ISR", "ISL", "KOR", "JPN", "GBR"].includes(c.code)) {
              return null;
            }
            return (
              <g
                key={c.code}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCode(c.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onClick={() => onSelectCountry(c.code)}
              >
                <circle
                  cx={x}
                  cy={y}
                  r={isSelected ? 7.5 : 4.2}
                  fill="none"
                  stroke={isSelected ? "var(--foreground)" : "var(--data-ink)"}
                  strokeWidth={isSelected ? 1.4 : 0.9}
                  opacity={isSelected ? 0.95 : 0.55}
                />
                {isSelected && (
                  <text
                    x={x}
                    y={y - 10}
                    textAnchor="middle"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                    fill="var(--foreground)"
                    stroke="var(--surface)"
                    strokeWidth={3.5}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    style={{ pointerEvents: "none" }}
                  >
                    {meta.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* Quick country pills */}
        <div className="flex flex-wrap gap-1.5 mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
          {countries.slice(0, 12).map((c) => {
            const isSel = c.code === activeCode;
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => onSelectCountry(c.code)}
                className={`font-mono text-[10px] px-2 py-0.5 border cursor-pointer motion-hover focus-ring ${
                  isSel
                    ? "border-music-accent text-music-accent bg-[var(--surface-inset)]"
                    : "border-[var(--border)] text-[var(--text-subtle)] hover:text-[var(--foreground)] hover:border-[var(--border-hover)] bg-transparent"
                }`}
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Country Inspector + Live Apple Chart */}
      {activeCountry && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Top artists originating here */}
          <div
            className="border border-[var(--border)] bg-[var(--surface)] p-3.5"
            style={{ borderRadius: "var(--theme-radius)" }}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div>
                <div className="font-display text-[15px] text-[var(--foreground)]">
                  {activeCountry.name}
                </div>
                <div className="font-mono text-[10px] text-[var(--text-subtle)] tabular-nums">
                  {activeCountry.listens.toLocaleString()} listens · {activeCountry.artists.toLocaleString()} artists
                </div>
              </div>
              {chartIso2 && (
                <button
                  type="button"
                  onClick={() => onTuneCountryRadio(chartIso2, activeCountry.name)}
                  className="inline-flex items-center gap-1.5 font-mono text-[10px] px-2.5 py-1 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-music-accent hover:text-music-accent bg-[var(--surface-inset)] cursor-pointer motion-hover focus-ring shrink-0"
                  style={{ borderRadius: "var(--theme-radius)" }}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Live radio</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {activeCountry.topArtists.map((artist, i) => {
                const pct = Math.max(4, Math.round((artist.listens / topMaxListens) * 100));
                return (
                  <div key={`${artist.name}-${i}`}>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-[var(--foreground)] truncate">
                        <span className="text-[var(--text-dim)] mr-2 tabular-nums">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        {artist.name}
                      </span>
                      <span className="text-[var(--text-muted)] tabular-nums shrink-0">
                        {artist.listens.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-[3px] bg-[var(--surface-skeleton)] mt-1 overflow-hidden">
                      <div
                        className="h-full bg-[var(--data-ink)]"
                        style={{ width: `${pct}%`, opacity: 1 - i * 0.14 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Apple RSS v2 Country Chart */}
          <div
            className="border border-[var(--border)] bg-[var(--surface)] p-3.5"
            style={{ borderRadius: "var(--theme-radius)" }}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
                <Music2 className="w-3.5 h-3.5 text-music-accent" />
                <span>Top songs right now · {activeCountry.name}</span>
              </div>
              <span className="font-mono text-[10px] text-[var(--text-faint)]">
                Apple RSS
              </span>
            </div>

            {isLoadingChart && chartSongs.length === 0 ? (
              <div className="space-y-2 py-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-4 bg-[var(--surface-skeleton)] animate-pulse" />
                ))}
              </div>
            ) : chartSongs.length > 0 ? (
              <div className="divide-y divide-[var(--border-subtle)]">
                {chartSongs.slice(0, 6).map((song, idx) => (
                  <div key={`${song.name}-${idx}`} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0 flex items-baseline gap-2">
                      <span className="font-mono text-[10px] text-[var(--text-dim)] tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <div className="font-sans text-[12px] text-[var(--foreground)] truncate">
                          {song.name}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--text-subtle)] truncate">
                          {song.artist}
                        </div>
                      </div>
                    </div>
                    {song.url && (
                      <a
                        href={song.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--text-faint)] hover:text-music-accent shrink-0 focus-ring"
                        aria-label={`Open ${song.name}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="font-mono text-[11px] text-[var(--text-subtle)] py-6 text-center">
                Live song chart not available for {activeCountry.name}. Click another country or tune into its live radio!
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
