"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  calendarYears,
  clipSelectionToYear,
  calendarThresholds,
  calendarLevel,
  isSelectableDate,
  monthSelection,
  yearSelection,
  normalizeSelection,
  selectionContourPath,
  weekColumns,
  monthStartColumns,
  type CalendarData,
  type CalendarSelection,
} from "@/lib/calendar";
import type { TastePhase, TastePhasesData } from "@/lib/taste/types";
import {
  clampTasteLevel,
  desktopRibbon,
  formatTasteDateSpan,
  hasTastePhases,
  mobileRibbon,
  phasesAtLevel,
  phaseSelection,
  selectedPhaseId,
  tasteLevelLabel,
  tasteLevelShortLabel,
  tasteRow,
  type DesktopRibbonPiece,
  type MobileRibbonPiece,
  type TasteTone,
} from "@/lib/taste/view";
import { TastePhaseCards } from "@/components/views/TastePhaseCards";
import { phaseScrollTarget } from "@/lib/phase-scroll";
import { scrollBehavior } from "@/lib/motion";
import {
  DEFAULT_QOL_PREFS,
  QOL_PREFS_EVENT,
  QOL_PREFS_STORAGE_KEY,
  applyVisualPrefsToDom,
  loadQolPrefs,
  updateQolPrefs,
  type CalendarMetric,
  type HeatmapPalette,
  type QolPrefs,
} from "@/lib/qol-prefs";
import { computeStreakLeaderboard, findOnThisDayEntries } from "@/lib/qol-utils";

const HEATMAP_PALETTE_RAMPS: Record<Exclude<HeatmapPalette, "theme">, readonly [string, string, string, string]> = {
  viridis: ["#482878", "#26828e", "#35b779", "#fde725"],
  cividis: ["#2d406b", "#5c6f7a", "#a39a65", "#ffea46"],
};

const METRIC_OPTIONS: readonly { id: CalendarMetric; label: string }[] = [
  { id: "plays", label: "Plays" },
  { id: "minutes", label: "Minutes" },
  { id: "artists", label: "Artists" },
  { id: "discoveries", label: "Discoveries" },
];

const PALETTE_OPTIONS: readonly { id: HeatmapPalette; label: string }[] = [
  { id: "theme", label: "Theme" },
  { id: "viridis", label: "Viridis" },
  { id: "cividis", label: "Cividis" },
];

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function getHeatmapCellColor(level: number, palette: HeatmapPalette): string | undefined {
  if (palette === "theme" || level <= 0) return undefined;
  const ramp = HEATMAP_PALETTE_RAMPS[palette];
  return ramp[Math.min(3, Math.max(0, level - 1))];
}

function useSafeQolPrefs(): [
  QolPrefs,
  (patch: Partial<QolPrefs> | ((prev: QolPrefs) => QolPrefs)) => void,
] {
  const [prefs, setPrefs] = useState<QolPrefs>(DEFAULT_QOL_PREFS);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const initial = loadQolPrefs();
    setPrefs(initial);
    applyVisualPrefsToDom(initial);

    if (typeof window.addEventListener !== "function") return;
    const onChange = (ev: Event) => {
      const detail = (ev as CustomEvent<QolPrefs>).detail;
      const next = detail ?? loadQolPrefs();
      setPrefs(next);
      applyVisualPrefsToDom(next);
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === QOL_PREFS_STORAGE_KEY) {
        const next = loadQolPrefs();
        setPrefs(next);
        applyVisualPrefsToDom(next);
      }
    };
    window.addEventListener(QOL_PREFS_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      if (typeof window.removeEventListener === "function") {
        window.removeEventListener(QOL_PREFS_EVENT, onChange);
        window.removeEventListener("storage", onStorage);
      }
    };
  }, []);

  const update = useCallback(
    (patch: Partial<QolPrefs> | ((prev: QolPrefs) => QolPrefs)) => {
      const next = updateQolPrefs(patch);
      setPrefs(next);
      applyVisualPrefsToDom(next);
    },
    [],
  );

  return [prefs, update];
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const CalendarLegend: React.FC = () => {
  return (
    <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#5A5A55] select-none">
      <span>Less</span>
      <div className="flex items-center gap-[3px]">
        <div className="w-[10px] h-[10px] rounded-[1px] calendar-level-0" title="0 plays" />
        <div className="w-[10px] h-[10px] rounded-[1px] calendar-level-1" title="Level 1" />
        <div className="w-[10px] h-[10px] rounded-[1px] calendar-level-2" title="Level 2" />
        <div className="w-[10px] h-[10px] rounded-[1px] calendar-level-3" title="Level 3" />
        <div className="w-[10px] h-[10px] rounded-[1px] calendar-level-4" title="Level 4" />
      </div>
      <span>More</span>
    </div>
  );
};

interface YearRibbonData {
  desktop: DesktopRibbonPiece[];
  mobile: MobileRibbonPiece[];
  phaseById: Map<string, { phase: TastePhase; tone: TasteTone }>;
}

function formatRibbonPhaseLabel(phase: TastePhase): string {
  const span = formatTasteDateSpan(phase.start, phase.end);
  if (phase.isGap) {
    return `${span} \u00B7 ${phase.plays > 0 ? "Low activity" : "No data"}`;
  }
  const topArtist = phase.topArtists[0]?.name;
  return topArtist ? `${span} \u00B7 ${topArtist}` : span;
}

function rampEndColor(
  phaseId: string | undefined,
  phaseById: Map<string, { phase: TastePhase; tone: TasteTone }>,
  selectedId: string | null,
): string {
  if (!phaseId) return "transparent";
  if (phaseId === selectedId) return "var(--music-accent)";
  const meta = phaseById.get(phaseId);
  if (!meta) return "transparent";
  return meta.tone === "b" ? "var(--taste-tone-b)" : "var(--taste-tone-a)";
}

const DESKTOP_CONTOUR_CELL = 14;
const DESKTOP_CONTOUR_GAP = 3;
const MOBILE_CONTOUR_CELL_W = 25;
const MOBILE_CONTOUR_CELL_H = 10;
const MOBILE_CONTOUR_GAP = 2;

interface YearMonthMeta {
  monthNum: number;
  label: string;
  selection: CalendarSelection;
  maxDays: number;
}

export interface YearDayGridComparisonProps {
  year: number;
  firstDate: string | null;
  today: string;
  clippedSelection: CalendarSelection | null;
  hasActiveSelection: boolean;
  dayCounts: Map<string, number>;
  thresholds: [number, number, number];
  palette?: HeatmapPalette;
}

export function areYearDayGridPropsEqual(
  prev: YearDayGridComparisonProps,
  next: YearDayGridComparisonProps,
): boolean {
  if (prev.year !== next.year) return false;
  if (prev.firstDate !== next.firstDate) return false;
  if (prev.today !== next.today) return false;
  if (prev.hasActiveSelection !== next.hasActiveSelection) return false;
  if (prev.dayCounts !== next.dayCounts) return false;
  if ((prev.palette ?? "theme") !== (next.palette ?? "theme")) return false;
  if (
    prev.thresholds[0] !== next.thresholds[0] ||
    prev.thresholds[1] !== next.thresholds[1] ||
    prev.thresholds[2] !== next.thresholds[2]
  ) {
    return false;
  }

  const pSel = prev.clippedSelection;
  const nSel = next.clippedSelection;
  if (pSel === null && nSel === null) return true;
  if (pSel === null || nSel === null) return false;
  return pSel.from === nSel.from && pSel.to === nSel.to;
}

interface YearMobileRibbonProps {
  ribbon: YearRibbonData | null;
  selectedPhaseId: string | null;
  onSelectPhase: (phase: TastePhase) => void;
}

const YearMobileRibbon = React.memo<YearMobileRibbonProps>(
  function YearMobileRibbon({ ribbon, selectedPhaseId, onSelectPhase }) {
    if (ribbon === null) return null;

    return (
      <div
        className="grid gap-[2px] items-center w-full mb-1"
        style={{ gridTemplateColumns: "18px 1fr" }}
      >
        <div />
        <div className="relative h-[8px] w-full">
          {ribbon.mobile.map((piece, idx) => {
            const posStyle: React.CSSProperties = {
              left: `${piece.leftPct}%`,
              width: `calc(${piece.widthPct}% - 1.5px)`,
            };
            if (piece.kind === "phase" && piece.phaseId) {
              const meta = ribbon.phaseById.get(piece.phaseId);
              const isSelected = piece.phaseId === selectedPhaseId;
              const label = meta
                ? formatRibbonPhaseLabel(meta.phase)
                : "Select Taste Phase";
              const toneClass = isSelected
                ? "bg-music-accent"
                : piece.tone === "b"
                  ? "taste-tone-b"
                  : "taste-tone-a";
              return (
                <button
                  key={`m-phase-${piece.phaseId}-${idx}`}
                  type="button"
                  data-taste-ribbon="phase"
                  onClick={() => meta && onSelectPhase(meta.phase)}
                  style={posStyle}
                  title={label}
                  aria-label={label}
                  className={`absolute top-0 h-[8px] rounded-[2px] border-0 p-0 cursor-pointer motion-hover hover:brightness-125 focus-ring hit-area-y ${toneClass}`}
                />
              );
            }
            if (piece.kind === "gap" && piece.phaseId) {
              const meta = ribbon.phaseById.get(piece.phaseId);
              const isSelected = piece.phaseId === selectedPhaseId;
              const label = meta
                ? formatRibbonPhaseLabel(meta.phase)
                : "Select gap";
              return (
                <button
                  key={`m-gap-${piece.phaseId}-${idx}`}
                  type="button"
                  data-taste-ribbon="gap"
                  onClick={() => meta && onSelectPhase(meta.phase)}
                  style={posStyle}
                  title={label}
                  aria-label={label}
                  className={`absolute top-0 h-[8px] rounded-[2px] border-0 p-0 cursor-pointer motion-hover hover:brightness-125 focus-ring hit-area-y ${
                    isSelected ? "bg-music-accent" : "taste-gap"
                  }`}
                />
              );
            }
            if (piece.kind === "ramp") {
              const fromColor = rampEndColor(
                piece.from,
                ribbon.phaseById,
                selectedPhaseId,
              );
              const toColor = rampEndColor(
                piece.to,
                ribbon.phaseById,
                selectedPhaseId,
              );
              return (
                <div
                  key={`m-ramp-${idx}`}
                  aria-hidden="true"
                  style={{
                    ...posStyle,
                    background: `linear-gradient(90deg, ${fromColor}, ${toColor})`,
                  }}
                  className="absolute top-0 h-[8px] rounded-[2px] pointer-events-none"
                />
              );
            }
            return null;
          })}
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.ribbon === next.ribbon && prev.selectedPhaseId === next.selectedPhaseId,
);

interface YearDesktopRibbonProps {
  numCols: number;
  ribbon: YearRibbonData | null;
  selectedPhaseId: string | null;
  onSelectPhase: (phase: TastePhase) => void;
}

const YearDesktopRibbon = React.memo<YearDesktopRibbonProps>(
  function YearDesktopRibbon({ numCols, ribbon, selectedPhaseId, onSelectPhase }) {
    if (ribbon === null) return null;

    return (
      <div
        className="grid h-[10px] mb-1 select-none"
        style={{
          gridTemplateColumns: `20px repeat(${numCols}, minmax(0, 1fr))`,
          gap: "3px",
        }}
      >
        {ribbon.desktop.map((piece, idx) => {
          const gridStyle: React.CSSProperties = {
            gridRow: 1,
            gridColumn: `${piece.colStart + 2} / ${piece.colEnd + 3}`,
          };
          if (piece.kind === "phase" && piece.phaseId) {
            const meta = ribbon.phaseById.get(piece.phaseId);
            const isSelected = piece.phaseId === selectedPhaseId;
            const label = meta
              ? formatRibbonPhaseLabel(meta.phase)
              : "Select Taste Phase";
            const toneClass = isSelected
              ? "bg-music-accent"
              : piece.tone === "b"
                ? "taste-tone-b"
                : "taste-tone-a";
            return (
              <button
                key={`d-phase-${piece.phaseId}-${idx}`}
                type="button"
                data-taste-ribbon="phase"
                onClick={() => meta && onSelectPhase(meta.phase)}
                style={gridStyle}
                title={label}
                aria-label={label}
                className={`h-[10px] w-full rounded-[2px] border-0 p-0 cursor-pointer motion-hover hover:brightness-125 focus-ring ${toneClass}`}
              />
            );
          }
          if (piece.kind === "gap" && piece.phaseId) {
            const meta = ribbon.phaseById.get(piece.phaseId);
            const isSelected = piece.phaseId === selectedPhaseId;
            const label = meta
              ? formatRibbonPhaseLabel(meta.phase)
              : "Select gap";
            return (
              <button
                key={`d-gap-${piece.phaseId}-${idx}`}
                type="button"
                data-taste-ribbon="gap"
                onClick={() => meta && onSelectPhase(meta.phase)}
                style={gridStyle}
                title={label}
                aria-label={label}
                className={`h-[10px] w-full rounded-[2px] border-0 p-0 cursor-pointer motion-hover hover:brightness-125 focus-ring ${
                  isSelected ? "bg-music-accent" : "taste-gap"
                }`}
              />
            );
          }
          if (piece.kind === "ramp") {
            const fromColor = rampEndColor(
              piece.from,
              ribbon.phaseById,
              selectedPhaseId,
            );
            const toColor = rampEndColor(
              piece.to,
              ribbon.phaseById,
              selectedPhaseId,
            );
            return (
              <div
                key={`d-ramp-${piece.colStart}-${idx}`}
                aria-hidden="true"
                style={{
                  ...gridStyle,
                  background: `linear-gradient(90deg, ${fromColor}, ${toColor})`,
                }}
                className="h-[10px] w-full rounded-[2px] pointer-events-none"
              />
            );
          }
          return null;
        })}
      </div>
    );
  },
  (prev, next) =>
    prev.numCols === next.numCols &&
    prev.ribbon === next.ribbon &&
    prev.selectedPhaseId === next.selectedPhaseId,
);

interface YearMobileDayGridProps extends YearDayGridComparisonProps {
  months: YearMonthMeta[];
  onSelectMonth: (year: number, month: number) => void;
}

const YearMobileDayGrid = React.memo<YearMobileDayGridProps>(
  function YearMobileDayGrid({
    year,
    firstDate,
    today,
    clippedSelection,
    hasActiveSelection,
    dayCounts,
    thresholds,
    palette = "theme",
    months,
    onSelectMonth,
  }) {
    const yearStr = String(year).padStart(4, "0");

    const mobileContourPath = useMemo(() => {
      if (!hasActiveSelection || clippedSelection === null) return "";
      return selectionContourPath({
        cols: months.length,
        rows: 31,
        cellWidth: MOBILE_CONTOUR_CELL_W,
        cellHeight: MOBILE_CONTOUR_CELL_H,
        gap: MOBILE_CONTOUR_GAP,
        radius: 2,
        isSelected: (mIdx, dayIdx) => {
          if (mIdx < 0 || mIdx >= months.length) return false;
          const dNum = dayIdx + 1;
          const m = months[mIdx];
          if (dNum < 1 || dNum > m.maxDays) return false;
          const key = `${yearStr}-${String(m.monthNum).padStart(2, "0")}-${String(dNum).padStart(2, "0")}`;
          return (
            isSelectableDate(key, firstDate, today) &&
            key >= clippedSelection.from &&
            key <= clippedSelection.to
          );
        },
      });
    }, [hasActiveSelection, clippedSelection, months, yearStr, firstDate, today]);

    return (
      <>
        {/* Top row: spacer + 12 month buttons */}
        <div
          className="grid gap-[2px] items-center w-full mb-[2px]"
          style={{ gridTemplateColumns: "18px repeat(12, minmax(0, 1fr))" }}
        >
          <div />
          {months.map((month) => {
            const isDisabled =
              firstDate === null ||
              month.selection.to < firstDate ||
              month.selection.from > today;
            return (
              <button
                key={month.monthNum}
                type="button"
                disabled={isDisabled}
                onClick={() => onSelectMonth(year, month.monthNum)}
                className="font-display text-[10px] text-[#5A5A55] font-medium py-1 text-center hover:text-music-accent motion-hover focus-ring disabled:opacity-20 disabled:pointer-events-none disabled:cursor-not-allowed bg-transparent border-0 cursor-pointer"
                title={
                  isDisabled
                    ? `No data for ${month.label} ${year}`
                    : `Select ${month.label} ${year}`
                }
              >
                {month.label}
              </button>
            );
          })}
        </div>

        {/* 31 Day rows + SVG contour overlay */}
        <div
          className="relative grid gap-[2px] items-center w-full"
          style={{ gridTemplateColumns: "18px repeat(12, minmax(0, 1fr))" }}
        >
          {Array.from({ length: 31 }, (_, dayIdx) => {
            const dayNum = dayIdx + 1;
            const isLabelDay =
              dayNum === 1 || dayNum === 10 || dayNum === 20 || dayNum === 30;

            return (
              <React.Fragment key={dayNum}>
                <div className="h-[10px] leading-[10px] text-[10px] text-[#5A5A55] text-right pr-[3px] select-none font-mono">
                  {isLabelDay ? dayNum : ""}
                </div>
                {months.map((month) => {
                  if (dayNum > month.maxDays) {
                    return (
                      <div
                        key={`empty-${month.monthNum}-${dayNum}`}
                        className="h-[10px] w-full rounded-[1px] opacity-[0.12] pointer-events-none"
                      />
                    );
                  }
                  const mStr = String(month.monthNum).padStart(2, "0");
                  const dStr = String(dayNum).padStart(2, "0");
                  const dateKey = `${yearStr}-${mStr}-${dStr}`;
                  const selectable = isSelectableDate(dateKey, firstDate, today);
                  if (!selectable) {
                    return (
                      <div
                        key={dateKey}
                        className="h-[10px] w-full rounded-[1px] opacity-[0.12] pointer-events-none"
                      />
                    );
                  }

                  const count = dayCounts.get(dateKey) ?? 0;
                  const level = calendarLevel(count, thresholds);
                  const isSelected =
                    clippedSelection !== null &&
                    dateKey >= clippedSelection.from &&
                    dateKey <= clippedSelection.to;

                  const opacityClass =
                    hasActiveSelection && !isSelected ? "opacity-40" : "opacity-100";
                  const inRangeClass =
                    hasActiveSelection && isSelected ? "calendar-in-range" : "";

                  const paletteColor = getHeatmapCellColor(level, palette);

                  return (
                    <div
                      key={dateKey}
                      data-date={dateKey}
                      title={`${dateKey} · ${count} plays`}
                      className={`h-[10px] w-full rounded-[1px] calendar-level-${level} ${opacityClass} ${inRangeClass} cursor-pointer transition-[opacity,box-shadow] duration-75 group-data-[dragging=true]:transition-none`}
                      style={
                        paletteColor
                          ? { touchAction: "pan-y", backgroundColor: paletteColor }
                          : { touchAction: "pan-y" }
                      }
                    />
                  );
                })}
              </React.Fragment>
            );
          })}
          {mobileContourPath && (
            <svg
              data-selection-contour="true"
              aria-hidden="true"
              viewBox={`0 0 ${months.length * (MOBILE_CONTOUR_CELL_W + MOBILE_CONTOUR_GAP) - MOBILE_CONTOUR_GAP} ${31 * (MOBILE_CONTOUR_CELL_H + MOBILE_CONTOUR_GAP) - MOBILE_CONTOUR_GAP}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute top-0 right-0 bottom-0 z-10 overflow-visible"
              style={{ left: "20px", width: "calc(100% - 20px)", height: "100%" }}
            >
              <path
                d={mobileContourPath}
                fill="none"
                stroke="rgba(237, 237, 232, 0.82)"
                strokeWidth="1.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
        </div>
      </>
    );
  },
  areYearDayGridPropsEqual,
);

interface YearDesktopDayGridProps extends YearDayGridComparisonProps {
  cols: (string | null)[][];
  monthCols: number[];
  months: YearMonthMeta[];
  onSelectMonth: (year: number, month: number) => void;
}

const YearDesktopDayGrid = React.memo<YearDesktopDayGridProps>(
  function YearDesktopDayGrid({
    year,
    firstDate,
    today,
    clippedSelection,
    hasActiveSelection,
    dayCounts,
    thresholds,
    palette = "theme",
    cols,
    monthCols,
    months,
    onSelectMonth,
  }) {
    const numCols = cols.length;

    const desktopContourPath = useMemo(() => {
      if (!hasActiveSelection || clippedSelection === null) return "";
      return selectionContourPath({
        cols: numCols,
        rows: 7,
        cellWidth: DESKTOP_CONTOUR_CELL,
        cellHeight: DESKTOP_CONTOUR_CELL,
        gap: DESKTOP_CONTOUR_GAP,
        radius: 3,
        isSelected: (cIdx, rIdx) => {
          if (cIdx < 0 || cIdx >= numCols || rIdx < 0 || rIdx >= 7) return false;
          const key = cols[cIdx][rIdx];
          if (!key) return false;
          return (
            isSelectableDate(key, firstDate, today) &&
            key >= clippedSelection.from &&
            key <= clippedSelection.to
          );
        },
      });
    }, [hasActiveSelection, clippedSelection, numCols, cols, firstDate, today]);

    return (
      <>
        {/* Desktop Month Header Row */}
        <div
          className="grid items-center mb-1 text-[10px] text-[#5A5A55] font-mono select-none"
          style={{
            gridTemplateColumns: `20px repeat(${numCols}, minmax(0, 1fr))`,
            gap: "3px",
          }}
        >
          <div />
          {months.map((month, m) => {
            const colIndex = monthCols[m];
            const isDisabled =
              firstDate === null ||
              month.selection.to < firstDate ||
              month.selection.from > today;
            return (
              <button
                key={month.monthNum}
                type="button"
                disabled={isDisabled}
                onClick={() => onSelectMonth(year, month.monthNum)}
                style={{ gridColumnStart: colIndex + 2 }}
                className="font-display text-[10px] text-[#5A5A55] hover:text-music-accent motion-hover focus-ring disabled:opacity-20 disabled:pointer-events-none disabled:cursor-not-allowed whitespace-nowrap overflow-visible text-left p-0 bg-transparent border-0 cursor-pointer"
                title={
                  isDisabled
                    ? `No data for ${month.label} ${year}`
                    : `Select ${month.label} ${year}`
                }
              >
                {month.label}
              </button>
            );
          })}
        </div>

        {/* Desktop Grid (Weekdays M/W/F + Cells sharing the same row tracks) */}
        <div
          className="grid select-none"
          style={{
            gridTemplateColumns: `20px repeat(${numCols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(7, minmax(0, 1fr))`,
            gap: "3px",
          }}
        >
          {/* Weekday labels in column 1 aligned to rows 2, 4, 6 (M, W, F) */}
          <div
            style={{ gridColumn: 1, gridRow: 2 }}
            className="text-[10px] text-[#5A5A55] text-right font-mono select-none flex items-center justify-end leading-none pr-[3px]"
          >
            M
          </div>
          <div
            style={{ gridColumn: 1, gridRow: 4 }}
            className="text-[10px] text-[#5A5A55] text-right font-mono select-none flex items-center justify-end leading-none pr-[3px]"
          >
            W
          </div>
          <div
            style={{ gridColumn: 1, gridRow: 6 }}
            className="text-[10px] text-[#5A5A55] text-right font-mono select-none flex items-center justify-end leading-none pr-[3px]"
          >
            F
          </div>

          {/* Week grid cells */}
          {cols.map((colDays, colIdx) =>
            colDays.map((dateKey, rowIdx) => {
              const colNum = colIdx + 2;
              const rowNum = rowIdx + 1;
              if (!dateKey) {
                return (
                  <div
                    key={`empty-${colIdx}-${rowIdx}`}
                    style={{ gridColumn: colNum, gridRow: rowNum }}
                    className="aspect-square rounded-[1.5px] opacity-[0.12] pointer-events-none"
                  />
                );
              }
              const selectable = isSelectableDate(dateKey, firstDate, today);
              if (!selectable) {
                return (
                  <div
                    key={dateKey}
                    style={{ gridColumn: colNum, gridRow: rowNum }}
                    className="aspect-square rounded-[1.5px] opacity-[0.12] pointer-events-none"
                  />
                );
              }
              const count = dayCounts.get(dateKey) ?? 0;
              const level = calendarLevel(count, thresholds);
              const isSelected =
                clippedSelection !== null &&
                dateKey >= clippedSelection.from &&
                dateKey <= clippedSelection.to;

              const opacityClass =
                hasActiveSelection && !isSelected ? "opacity-40" : "opacity-100";
              const inRangeClass =
                hasActiveSelection && isSelected ? "calendar-in-range" : "";

              const paletteColor = getHeatmapCellColor(level, palette);

              return (
                <div
                  key={dateKey}
                  data-date={dateKey}
                  style={
                    paletteColor
                      ? { gridColumn: colNum, gridRow: rowNum, touchAction: "pan-y", backgroundColor: paletteColor }
                      : { gridColumn: colNum, gridRow: rowNum, touchAction: "pan-y" }
                  }
                  title={`${dateKey} · ${count} plays`}
                  className={`aspect-square rounded-[1.5px] calendar-level-${level} ${opacityClass} ${inRangeClass} cursor-pointer transition-[opacity,box-shadow] duration-75 group-data-[dragging=true]:transition-none hover:outline hover:outline-1.5 hover:outline-[#EDEDE8] hover:z-20`}
                />
              );
            })
          )}
          {desktopContourPath && (
            <svg
              data-selection-contour="true"
              aria-hidden="true"
              viewBox={`0 0 ${numCols * (DESKTOP_CONTOUR_CELL + DESKTOP_CONTOUR_GAP) - DESKTOP_CONTOUR_GAP} ${7 * (DESKTOP_CONTOUR_CELL + DESKTOP_CONTOUR_GAP) - DESKTOP_CONTOUR_GAP}`}
              preserveAspectRatio="none"
              className="pointer-events-none w-full h-full z-10 overflow-visible"
              style={{ gridColumn: `2 / ${numCols + 2}`, gridRow: "1 / 8" }}
            >
              <path
                d={desktopContourPath}
                fill="none"
                stroke="rgba(237, 237, 232, 0.82)"
                strokeWidth="1.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
        </div>
      </>
    );
  },
  areYearDayGridPropsEqual,
);

interface YearBlockProps {
  year: number;
  firstDate: string | null;
  today: string;
  clippedSelection: CalendarSelection | null;
  hasActiveSelection: boolean;
  isAnchorYear: boolean;
  dayCounts: Map<string, number>;
  thresholds: [number, number, number];
  palette?: HeatmapPalette;
  ribbon: YearRibbonData | null;
  selectedPhaseId: string | null;
  onSelectMonth: (year: number, month: number) => void;
  onSelectYear: (year: number) => void;
  onSelectPhase: (phase: TastePhase) => void;
}

const YearBlock = React.memo<YearBlockProps>(
  function YearBlock({
    year,
    firstDate,
    today,
    clippedSelection,
    hasActiveSelection,
    isAnchorYear,
    dayCounts,
    thresholds,
    palette = "theme",
    ribbon,
    selectedPhaseId,
    onSelectMonth,
    onSelectYear,
    onSelectPhase,
  }) {
    const cols = useMemo(() => weekColumns(year), [year]);
    const monthCols = useMemo(() => monthStartColumns(year), [year]);
    const months = useMemo<YearMonthMeta[]>(
      () =>
        Array.from({ length: 12 }, (_, m) => {
          const monthNum = m + 1;
          const selection = monthSelection(year, monthNum);
          return {
            monthNum,
            label: SHORT_MONTHS[m],
            selection,
            maxDays: Number(selection.to.slice(8, 10)),
          };
        }),
      [year]
    );
    const numCols = cols.length;

    // Calculate annual stats, monthly marginals, peak day, and peak weekday
    const yearStats = useMemo(() => {
      let total = 0;
      let activeDays = 0;
      let peakDay: { date: string; count: number } | null = null;
      const monthly = Array<number>(12).fill(0);
      const weekday = Array<number>(7).fill(0);
      const prefix = `${String(year).padStart(4, "0")}-`;
      for (const [d, count] of dayCounts.entries()) {
        if (!d.startsWith(prefix) || count <= 0) continue;
        total += count;
        activeDays += 1;
        if (!peakDay || count > peakDay.count) {
          peakDay = { date: d, count };
        }
        const mIdx = Number(d.slice(5, 7)) - 1;
        if (mIdx >= 0 && mIdx < 12) monthly[mIdx] += count;
        const dt = new Date(`${d}T00:00:00Z`);
        if (!Number.isNaN(dt.getTime())) weekday[dt.getUTCDay()] += count;
      }
      const maxMonthly = Math.max(...monthly, 1);
      let bestWeekdayIdx = 0;
      for (let i = 1; i < 7; i++) {
        if (weekday[i] > weekday[bestWeekdayIdx]) bestWeekdayIdx = i;
      }
      const peakWeekday =
        weekday[bestWeekdayIdx] > 0
          ? { label: WEEKDAY_NAMES[bestWeekdayIdx], count: weekday[bestWeekdayIdx] }
          : null;
      const avgPerActiveDay = activeDays > 0 ? Math.round((total / activeDays) * 10) / 10 : 0;
      return {
        total,
        activeDays,
        peakDay,
        monthly,
        maxMonthly,
        peakWeekday,
        avgPerActiveDay,
      };
    }, [year, dayCounts]);

    return (
      <section
        className={`border bg-[#0B0B0A] p-3 md:p-4 transition-colors ${
          isAnchorYear ? "border-[#383830]" : "border-[#1C1C1A]"
        }`}
        data-year={year}
      >
        {/* Header */}
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3 select-none">
          <div className="flex items-baseline gap-2.5">
            <button
              type="button"
              onClick={() => onSelectYear(year)}
              className="font-display text-[15px] font-medium text-[#EDEDE8] hover:text-music-accent motion-hover focus-ring bg-transparent border-0 p-0 cursor-pointer text-left"
              title={`Select year ${year}`}
            >
              {year}
            </button>
            <span className="font-mono text-[11px] text-[#5A5A55]">
              {yearStats.total.toLocaleString("en-US")} plays
            </span>
          </div>
          {yearStats.peakDay && (
            <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums">
              Peak {yearStats.peakDay.date.slice(5)} · {yearStats.peakDay.count.toLocaleString("en-US")} plays
            </span>
          )}
        </div>

        {/* 1. Mobile Heatmap (md:hidden) */}
        <div className="md:hidden w-full select-none">
          <YearMobileRibbon
            ribbon={ribbon}
            selectedPhaseId={selectedPhaseId}
            onSelectPhase={onSelectPhase}
          />
          <YearMobileDayGrid
            year={year}
            firstDate={firstDate}
            today={today}
            clippedSelection={clippedSelection}
            hasActiveSelection={hasActiveSelection}
            dayCounts={dayCounts}
            thresholds={thresholds}
            palette={palette}
            months={months}
            onSelectMonth={onSelectMonth}
          />
        </div>

        {/* 2. Desktop Heatmap (hidden md:block) */}
        <div className="hidden md:block w-full select-none">
          <YearDesktopRibbon
            numCols={numCols}
            ribbon={ribbon}
            selectedPhaseId={selectedPhaseId}
            onSelectPhase={onSelectPhase}
          />
          <YearDesktopDayGrid
            year={year}
            firstDate={firstDate}
            today={today}
            clippedSelection={clippedSelection}
            hasActiveSelection={hasActiveSelection}
            dayCounts={dayCounts}
            thresholds={thresholds}
            palette={palette}
            cols={cols}
            monthCols={monthCols}
            months={months}
            onSelectMonth={onSelectMonth}
          />
        </div>

        {/* #44 Subtle monthly marginal totals strip */}
        <div className="mt-3 pt-2 border-t border-[#191917] hidden sm:grid grid-cols-12 gap-1.5 select-none">
          {months.map((month, mIdx) => {
            const mTotal = yearStats.monthly[mIdx] ?? 0;
            const barPct = mTotal > 0 ? Math.max(8, Math.round((mTotal / yearStats.maxMonthly) * 100)) : 0;
            const disabled =
              firstDate === null ||
              month.selection.to < firstDate ||
              month.selection.from > today;
            return (
              <button
                key={`marg-${year}-${month.monthNum}`}
                type="button"
                disabled={disabled}
                onClick={() => onSelectMonth(year, month.monthNum)}
                title={`${month.label} ${year}: ${mTotal.toLocaleString("en-US")} plays`}
                className="flex flex-col items-start gap-0.5 bg-transparent border-0 p-0 text-left cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed group/marg focus-ring"
              >
                <span className="font-mono text-[10px] text-[#5A5A55] group-hover/marg:text-[#EDEDE8] tabular-nums leading-none">
                  {mTotal > 0 ? mTotal.toLocaleString("en-US") : "·"}
                </span>
                <span className="w-full h-[3px] bg-[#191917] block">
                  {barPct > 0 && (
                    <span
                      className="block h-full bg-music-accent/70 group-hover/marg:bg-music-accent"
                      style={{ width: `${barPct}%` }}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* #50 Annual summary caption line */}
        <div className="mt-2 font-mono text-[11px] text-[#5A5A55] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums select-none">
          <span>
            {yearStats.activeDays} {yearStats.activeDays === 1 ? "active day" : "active days"}
          </span>
          {yearStats.peakDay && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Peak day {yearStats.peakDay.date} ({yearStats.peakDay.count.toLocaleString("en-US")})
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>Avg {yearStats.avgPerActiveDay} plays/active day</span>
          {yearStats.peakWeekday && (
            <>
              <span aria-hidden="true">·</span>
              <span>Top weekday {yearStats.peakWeekday.label}</span>
            </>
          )}
        </div>
      </section>
    );
  },
  (prev, next) => {
    if (prev.isAnchorYear !== next.isAnchorYear) return false;
    if (prev.ribbon !== next.ribbon) return false;
    if (prev.selectedPhaseId !== next.selectedPhaseId) return false;
    return areYearDayGridPropsEqual(prev, next);
  }
);

export interface CalendarViewProps {
  data: CalendarData | null;
  isLoading: boolean; // true only for a first load with no data
  selection: CalendarSelection | null; // committed selection, owned by ListeningView
  onSelectionChange: (sel: CalendarSelection | null) => void; // called on drag end, a tap pair, month/year click, Clear
  onOpenInOverview: (sel: CalendarSelection) => void;
  taste?: TastePhasesData | null;
  tasteLevel?: number | null;
  onTasteLevelChange?: (k: number) => void;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  data,
  isLoading,
  selection,
  onSelectionChange,
  onOpenInOverview,
  taste = null,
  tasteLevel = null,
  onTasteLevelChange,
}) => {
  const [prefs, updatePrefs] = useSafeQolPrefs();

  // Sync draft from selection prop
  const [draft, setDraft] = useState<CalendarSelection | null>(selection);
  const draftRef = useRef<CalendarSelection | null>(selection);
  const [pendingTouchAnchor, setPendingTouchAnchor] = useState<string | null>(null);
  const pendingTouchAnchorRef = useRef<string | null>(null);
  pendingTouchAnchorRef.current = pendingTouchAnchor;

  useEffect(() => {
    setDraft(selection);
    draftRef.current = selection;
    if (selection === null) {
      setPendingTouchAnchor(null);
    }
  }, [selection]);

  // Container ref for scoped hit testing
  const heatmapsContainerRef = useRef<HTMLDivElement | null>(null);

  // Pointer drag state
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const capturedTargetRef = useRef<HTMLElement | null>(null);
  const anchorRef = useRef<string | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const touchDateRef = useRef<string | null>(null);

  const windowPointerMoveRef = useRef<((e: PointerEvent) => void) | null>(null);
  const windowPointerUpRef = useRef<((e: PointerEvent) => void) | null>(null);
  const windowPointerCancelRef = useRef<((e: PointerEvent) => void) | null>(null);
  const lostCaptureCleanupRef = useRef<(() => void) | null>(null);

  const removeWindowListeners = useCallback(() => {
    if (windowPointerMoveRef.current) {
      window.removeEventListener("pointermove", windowPointerMoveRef.current);
      windowPointerMoveRef.current = null;
    }
    if (windowPointerUpRef.current) {
      window.removeEventListener("pointerup", windowPointerUpRef.current);
      windowPointerUpRef.current = null;
    }
    if (windowPointerCancelRef.current) {
      window.removeEventListener("pointercancel", windowPointerCancelRef.current);
      windowPointerCancelRef.current = null;
    }
  }, []);

  const cleanupCaptureLoss = useCallback(() => {
    if (lostCaptureCleanupRef.current) {
      lostCaptureCleanupRef.current();
      lostCaptureCleanupRef.current = null;
    }
  }, []);

  const endDrag = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);

    cleanupCaptureLoss();

    const activeId = activePointerIdRef.current;
    const captured = capturedTargetRef.current;
    if (captured && activeId !== null) {
      try {
        if (captured.hasPointerCapture(activeId)) {
          captured.releasePointerCapture(activeId);
        }
      } catch {
        // Pointer capture may have already been released
      }
    }
    capturedTargetRef.current = null;
    activePointerIdRef.current = null;
    anchorRef.current = null;

    removeWindowListeners();

    if (draftRef.current) {
      onSelectionChange(draftRef.current);
    }
  }, [cleanupCaptureLoss, onSelectionChange, removeWindowListeners]);

  const handleWindowPointerMove = useCallback((e: PointerEvent) => {
    if (!isDraggingRef.current || e.pointerId !== activePointerIdRef.current) return;
    const container = heatmapsContainerRef.current;
    if (!container) return;

    // Scope pointer hit testing to current heatmap container
    const elem = document.elementFromPoint(e.clientX, e.clientY);
    if (!elem || !container.contains(elem)) return;

    const cell = elem.closest<HTMLElement>("[data-date]");
    if (cell && cell.dataset.date && anchorRef.current) {
      const nextDate = cell.dataset.date;
      const next = normalizeSelection(anchorRef.current, nextDate);
      if (
        !draftRef.current ||
        draftRef.current.from !== next.from ||
        draftRef.current.to !== next.to
      ) {
        draftRef.current = next;
        setDraft(next);
      }
    }
    e.preventDefault();
  }, []);

  const handleWindowPointerUp = useCallback(
    (e: PointerEvent) => {
      if (
        activePointerIdRef.current === null ||
        e.pointerId === activePointerIdRef.current
      ) {
        endDrag();
      }
    },
    [endDrag]
  );

  const handleWindowPointerCancel = useCallback(
    (e: PointerEvent) => {
      if (
        activePointerIdRef.current === null ||
        e.pointerId === activePointerIdRef.current
      ) {
        endDrag();
      }
    },
    [endDrag]
  );

  // Clean unmount of window listeners and capture-loss handlers
  useEffect(() => {
    return () => {
      cleanupCaptureLoss();
      removeWindowListeners();
    };
  }, [cleanupCaptureLoss, removeWindowListeners]);

  const handleContainerPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!e.isPrimary) return;
      if (
        activePointerIdRef.current !== null &&
        e.pointerId !== activePointerIdRef.current
      ) {
        return;
      }

      const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-date]");
      if (!cell || !cell.dataset.date) return;
      const d = cell.dataset.date;

      if (e.pointerType === "touch") {
        activePointerIdRef.current = e.pointerId;
        touchStartPosRef.current = { x: e.clientX, y: e.clientY };
        touchDateRef.current = d;
        return;
      }

      if (e.pointerType === "mouse" && e.button !== 0) return;

      cleanupCaptureLoss();

      activePointerIdRef.current = e.pointerId;
      anchorRef.current = d;
      capturedTargetRef.current = cell;
      isDraggingRef.current = true;
      setIsDragging(true);

      let hasCapture = false;
      try {
        cell.setPointerCapture(e.pointerId);
        hasCapture = true;
      } catch {
        // Element may not support capture in test/mock environment
      }

      const initialDraft = { from: d, to: d };
      draftRef.current = initialDraft;
      setDraft(initialDraft);
      setPendingTouchAnchor(null);

      windowPointerMoveRef.current = handleWindowPointerMove;
      windowPointerUpRef.current = handleWindowPointerUp;
      windowPointerCancelRef.current = handleWindowPointerCancel;

      window.addEventListener("pointermove", handleWindowPointerMove, {
        passive: false,
      });
      window.addEventListener("pointerup", handleWindowPointerUp);
      window.addEventListener("pointercancel", handleWindowPointerCancel);

      if (hasCapture) {
        const onLostCapture = () => {
          cleanupCaptureLoss();
          endDrag();
        };
        cell.addEventListener("lostpointercapture", onLostCapture);
        lostCaptureCleanupRef.current = () => {
          cell.removeEventListener("lostpointercapture", onLostCapture);
        };
      }

      e.preventDefault();
    },
    [
      cleanupCaptureLoss,
      handleWindowPointerMove,
      handleWindowPointerUp,
      handleWindowPointerCancel,
      endDrag,
    ]
  );

  const handleContainerPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (
        e.pointerType === "touch" &&
        e.pointerId === activePointerIdRef.current
      ) {
        const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-date]");
        const d = cell?.dataset.date ?? touchDateRef.current;
        if (d && touchStartPosRef.current) {
          const dist = Math.hypot(
            e.clientX - touchStartPosRef.current.x,
            e.clientY - touchStartPosRef.current.y
          );
          if (dist <= 10) {
            const pending = pendingTouchAnchorRef.current;
            if (!pending) {
              const next = { from: d, to: d };
              draftRef.current = next;
              setDraft(next);
              setPendingTouchAnchor(d);
              onSelectionChange(next);
            } else {
              const next = normalizeSelection(pending, d);
              draftRef.current = next;
              setDraft(next);
              setPendingTouchAnchor(null);
              onSelectionChange(next);
            }
          }
        }
        activePointerIdRef.current = null;
        touchStartPosRef.current = null;
        touchDateRef.current = null;
      }
    },
    [onSelectionChange]
  );

  const handleContainerPointerCancel = useCallback((e: React.PointerEvent) => {
    if (
      e.pointerType === "touch" &&
      e.pointerId === activePointerIdRef.current
    ) {
      activePointerIdRef.current = null;
      touchStartPosRef.current = null;
      touchDateRef.current = null;
    }
  }, []);

  const handleSelectMonth = useCallback(
    (year: number, month: number) => {
      const next = monthSelection(year, month);
      draftRef.current = next;
      setDraft(next);
      setPendingTouchAnchor(null);
      onSelectionChange(next);
    },
    [onSelectionChange]
  );

  const handleSelectYear = useCallback(
    (year: number) => {
      const next = yearSelection(year);
      draftRef.current = next;
      setDraft(next);
      setPendingTouchAnchor(null);
      onSelectionChange(next);
    },
    [onSelectionChange]
  );

  const handleClear = useCallback(() => {
    draftRef.current = null;
    setDraft(null);
    setPendingTouchAnchor(null);
    onSelectionChange(null);
  }, [onSelectionChange]);

  const handleOpenInOverview = useCallback(() => {
    if (draftRef.current) {
      onOpenInOverview(draftRef.current);
    }
  }, [onOpenInOverview]);

  // Memoize data calculations before any conditional returns
  const dayCounts = useMemo(() => {
    if (!data) return new Map<string, number>();
    const map = new Map<string, number>();
    for (const d of data.days) {
      map.set(d.date, d.count);
    }
    return map;
  }, [data]);

  const thresholds = useMemo<[number, number, number]>(() => {
    if (!data) return [1, 1, 1];
    return calendarThresholds(data.days.map((d) => d.count));
  }, [data]);

  const years = useMemo(() => {
    if (!data || !data.firstDate) return [];
    return calendarYears(data.firstDate, data.today);
  }, [data]);

  const handleSelectRange = useCallback(
    (from: string, to: string) => {
      const next = normalizeSelection(from, to);
      draftRef.current = next;
      setDraft(next);
      setPendingTouchAnchor(null);
      onSelectionChange(next);
    },
    [onSelectionChange]
  );

  // #41 & #42 Streak leaderboard with optional 1 grace day per month
  const streakLeaderboard = useMemo(
    () => computeStreakLeaderboard(dayCounts, prefs.streakFreeze ? 1 : 0, 5),
    [dayCounts, prefs.streakFreeze]
  );

  // #45 On This Day memories lookup
  const onThisDayEntries = useMemo(
    () => (data?.today ? findOnThisDayEntries(dayCounts, data.today) : []),
    [dayCounts, data?.today]
  );

  const activeTaste = hasTastePhases(taste) ? taste : null;
  const activeTasteLevel = activeTaste
    ? clampTasteLevel(activeTaste, tasteLevel)
    : null;

  const activePhases = useMemo(() => {
    if (!activeTaste || activeTasteLevel === null) return [];
    return phasesAtLevel(activeTaste, activeTasteLevel);
  }, [activeTaste, activeTasteLevel]);

  const phaseRowItems = useMemo(() => {
    if (!activeTaste || activeTasteLevel === null) return [];
    return tasteRow(activeTaste, activeTasteLevel);
  }, [activeTaste, activeTasteLevel]);

  const activePhaseId = useMemo(
    () => selectedPhaseId(activePhases, selection),
    [activePhases, selection],
  );
  const activePhaseIdRef = useRef<string | null>(activePhaseId);
  activePhaseIdRef.current = activePhaseId;

  const handleSelectPhase = useCallback(
    (phase: TastePhase) => {
      if (activePhaseIdRef.current === phase.id) {
        handleClear();
        return;
      }
      const next = phaseSelection(phase);
      draftRef.current = next;
      setDraft(next);
      setPendingTouchAnchor(null);
      onSelectionChange(next);
    },
    [handleClear, onSelectionChange],
  );

  // Picking a phase from a card or a ribbon centers its range on screen.
  const pendingPhaseScrollRef = useRef(false);

  const handleSelectPhaseAndCenter = useCallback(
    (phase: TastePhase) => {
      pendingPhaseScrollRef.current = activePhaseIdRef.current !== phase.id;
      handleSelectPhase(phase);
    },
    [handleSelectPhase],
  );

  useEffect(() => {
    if (!pendingPhaseScrollRef.current || !draft) return;
    pendingPhaseScrollRef.current = false;
    const raf = window.requestAnimationFrame(() => {
      const container = heatmapsContainerRef.current;
      if (!container) return;
      let top = Infinity;
      let bottom = -Infinity;
      container.querySelectorAll<HTMLElement>(".calendar-in-range").forEach((cell) => {
        const rect = cell.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return; // cell in the hidden layout
        top = Math.min(top, rect.top);
        bottom = Math.max(bottom, rect.bottom);
      });
      if (!Number.isFinite(top)) return;
      const playerHeight =
        document.querySelector<HTMLElement>("[data-bottom-inset]")?.getBoundingClientRect().height ?? 0;
      const target = phaseScrollTarget({
        rangeTop: top,
        rangeBottom: bottom,
        viewportHeight: window.innerHeight,
        scrollY: window.scrollY,
        topInset: 12, // the selection bar never sticks: <body> is its own scroll container
        bottomInset: playerHeight + 12,
      });
      if (target !== null) window.scrollTo({ top: target, behavior: scrollBehavior() });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [draft]);

  const ribbonsByYear = useMemo(() => {
    if (!activeTaste || activeTasteLevel === null) return null;
    const phaseById = new Map<string, { phase: TastePhase; tone: TasteTone }>();
    let activeIdx = 0;
    for (const phase of activePhases) {
      const tone: TasteTone = phase.isGap
        ? "a"
        : activeIdx++ % 2 === 0
          ? "a"
          : "b";
      phaseById.set(phase.id, { phase, tone });
    }
    const map = new Map<number, YearRibbonData>();
    for (const year of years) {
      map.set(year, {
        desktop: desktopRibbon(year, activeTaste, activeTasteLevel),
        mobile: mobileRibbon(year, activeTaste, activeTasteLevel),
        phaseById,
      });
    }
    return map;
  }, [activeTaste, activeTasteLevel, activePhases, years]);

  // Skeleton only when loading with no data; return no content otherwise when data is null
  if (!data) {
    if (isLoading) {
      return (
        <div className="w-full flex flex-col gap-6">
          <div className="w-full border border-[#1C1C1A] bg-[#0B0B0A] p-4 animate-pulse">
            <div className="h-5 w-28 bg-[#141413] mb-4" />
            <div className="h-[180px] w-full bg-[#141413]" />
          </div>
        </div>
      );
    }
    return null;
  }

  // Loaded empty data state
  if (data.days.length === 0 || !data.firstDate) {
    return (
      <div className="w-full py-8 text-center font-mono text-[12px] text-[#5A5A55]">
        No Plays yet.
      </div>
    );
  }

  const draftFrom = draft?.from ?? null;
  const hasActiveSelection = Boolean(draft);
  const showSlider =
    activeTaste !== null &&
    activeTasteLevel !== null &&
    activeTaste.kEra < activeTaste.kFine;
  const levelLabel =
    activeTaste !== null && activeTasteLevel !== null
      ? tasteLevelLabel(activeTaste, activeTasteLevel)
      : "";
  const levelShortLabel =
    activeTaste !== null && activeTasteLevel !== null
      ? tasteLevelShortLabel(activeTaste, activeTasteLevel)
      : "";
  const levelSteps = activeTaste ? activeTaste.kFine - activeTaste.kEra : 0;
  const levelFill =
    activeTaste !== null && activeTasteLevel !== null && levelSteps > 0
      ? (activeTasteLevel - activeTaste.kEra) / levelSteps
      : 0;
  // One tick per level; past 8 levels the ticks crowd into a ruler, so drop them.
  const levelTicks =
    levelSteps > 0 && levelSteps <= 8
      ? Array.from({ length: levelSteps + 1 }, (_, i) => i / levelSteps)
      : [];
  const showHint = Boolean(pendingTouchAnchor) || !draft;
  const showActions = Boolean(draft) && !pendingTouchAnchor;

  const heatmapsContainer = (
    <div
      ref={heatmapsContainerRef}
      data-dragging={isDragging ? "true" : undefined}
      className="group w-full flex flex-col gap-6"
      onPointerDown={handleContainerPointerDown}
      onPointerUp={handleContainerPointerUp}
      onPointerCancel={handleContainerPointerCancel}
    >
      {years.map((year) => {
        const clipped = clipSelectionToYear(draft, year);
        const isAnchorYear =
          draftFrom !== null && draftFrom.slice(0, 4) === String(year);

        return (
          <YearBlock
            key={year}
            year={year}
            firstDate={data.firstDate}
            today={data.today}
            clippedSelection={clipped}
            hasActiveSelection={hasActiveSelection}
            isAnchorYear={isAnchorYear}
            dayCounts={dayCounts}
            thresholds={thresholds}
            palette={prefs.heatmapPalette}
            ribbon={ribbonsByYear?.get(year) ?? null}
            selectedPhaseId={activePhaseId}
            onSelectMonth={handleSelectMonth}
            onSelectYear={handleSelectYear}
            onSelectPhase={handleSelectPhaseAndCenter}
          />
        );
      })}
    </div>
  );

  const maxStreakLength = Math.max(...streakLeaderboard.map((s) => s.length), 1);
  const todayMmDd = data.today.slice(5, 10);

  return (
    <div className="w-full flex flex-col">
      {/* Sticky selection bar: taste detail on the left, selection status and actions on the right */}
      <div className="sticky top-0 z-20 bg-[#080808] border-b border-[#26261F] py-2 px-3 sm:px-4 mb-4 flex items-center justify-between gap-4 font-mono text-[12px]">
        {showSlider && (
          <div className="flex items-center gap-2.5 h-[26px] shrink-0">
            <span className="relative inline-flex items-center w-[80px] sm:w-[130px]">
              {levelTicks.map((at) => (
                <span
                  key={at}
                  data-taste-tick
                  aria-hidden="true"
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px h-[6px] bg-[#3A3A36] pointer-events-none"
                  style={{ left: `calc(5px + (100% - 10px) * ${at})` }}
                />
              ))}
              <input
                type="range"
                min={activeTaste.kEra}
                max={activeTaste.kFine}
                step={1}
                value={activeTasteLevel}
                onChange={(e) => onTasteLevelChange?.(Number(e.target.value))}
                aria-label="Taste detail"
                aria-valuetext={levelLabel}
                className="taste-slider relative w-full cursor-pointer focus-ring"
                style={{ "--taste-fill": levelFill } as React.CSSProperties}
              />
            </span>
            <span className="text-[#A0A099] whitespace-nowrap tabular-nums min-w-[8ch] sm:min-w-[9ch]">{levelShortLabel}</span>
          </div>
        )}
        <div
          data-calendar-status
          className={`grid grid-cols-[minmax(0,1fr)] flex-1 min-w-0 items-center min-h-[26px] ${
            showSlider ? "justify-items-end text-right" : "justify-items-start"
          }`}
        >
          <span
            aria-hidden={!showHint}
            className={`col-start-1 row-start-1 text-[#5A5A55] leading-[18px] ${showHint ? "" : "invisible"}`}
          >
            {pendingTouchAnchor ? (
              "Tap an end day"
            ) : (
              <>
                <span className="sm:hidden">
                  {activeTaste ? "Tap two days, a month, or a phase" : "Tap two days or a month"}
                </span>
                <span className="hidden sm:inline">
                  {activeTaste
                    ? "Drag across days, pick a month, or pick a phase"
                    : "Drag across days or pick a month"}
                </span>
              </>
            )}
          </span>
          <div className={`col-start-1 row-start-1 flex items-center gap-4 ${showActions ? "" : "invisible"}`}>
            <button
              type="button"
              disabled={!showActions}
              onClick={handleClear}
              className={`text-[#6A6A64] hover:text-[#EDEDE8] motion-hover focus-ring bg-transparent border-0 p-0 text-[12px] font-mono ${
                showActions ? "cursor-pointer" : "invisible pointer-events-none"
              }`}
            >
              Clear
            </button>
            <button
              type="button"
              disabled={!showActions}
              onClick={handleOpenInOverview}
              aria-label="Open in Overview"
              className="font-mono text-[12px] whitespace-nowrap bg-transparent border-0 p-0 text-music-accent hover:enabled:text-[#EDEDE8] motion-hover focus-ring press cursor-pointer disabled:cursor-default"
            >
              <span className="hidden sm:inline">Open in </span>Overview &rarr;
            </button>
          </div>
        </div>
      </div>

      {activeTaste ? (
        <>
          <TastePhaseCards
            items={phaseRowItems}
            selectedPhaseId={activePhaseId}
            onSelectPhase={handleSelectPhaseAndCenter}
          />
          {heatmapsContainer}
        </>
      ) : (
        heatmapsContainer
      )}

      {/* #41, #42, #43, #45, #46 Calendar controls & insights below heatmaps */}
      <div className="mt-6 flex flex-col gap-4">
        {/* Controls strip */}
        <div className="border border-[#1C1C1A] bg-[#0B0B0A] p-3 flex flex-col gap-2.5 font-mono text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* #43 Metric scale selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[#5A5A55]">Metric</span>
              <div
                className="inline-flex items-center border border-[#1C1C1A] bg-[#080808]"
                role="radiogroup"
                aria-label="Calendar metric scale"
              >
                {METRIC_OPTIONS.map((opt) => {
                  const active = prefs.calendarMetric === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updatePrefs({ calendarMetric: opt.id })}
                      className={`px-2 py-0.5 border-0 cursor-pointer motion-hover focus-ring ${
                        active
                          ? "bg-[#181614] text-music-accent"
                          : "bg-transparent text-[#6A6A64] hover:text-[#EDEDE8]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* #46 Heatmap palette selector */}
              <div className="flex items-center gap-2">
                <span className="text-[#5A5A55]">Palette</span>
                <div
                  className="inline-flex items-center border border-[#1C1C1A] bg-[#080808]"
                  role="radiogroup"
                  aria-label="Heatmap color palette"
                >
                  {PALETTE_OPTIONS.map((opt) => {
                    const active = prefs.heatmapPalette === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updatePrefs({ heatmapPalette: opt.id })}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 border-0 cursor-pointer motion-hover focus-ring ${
                          active
                            ? "bg-[#181614] text-music-accent"
                            : "bg-transparent text-[#6A6A64] hover:text-[#EDEDE8]"
                        }`}
                      >
                        {opt.id !== "theme" && (
                          <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
                            {HEATMAP_PALETTE_RAMPS[opt.id].map((hex) => (
                              <span
                                key={hex}
                                className="inline-block w-[5px] h-[5px] rounded-[1px]"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                        )}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* #42 Grace-day (streak freeze) toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={prefs.streakFreeze}
                onClick={() => updatePrefs({ streakFreeze: !prefs.streakFreeze })}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 border cursor-pointer motion-hover focus-ring ${
                  prefs.streakFreeze
                    ? "border-music-accent/60 bg-[#181614] text-music-accent"
                    : "border-[#1C1C1A] bg-[#080808] text-[#6A6A64] hover:text-[#EDEDE8]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block w-1.5 h-1.5 rounded-full ${
                    prefs.streakFreeze ? "bg-music-accent" : "bg-[#4A4A46]"
                  }`}
                />
                <span>Grace day (1/mo)</span>
              </button>
            </div>
          </div>

          {prefs.calendarMetric !== "plays" && (
            <div className="font-mono text-[10px] text-[#6A6A64]">
              Daily calendar data currently provides play counts only, so cell shading reflects plays until per-day {prefs.calendarMetric} are available.
            </div>
          )}

          {prefs.heatmapPalette !== "theme" && (
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#5A5A55]">
              <span>Colorblind-safe ramp ({prefs.heatmapPalette}):</span>
              <span className="inline-flex items-center gap-[3px]">
                <span className="inline-block w-[9px] h-[9px] rounded-[1px] calendar-level-0" />
                {HEATMAP_PALETTE_RAMPS[prefs.heatmapPalette].map((hex, i) => (
                  <span
                    key={hex}
                    title={`Level ${i + 1}`}
                    className="inline-block w-[9px] h-[9px] rounded-[1px]"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            </div>
          )}
        </div>

        {/* 2-Column Insights Grid: Streak Leaderboard + On This Day */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* #41 Streak leaderboard panel */}
          <div className="border border-[#1C1C1A] bg-[#0B0B0A] p-3 md:p-4">
            <div className="flex items-baseline justify-between gap-2 mb-2.5 select-none">
              <span className="font-display text-[13px] font-medium text-[#EDEDE8]">
                Longest streaks
              </span>
              <span className="font-mono text-[10px] text-[#5A5A55]">
                {prefs.streakFreeze ? "With 1 grace day/mo" : "Strict daily"}
              </span>
            </div>
            {streakLeaderboard.length === 0 ? (
              <div className="py-3 font-mono text-[11px] text-[#5A5A55]">
                No streaks recorded yet.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {streakLeaderboard.map((entry, idx) => {
                  const pct = Math.max(8, Math.round((entry.length / maxStreakLength) * 100));
                  return (
                    <button
                      key={`streak-${entry.start}-${entry.end}`}
                      type="button"
                      onClick={() => handleSelectRange(entry.start, entry.end)}
                      className="grid grid-cols-[20px_minmax(0,1fr)_44px] gap-2 items-center py-1 px-1.5 border border-transparent hover:border-[#26261F] hover:bg-[#111110] bg-transparent text-left cursor-pointer motion-hover focus-ring"
                    >
                      <span className="font-mono text-[10px] text-[#5A5A55] tabular-nums">
                        #{idx + 1}
                      </span>
                      <span className="flex flex-col gap-1 min-w-0">
                        <span className="font-mono text-[11px] text-[#A0A099] truncate tabular-nums">
                          {entry.start === entry.end ? entry.start : `${entry.start} → ${entry.end}`}
                        </span>
                        <span className="block w-full h-[3px] bg-[#191917]">
                          <span
                            className="block h-full bg-music-accent"
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </span>
                      <span className="font-mono text-[12px] text-[#EDEDE8] text-right tabular-nums">
                        {entry.length}d
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* #45 On This Day card */}
          <div className="border border-[#1C1C1A] bg-[#0B0B0A] p-3 md:p-4">
            <div className="flex items-baseline justify-between gap-2 mb-2.5 select-none">
              <span className="font-display text-[13px] font-medium text-[#EDEDE8]">
                On this day
              </span>
              <span className="font-mono text-[10px] text-[#5A5A55] tabular-nums">
                {todayMmDd}
              </span>
            </div>
            {onThisDayEntries.length === 0 ? (
              <div className="py-3 font-mono text-[11px] text-[#5A5A55]">
                No listening logged on {todayMmDd} in prior years.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {onThisDayEntries.map((hit) => (
                  <button
                    key={`otd-${hit.date}`}
                    type="button"
                    onClick={() => handleSelectRange(hit.date, hit.date)}
                    className="flex items-center justify-between gap-3 py-1.5 px-1.5 border border-transparent hover:border-[#26261F] hover:bg-[#111110] bg-transparent text-left cursor-pointer motion-hover focus-ring"
                  >
                    <span className="flex items-baseline gap-2 min-w-0">
                      <span className="font-display text-[13px] text-[#EDEDE8] tabular-nums">
                        {hit.year}
                      </span>
                      <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums truncate">
                        {hit.date}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-music-accent tabular-nums flex-none">
                      {hit.count.toLocaleString("en-US")} {hit.count === 1 ? "play" : "plays"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
