"use client";

import React, { useEffect, useRef, useState } from "react";
import { scrollBehavior } from "@/lib/motion";
import {
  DEFAULT_QOL_PREFS,
  QOL_PREFS_EVENT,
  QOL_PREFS_STORAGE_KEY,
  applyVisualPrefsToDom,
  loadQolPrefs,
  updateQolPrefs,
  type QolPrefs,
} from "@/lib/qol-prefs";
import type { TastePhase } from "@/lib/taste/types";
import {
  formatTasteDateSpan,
  inclusiveWeeks,
  type TasteRowItem,
} from "@/lib/taste/view";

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

  const update = (patch: Partial<QolPrefs> | ((prev: QolPrefs) => QolPrefs)) => {
    const next = updateQolPrefs(patch);
    setPrefs(next);
    applyVisualPrefsToDom(next);
  };

  return [prefs, update];
}

export interface TastePhaseCardsProps {
  items: TasteRowItem[];
  selectedPhaseId: string | null;
  onSelectPhase: (phase: TastePhase) => void;
}

interface PhaseContinuityLink {
  fromId: string;
  toId: string;
  toPhase: TastePhase;
  fromIndex: number;
  toIndex: number;
  sharedNames: string[];
  overlapPct: number;
}

export const TastePhaseCards: React.FC<TastePhaseCardsProps> = ({
  items,
  selectedPhaseId,
  onSelectPhase,
}) => {
  const [prefs, updatePrefs] = useSafeQolPrefs();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevSelectedRef = useRef<string | null>(null);

  useEffect(() => {
    if (selectedPhaseId && selectedPhaseId !== prevSelectedRef.current) {
      const row = rowRef.current;
      const card = cardRefs.current.get(selectedPhaseId);
      if (row && card) {
        const target =
          card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2;
        row.scrollTo({ left: Math.max(0, target), behavior: scrollBehavior() });
      }
    }
    prevSelectedRef.current = selectedPhaseId;
  }, [selectedPhaseId]);

  const handlePhaseNoteChange = (phaseId: string, value: string) => {
    updatePrefs((prev) => {
      const nextNotes = { ...prev.phaseNotes };
      if (value.length === 0) {
        delete nextNotes[phaseId];
      } else {
        nextNotes[phaseId] = value;
      }
      return { ...prev, phaseNotes: nextNotes };
    });
  };

  // #48 Compute adjacent non-gap taste phase continuity via shared top artists
  const activePhases = items
    .filter((item) => !item.phase.isGap)
    .map((item) => item.phase);
  const continuityLinks: PhaseContinuityLink[] = [];
  for (let i = 1; i < activePhases.length; i++) {
    const prev = activePhases[i - 1];
    const cur = activePhases[i];
    const prevSet = new Map(
      prev.topArtists.map((a) => [a.name.toLowerCase(), a.name]),
    );
    const curSet = new Map(
      cur.topArtists.map((a) => [a.name.toLowerCase(), a.name]),
    );
    const sharedNames: string[] = [];
    for (const [k, name] of curSet.entries()) {
      if (prevSet.has(k)) sharedNames.push(name);
    }
    const unionSize = new Set([...prevSet.keys(), ...curSet.keys()]).size;
    const overlapPct =
      unionSize > 0 ? Math.round((sharedNames.length / unionSize) * 100) : 0;
    continuityLinks.push({
      fromId: prev.id,
      toId: cur.id,
      toPhase: cur,
      fromIndex: i,
      toIndex: i + 1,
      sharedNames,
      overlapPct,
    });
  }

  const handleScrollBy = (delta: number) => {
    const row = rowRef.current;
    if (!row) return;
    if (typeof row.scrollBy === "function") {
      row.scrollBy({ left: delta, behavior: scrollBehavior() });
    } else if (typeof row.scrollTo === "function") {
      row.scrollTo({
        left: Math.max(0, (row.scrollLeft || 0) + delta),
        behavior: scrollBehavior(),
      });
    }
  };

  if (items.length === 0) return null;

  const hasGradual = items.some(
    (item) => !item.phase.isGap && item.shiftIn?.kind === "gradual",
  );
  const hasGap = items.some((item) => Boolean(item.phase.isGap));
  const hasMultiple = items.length > 1;
  let activeOrdinal = 0;

  return (
    <div className="w-full mb-4">
      <div
        ref={rowRef}
        className="relative flex items-stretch gap-0 overflow-x-auto pt-1 px-1 -mt-1 -mx-1 pb-2 snap-x snap-mandatory md:snap-none"
      >
        {items.map((item, idx) => {
          const showConnector = idx > 0;
          const { phase } = item;
          const gradualShift =
            !phase.isGap && item.shiftIn?.kind === "gradual"
              ? item.shiftIn
              : null;

          const connector = showConnector ? (
            gradualShift ? (
              <div
                aria-hidden="true"
                className="flex-none w-[30px] md:w-[34px] flex flex-col items-center justify-center gap-1 font-mono text-[10px] text-[#5A5A55] select-none"
              >
                <span
                  className="block w-[22px] md:w-[24px] h-[8px] rounded-[1px]"
                  style={{
                    background: `linear-gradient(90deg, var(--taste-tone-${
                      item.tone === "a" ? "b" : "a"
                    }), var(--taste-tone-${item.tone}))`,
                  }}
                />
                <span>{gradualShift.widthWeeks}w</span>
              </div>
            ) : (
              <div
                aria-hidden="true"
                className="flex-none w-[24px] md:w-[34px] flex flex-col items-center justify-center select-none"
              >
                <span className="block w-[14px] border-t border-[#C9C9C0]" />
              </div>
            )
          ) : null;

          const isSelected = phase.id === selectedPhaseId;
          const weeks = inclusiveWeeks(phase.start, phase.end);
          const noteValue = prefs.phaseNotes[phase.id] ?? "";

          if (phase.isGap) {
            return (
              <React.Fragment key={phase.id}>
                {connector}
                <div className="flex-none w-[180px] snap-center flex flex-col gap-1">
                  <button
                    ref={(el) => {
                      if (el) {
                        cardRefs.current.set(phase.id, el);
                      } else {
                        cardRefs.current.delete(phase.id);
                      }
                    }}
                    type="button"
                    aria-pressed={isSelected}
                    data-taste-phase={phase.id}
                    data-taste-gap="true"
                    onClick={() => onSelectPhase(phase)}
                    className={`w-full flex-1 border bg-[#0B0B0A] px-3 py-2.5 text-left cursor-pointer motion-hover focus-ring active:scale-[0.99] flex flex-col justify-between ${
                      isSelected
                        ? "border-music-accent"
                        : "border-dashed border-[#2A2A24] hover:border-[#47473B]"
                    }`}
                  >
                    <div>
                      <div className="font-mono text-[11px] text-[#5A5A55] leading-snug">
                        {formatTasteDateSpan(phase.start, phase.end)} &middot; {weeks}w
                      </div>
                      <div className="font-mono text-[12px] text-[#8A8A82] mt-1 leading-snug">
                        {phase.plays.toLocaleString("en-US")} plays
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-[#5A5A55] mt-2">
                      {phase.plays > 0 ? "Low activity" : "No data"}
                    </div>
                  </button>
                  <input
                    type="text"
                    value={noteValue}
                    onChange={(e) => handlePhaseNoteChange(phase.id, e.target.value)}
                    placeholder="Add note..."
                    aria-label={`Note for gap ${formatTasteDateSpan(phase.start, phase.end)}`}
                    className="w-full bg-[#0B0B0A] border border-[#1C1C1A] focus:border-[#3A3A32] px-2 py-0.5 font-mono text-[10px] text-[#EDEDE8] placeholder:text-[#4A4A46] focus-ring"
                  />
                </div>
              </React.Fragment>
            );
          }

          activeOrdinal += 1;
          const phaseLabel = `P${activeOrdinal}`;
          const topArtists = phase.topArtists.slice(0, 3);
          const maxShare = topArtists[0]?.share || 1;

          return (
            <React.Fragment key={phase.id}>
              {connector}
              <div className="flex-none w-[210px] snap-center flex flex-col gap-1">
                <button
                  ref={(el) => {
                    if (el) {
                      cardRefs.current.set(phase.id, el);
                    } else {
                      cardRefs.current.delete(phase.id);
                    }
                  }}
                  type="button"
                  aria-pressed={isSelected}
                  data-taste-phase={phase.id}
                  onClick={() => onSelectPhase(phase)}
                  className={`w-full flex-1 border bg-[#0B0B0A] px-3 py-2.5 text-left cursor-pointer motion-hover focus-ring active:scale-[0.99] ${
                    isSelected
                      ? "border-music-accent"
                      : "border-[#1C1C1A] hover:border-[#383830]"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2 font-mono text-[11px] text-[#5A5A55] leading-snug">
                    <span className="truncate">
                      {formatTasteDateSpan(phase.start, phase.end)} &middot; {weeks}w
                    </span>
                    <span className="text-[10px] text-[#6A6A64] flex-none">{phaseLabel}</span>
                  </div>
                  <div className="font-mono text-[12px] text-[#EDEDE8] mt-1 mb-2 leading-snug">
                    {phase.plays.toLocaleString("en-US")} plays
                  </div>
                  <div className="flex flex-col">
                    {topArtists.map((artist) => {
                      const barPct = Math.max(
                        0,
                        Math.min(100, Math.round((artist.share * 100) / maxShare)),
                      );
                      const sharePct = Math.round(artist.share * 100);
                      return (
                        <div
                          key={artist.name}
                          className="grid grid-cols-[minmax(0,1fr)_50px_30px] gap-2 items-center font-mono text-[11px] py-[2px]"
                        >
                          <span className="truncate text-[#EDEDE8]">
                            {artist.name}
                          </span>
                          <span className="block h-[6px] bg-[#1C1C1A]">
                            <span
                              className="block h-[6px] bg-music-accent"
                              style={{ width: `${barPct}%` }}
                            />
                          </span>
                          <span className="text-[#5A5A55] text-right tabular-nums">
                            {sharePct}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </button>
                {/* #47 Inline rename / personal note input persisted in prefs.phaseNotes */}
                <input
                  type="text"
                  value={noteValue}
                  onChange={(e) => handlePhaseNoteChange(phase.id, e.target.value)}
                  placeholder="Label or note..."
                  aria-label={`Label or note for phase ${phaseLabel}`}
                  className="w-full bg-[#0B0B0A] border border-[#1C1C1A] focus:border-[#3A3A32] px-2 py-0.5 font-mono text-[10px] text-[#EDEDE8] placeholder:text-[#4A4A46] focus-ring"
                />
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* #49 Compact jump links / scroll buttons & legend */}
      {(hasGradual || hasGap || hasMultiple) && (
        <div className="flex items-center justify-between gap-3 flex-wrap font-mono text-[10px] text-[#5A5A55] mt-1.5 select-none">
          <div className="flex items-center gap-3.5 flex-wrap">
            {hasGradual && (
              <span className="inline-flex items-center">
                <i
                  aria-hidden="true"
                  className="inline-block w-[18px] h-[8px] rounded-[1px] mr-1.5"
                  style={{
                    background:
                      "linear-gradient(90deg, var(--taste-tone-a), var(--taste-tone-b))",
                  }}
                />
                gradual shift
              </span>
            )}
            {hasGap && (
              <span className="inline-flex items-center">
                <i
                  aria-hidden="true"
                  className="inline-block w-[14px] h-[8px] rounded-[1px] mr-1.5 taste-gap"
                />
                no data
              </span>
            )}
          </div>

          {hasMultiple && (
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onClick={() => handleScrollBy(-240)}
                aria-label="Scroll taste phases left"
                className="px-1.5 py-0.5 border border-[#1C1C1A] bg-[#0B0B0A] text-[#8A8A83] hover:text-[#EDEDE8] cursor-pointer motion-hover focus-ring"
              >
                ←
              </button>
              {(() => {
                let n = 0;
                return items.map((item) => {
                  const isSel = item.phase.id === selectedPhaseId;
                  const shortText = item.phase.isGap
                    ? "Gap"
                    : `P${++n}`;
                  return (
                    <button
                      key={`jump-${item.phase.id}`}
                      type="button"
                      onClick={() => onSelectPhase(item.phase)}
                      title={`Jump to ${formatTasteDateSpan(item.phase.start, item.phase.end)}`}
                      className={`px-1.5 py-0.5 border cursor-pointer motion-hover focus-ring ${
                        isSel
                          ? "border-music-accent/70 bg-[#181614] text-music-accent"
                          : "border-[#1C1C1A] bg-[#0B0B0A] text-[#6A6A64] hover:text-[#EDEDE8]"
                      }`}
                    >
                      {shortText}
                    </button>
                  );
                });
              })()}
              <button
                type="button"
                onClick={() => handleScrollBy(240)}
                aria-label="Scroll taste phases right"
                className="px-1.5 py-0.5 border border-[#1C1C1A] bg-[#0B0B0A] text-[#8A8A83] hover:text-[#EDEDE8] cursor-pointer motion-hover focus-ring"
              >
                →
              </button>
            </div>
          )}
        </div>
      )}

      {/* #48 Phase continuity pill strip comparing adjacent non-gap phases by shared artists */}
      {continuityLinks.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap mt-2 font-mono text-[10px] text-[#6A6A64]">
          <span className="text-[#5A5A55] flex-none">Continuity</span>
          {continuityLinks.map((link) => {
            const titleText =
              link.sharedNames.length > 0
                ? `Shared artists: ${link.sharedNames.join(", ")}`
                : "No shared top artists between adjacent phases";
            return (
              <button
                key={`cont-${link.fromId}-${link.toId}`}
                type="button"
                onClick={() => onSelectPhase(link.toPhase)}
                title={titleText}
                className="px-2 py-0.5 border border-[#1C1C1A] bg-[#0B0B0A] hover:border-[#383830] text-[#8A8A83] hover:text-[#EDEDE8] cursor-pointer motion-hover focus-ring tabular-nums"
              >
                P{link.fromIndex} → P{link.toIndex}:{" "}
                {link.sharedNames.length > 0
                  ? `${link.sharedNames.length} shared (${link.overlapPct}%)`
                  : "0 shared"}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
