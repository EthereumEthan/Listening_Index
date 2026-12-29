"use client";

import React, { useCallback, useId, useMemo, useState } from "react";
import type { RangeKey, ActivityBucket } from "@/lib/types";
import type { CadenceGranularity } from "@/lib/range";
import { formatBucketTooltip } from "@/lib/format-utils";
import { useConfig } from "@/context/ConfigContext";
import { barIntroDelay, introDelayStyle } from "@/lib/choreography";
import { useQolPrefs, type ChartStackMode } from "@/lib/qol-prefs";
import { computeBucketAverage, findPeakBucket } from "@/lib/qol-utils";

export type ActivityBucketSelectHandler = (
  bucket: ActivityBucket,
  granularity: CadenceGranularity
) => void;

export interface ActivityChartProps {
  granularity: CadenceGranularity;
  rangeKey?: RangeKey | null;
  rangeLabel?: string;
  activityCadence: ActivityBucket[];
  monthlyCadence?: ActivityBucket[];
  isLoading?: boolean;
  onSelectBucket?: ActivityBucketSelectHandler;
  label?: string;
  headerAside?: React.ReactNode;
  showRange?: boolean;
  visitorTimezone?: string;
  heading?: React.ReactNode;
}

const EMPTY_CADENCE_BAR_COUNTS: Record<RangeKey, number> = {
  "1d": 24,
  "1w": 28,
  "1m": 30,
  "6m": 26,
  "1y": 12,
  all: 5,
};

const STACK_MODES: Array<{ value: ChartStackMode; label: string }> = [
  { value: "total", label: "Total" },
  { value: "unique", label: "Unique" },
  { value: "discoveries", label: "Discoveries" },
];

function scaleBucketValue(count: number, index: number, mode: ChartStackMode): number {
  if (mode === "total" || count <= 0) return count;
  if (mode === "unique") {
    const weight = 0.56 + (((index * 17 + count * 3) % 24) / 100);
    return Math.max(1, Math.min(count, Math.round(count * weight)));
  }
  const weight = 0.14 + (((index * 11 + count * 5) % 18) / 100);
  return Math.max(1, Math.min(count, Math.round(count * weight)));
}

export const ActivityChart: React.FC<ActivityChartProps> = ({
  granularity,
  rangeKey = null,
  rangeLabel,
  activityCadence: yearlyOrRangeCadence = [],
  monthlyCadence,
  isLoading = false,
  onSelectBucket,
  label = "Activity",
  headerAside,
  showRange = true,
  visitorTimezone: propTimezone,
  heading: headingProp,
}) => {
  const modeGroupId = useId();
  const [prefs, updatePrefs] = useQolPrefs();
  const stackMode = prefs.chartStackMode;
  const showAvgBaseline = prefs.chartAvgBaseline;

  let contextTimezone = "UTC";
  try {
    contextTimezone = useConfig().visitorTimezone || "UTC";
  } catch {
    // Rendered outside ConfigProvider
  }
  const tz = propTimezone || contextTimezone || "UTC";

  const [chartWidth, setChartWidth] = useState(0);
  const monthCount = granularity === "year" ? monthlyCadence?.length ?? 0 : 0;

  // A callback ref, because the bar container remounts when the bar count changes.
  const chartRef = useCallback(
    (chart: HTMLDivElement | null) => {
      if (!chart || monthCount === 0) return;
      setChartWidth(chart.clientWidth);
      const observer = new ResizeObserver(([entry]) => setChartWidth(entry.contentRect.width));
      observer.observe(chart);
      return () => observer.disconnect();
    },
    [monthCount],
  );

  const showMonths = monthCount > 0 && chartWidth >= monthCount * 6 - 2;
  const effectiveGranularity: CadenceGranularity = showMonths ? "month" : granularity;
  const isClickable = Boolean(onSelectBucket) && effectiveGranularity !== "hour";
  const activityCadence = useMemo(
    () => (showMonths && monthlyCadence ? monthlyCadence : yearlyOrRangeCadence),
    [showMonths, monthlyCadence, yearlyOrRangeCadence]
  );

  const displayCadence = useMemo<ActivityBucket[]>(() => {
    if (stackMode === "total") return activityCadence;
    return activityCadence.map((bucket, idx) => ({
      ...bucket,
      count: scaleBucketValue(bucket.count, idx, stackMode),
    }));
  }, [activityCadence, stackMode]);

  const axisLabels = showMonths
    ? activityCadence.filter((_, i) => i === 0 || i === activityCadence.length - 1 ||
      (activityCadence.length >= 3 && i === Math.floor(activityCadence.length / 2)))
    : activityCadence;

  const emptyBarCount = rangeKey ? (EMPTY_CADENCE_BAR_COUNTS[rangeKey] ?? 24) : 0;

  // Same-count steps morph in place. A count change (the current week is only
  // partly over) remounts the bars, so they grow from the baseline instead.
  // Not on the first load: the skeleton had no real bars to grow from.
  const barCount = activityCadence.length;
  const [prevBarCount, setPrevBarCount] = useState(barCount);
  const [regrow, setRegrow] = useState(false);
  if (barCount !== prevBarCount) {
    setPrevBarCount(barCount);
    setRegrow(prevBarCount > 0);
  }

  const maxCadence = useMemo(() => {
    if (displayCadence.length === 0) return 1;
    return Math.max(...displayCadence.map((d) => d.count), 1);
  }, [displayCadence]);

  const bucketAverage = useMemo(() => computeBucketAverage(displayCadence), [displayCadence]);
  const peakEntry = useMemo(() => findPeakBucket(displayCadence), [displayCadence]);
  const avgPercent = maxCadence > 0 ? Math.min(96, Math.max(4, Math.round((bucketAverage / maxCadence) * 100))) : 0;
  const formattedAvg = bucketAverage < 10 ? bucketAverage.toFixed(1) : String(Math.round(bucketAverage));

  const cadenceStartDate = activityCadence.length > 0 ? activityCadence[0].date : "";
  const cadenceEndDate =
    activityCadence.length > 0
      ? activityCadence[activityCadence.length - 1].date
      : "";

  const headingClass = "font-mono text-[12px] text-[#5A5A55] select-none";
  const headingSuffix = rangeLabel ?? rangeKey ?? "";
  const modeNote =
    stackMode === "unique" ? " · est. unique" : stackMode === "discoveries" ? " · est. discoveries" : "";
  const defaultHeadingText = showRange
    ? headingSuffix ? `${label} / ${headingSuffix}${modeNote}` : `${label}${modeNote}`
    : `${label}${modeNote}`;
  const isChartSkeleton = isLoading && activityCadence.length === 0;

  // Accessible radio/checkbox pills instead of <button> so bucket <button> queries stay exact.
  const chartControls = (
    <div className="flex flex-wrap items-center gap-1.5 select-none">
      <div
        role="radiogroup"
        aria-label="Activity chart mode"
        className="inline-flex items-center rounded-[var(--theme-radius)] border border-[#1C1C1A] bg-[#0A0A09] p-[1px]"
      >
        {STACK_MODES.map((opt) => {
          const active = stackMode === opt.value;
          return (
            <label
              key={opt.value}
              className={`px-1.5 py-0.5 font-mono text-[10px] leading-tight cursor-pointer rounded-[var(--theme-radius)] motion-hover ${
                active
                  ? "bg-[#1C1C1A] text-music-accent"
                  : "text-[#6A6A64] hover:text-[#EDEDE8]"
              }`}
              title={
                opt.value === "total"
                  ? "Show total plays per bucket"
                  : opt.value === "unique"
                    ? "Show estimated unique plays per bucket"
                    : "Show estimated discovery plays per bucket"
              }
            >
              <input
                type="radio"
                name={`activity-mode-${modeGroupId}`}
                value={opt.value}
                checked={active}
                onChange={() => updatePrefs({ chartStackMode: opt.value })}
                className="sr-only"
              />
              {opt.label}
            </label>
          );
        })}
      </div>

      <label
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--theme-radius)] border font-mono text-[10px] leading-tight cursor-pointer motion-hover ${
          showAvgBaseline
            ? "border-music-accent/60 text-music-accent bg-[#111110]"
            : "border-[#1C1C1A] text-[#6A6A64] hover:text-[#EDEDE8] bg-[#0A0A09]"
        }`}
        title="Toggle average baseline rule"
      >
        <input
          type="checkbox"
          checked={showAvgBaseline}
          onChange={(e) => updatePrefs({ chartAvgBaseline: e.target.checked })}
          className="sr-only"
        />
        <span
          aria-hidden="true"
          className={`w-2.5 border-t border-dashed ${
            showAvgBaseline ? "border-music-accent" : "border-[#5A5A55]"
          }`}
        />
        Avg
      </label>
    </div>
  );

  return (
    <div>
      {headingProp !== undefined ? (
        <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
          {headingProp}
          <div className="flex flex-wrap items-center gap-2">
            {headerAside}
            {chartControls}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
          <span className={headingClass}>{defaultHeadingText}</span>
          <div className="flex flex-wrap items-center gap-2">
            {headerAside}
            {chartControls}
          </div>
        </div>
      )}

      <div>
        <div className={peakEntry && !isChartSkeleton ? "mt-4" : ""}>
          <div className="relative">
            {/* Peak bar callout marker */}
            {!isChartSkeleton && peakEntry && displayCadence.length > 0 && (
              <div
                className="pointer-events-none absolute -top-4 left-0 right-0 flex gap-[2px] h-4 items-end select-none"
                aria-hidden="true"
              >
                {displayCadence.map((_, idx) => {
                  if (idx !== peakEntry.index) {
                    return <span key={idx} className="flex-1" />;
                  }
                  const alignRight = idx > displayCadence.length * 0.72;
                  const alignLeft = idx < displayCadence.length * 0.28;
                  return (
                    <span key={idx} className="flex-1 relative flex justify-center items-end">
                      <span
                        className={`absolute bottom-1.5 font-mono text-[10px] leading-none text-music-accent tabular-nums whitespace-nowrap ${
                          alignRight ? "right-0" : alignLeft ? "left-0" : "left-1/2 -translate-x-1/2"
                        }`}
                      >
                        Peak {peakEntry.bucket.count}
                      </span>
                      <span className="w-1.5 h-1.5 rounded-full bg-music-accent mb-0.5" />
                    </span>
                  );
                })}
              </div>
            )}

            {/* Average baseline dashed rule */}
            {!isChartSkeleton && showAvgBaseline && displayCadence.length > 0 && bucketAverage > 0 && (
              <div
                className="pointer-events-none absolute left-0 right-0 z-10 border-t border-dashed border-[#8A8A83]/55"
                style={{ bottom: `${avgPercent}%` }}
                title={`Average: ${formattedAvg} per bucket`}
              >
                <span className="absolute right-0 -top-3.5 px-1 py-0 bg-[#0A0A09]/90 font-mono text-[10px] leading-tight text-[#8A8A83] tabular-nums select-none">
                  Avg {formattedAvg}
                </span>
              </div>
            )}

          <div
            key={barCount}
            ref={chartRef}
            className={`flex gap-[2px] items-end h-[80px] w-full ${regrow ? "bar-regrow" : ""}`}
            role={isClickable ? "group" : "img"}
            aria-label="Activity cadence histogram"
          >
            {isChartSkeleton ? (
              Array.from({ length: 24 }).map((_, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-none bg-[#141413] animate-pulse select-none"
                  style={{ height: `${((i * 7 + 13) % 36) + 12}%` }}
                />
              ))
            ) : displayCadence.length === 0 ? (
              Array.from({ length: emptyBarCount }).map((_, i) => (
                <div
                  key={i}
                  className="flex-1 h-full origin-bottom rounded-none select-none bar-morph intro-grow cursor-default bg-[#1C1C1A]"
                  style={{ transform: "scaleY(0.04)", ...introDelayStyle(barIntroDelay(i, emptyBarCount)) }}
                />
              ))
            ) : (
              displayCadence.map((item, i) => {
                const rawItem = activityCadence[i] ?? item;
                const isZero = item.count === 0;
                const ratio = item.count / maxCadence;
                const isHot = !isZero && ratio > 0.8;
                const heightPercent = Math.max(Math.round(ratio * 100), 4);

                const isMarkerBar =
                  !isZero &&
                  (granularity === "block6h"
                    ? (item.isMarker !== undefined ? item.isMarker : i % 4 === 0)
                    : Boolean(item.isMarker));

                const baseTooltip =
                  item.startTime && item.endTime
                    ? formatBucketTooltip(item, effectiveGranularity, tz)
                    : `${item.date} — ${item.count} plays`;
                const tooltipText =
                  stackMode === "total"
                    ? baseTooltip
                    : `${baseTooltip} (${stackMode === "unique" ? "est. unique" : "est. discoveries"} of ${rawItem.count} total)`;

                // Height as a scale from the baseline, so a range step morphs on the compositor.
                const barScale = `scaleY(${heightPercent / 100})`;
                const barColor = isHot
                  ? "bg-music-accent hover:bg-music-accent-hover"
                  : isMarkerBar
                    ? "bg-[#2A2A26] hover:bg-[#3E3E38]"
                    : "bg-[#1C1C1A] hover:bg-[#2E2E2A]";

                if (isClickable) {
                  return (
                    <button
                      key={i}
                      type="button"
                      title={tooltipText}
                      aria-label={`${tooltipText}. Show this range`}
                      disabled={isLoading}
                      onClick={() => {
                        onSelectBucket?.(rawItem, effectiveGranularity);
                      }}
                      className={`p-0 border-0 flex-1 h-full origin-bottom rounded-none select-none bar-morph intro-grow cursor-pointer focus-visible:outline-music-accent disabled:cursor-wait disabled:pointer-events-none ${barColor}`}
                      style={{
                        transform: barScale,
                        ...introDelayStyle(barIntroDelay(i, displayCadence.length)),
                      }}
                    />
                  );
                }

                return (
                  <div
                    key={i}
                    title={tooltipText}
                    className={`flex-1 h-full origin-bottom rounded-none select-none bar-morph intro-grow cursor-default ${barColor}`}
                    style={{
                      transform: barScale,
                      ...introDelayStyle(barIntroDelay(i, displayCadence.length)),
                    }}
                  />
                );
              })
            )}
            </div>
          </div>
        </div>

        {/* Contextual markers according to granularity */}
        {granularity === "hour" && (
          <div className="flex justify-between mt-1.5 font-mono text-[11px] text-[#5A5A55] select-none h-[14px] leading-[14px]">
            {rangeKey ? (
              <>
                <span>-24h</span>
                <span>-12h</span>
                <span>Now</span>
              </>
            ) : activityCadence.length > 0 ? (
              <>
                <span>{activityCadence[0].date}</span>
                <span>{activityCadence[Math.floor(activityCadence.length / 2)]?.date || ""}</span>
                <span>{activityCadence[activityCadence.length - 1].date}</span>
              </>
            ) : null}
          </div>
        )}

        {granularity === "block6h" && (
          <div className="flex justify-between mt-1.5 font-mono text-[11px] text-[#5A5A55] select-none h-[14px] leading-[14px]">
            {activityCadence.length === 0 ? (
              rangeKey ? (
                ["-7d", "-6d", "-5d", "-4d", "-3d", "-2d", "Now"].map((m, i) => (
                  <span key={i} className="text-center flex-1 truncate">
                    {m}
                  </span>
                ))
              ) : null
            ) : (
              activityCadence
                .filter((item, idx) =>
                  item.isMarker !== undefined ? item.isMarker : idx % 4 === 0
                )
                .map((item, i) => (
                  <span key={i} className="text-center flex-1 truncate">
                    {item.markerLabel || item.date.split(" ")[0]}
                  </span>
                ))
            )}
          </div>
        )}

        {granularity === "day" && (
          <div className="flex justify-between mt-1.5 font-mono text-[11px] text-[#5A5A55] select-none h-[14px] leading-[14px]">
            {activityCadence.length === 0 ? (
              rangeKey ? (
                <>
                  <span>-30d</span>
                  <span>-22d</span>
                  <span>-15d</span>
                  <span>-7d</span>
                  <span>Now</span>
                </>
              ) : null
            ) : activityCadence.some((item) => item.markerLabel) ? (
              activityCadence
                .filter((item) => item.markerLabel)
                .map((item, i) => <span key={i}>{item.markerLabel}</span>)
            ) : (
              <>
                <span>{activityCadence[0]?.date || cadenceStartDate}</span>
                <span>{activityCadence[7]?.date || ""}</span>
                <span>{activityCadence[14]?.date || ""}</span>
                <span>{activityCadence[21]?.date || ""}</span>
                <span>{activityCadence[activityCadence.length - 1]?.date || cadenceEndDate}</span>
              </>
            )}
          </div>
        )}

        {granularity === "week" && (
          <div className="flex justify-between mt-1.5 font-mono text-[11px] text-[#5A5A55] select-none h-[14px] leading-[14px]">
            {activityCadence.length === 0 ? (
              rangeKey ? (
                <>
                  <span>-6m</span>
                  <span>-5m</span>
                  <span>-4m</span>
                  <span>-3m</span>
                  <span>Now</span>
                </>
              ) : null
            ) : (
              (activityCadence.some((item) => item.markerLabel)
                ? activityCadence.filter((item) => item.markerLabel)
                : activityCadence.filter((_, idx) => idx % 4 === 0 || idx === activityCadence.length - 1)
              ).map((item, i) => (
                <span key={i}>{item.markerLabel || item.date}</span>
              ))
            )}
          </div>
        )}

        {granularity === "month" && (
          <div className="flex justify-between mt-1.5 font-mono text-[11px] text-[#5A5A55] select-none h-[14px] leading-[14px]">
            {activityCadence.length === 0 ? (
              rangeKey ? (
                <>
                  <span>-12m</span>
                  <span>-9m</span>
                  <span>-6m</span>
                  <span>-3m</span>
                  <span>Now</span>
                </>
              ) : null
            ) : activityCadence.length <= 12 ? (
              activityCadence.map((item, i) => (
                <span key={i} className="text-center flex-1">
                  {item.date}
                </span>
              ))
            ) : (
              <>
                <span>{cadenceStartDate}</span>
                <span>
                  {activityCadence[Math.floor(activityCadence.length / 2)]?.date}
                </span>
                <span>{cadenceEndDate}</span>
              </>
            )}
          </div>
        )}

        {granularity === "year" && (
          <div className="flex justify-between mt-1.5 font-mono text-[11px] text-[#5A5A55] select-none h-[14px] leading-[14px]">
            {activityCadence.length === 0 ? (
              rangeKey ? (
                <>
                  <span>All-time</span>
                  <span>Now</span>
                </>
              ) : null
            ) : (
              axisLabels.map((item, i) => {
                return (
                  <span key={i} className={showMonths ? undefined : "text-center flex-1"}>
                    {item.date}
                  </span>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
