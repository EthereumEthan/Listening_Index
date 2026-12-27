"use client";

import React, { useMemo, useState } from "react";
import { Network } from "lucide-react";
import type { AtlasCoListenGraph } from "@/lib/atlas-types";

interface CoListeningGraphProps {
  graph: AtlasCoListenGraph;
  onOpenSearchArtist?: (artistName: string) => void;
}

const W = 680;
const H = 340;
const CX = W / 2;
const CY = H / 2;

export const CoListeningGraph: React.FC<CoListeningGraphProps> = ({
  graph,
  onOpenSearchArtist,
}) => {
  const [selectedId, setSelectedId] = useState<string>(graph.seeds[0] || graph.nodes[0]?.id || "");

  const layout = useMemo(() => {
    const pos = new Map<string, { x: number; y: number; isSeed: boolean; degree: number }>();
    const seeds = graph.nodes.filter((n) => n.isSeed);
    const others = graph.nodes.filter((n) => !n.isSeed);

    seeds.forEach((s, i) => {
      const angle = (i / Math.max(seeds.length, 1)) * Math.PI * 2 - Math.PI / 2;
      pos.set(s.id, {
        x: CX + Math.cos(angle) * 112,
        y: CY + Math.sin(angle) * 78,
        isSeed: true,
        degree: s.degree,
      });
    });

    others.forEach((n, i) => {
      const linkedSeeds = graph.edges
        .filter((e) => e.source === n.id || e.target === n.id)
        .map((e) => (e.source === n.id ? e.target : e.source))
        .map((id) => pos.get(id))
        .filter((p): p is { x: number; y: number; isSeed: boolean; degree: number } => Boolean(p));

      if (linkedSeeds.length >= 2) {
        const ax = linkedSeeds.reduce((sum, p) => sum + p.x, 0) / linkedSeeds.length;
        const ay = linkedSeeds.reduce((sum, p) => sum + p.y, 0) / linkedSeeds.length;
        const jitter = ((i % 3) - 1) * 16;
        pos.set(n.id, { x: ax + jitter, y: ay + ((i % 2) * 2 - 1) * 12, isSeed: false, degree: n.degree });
      } else if (linkedSeeds.length === 1) {
        const s = linkedSeeds[0];
        const baseAngle = Math.atan2(s.y - CY, s.x - CX);
        const fan = ((i % 3) - 1) * 0.42;
        pos.set(n.id, {
          x: Math.max(58, Math.min(W - 58, s.x + Math.cos(baseAngle + fan) * 98)),
          y: Math.max(30, Math.min(H - 28, s.y + Math.sin(baseAngle + fan) * 74)),
          isSeed: false,
          degree: n.degree,
        });
      } else {
        const angle = (i / Math.max(others.length, 1)) * Math.PI * 2;
        pos.set(n.id, {
          x: CX + Math.cos(angle) * 230,
          y: CY + Math.sin(angle) * 130,
          isSeed: false,
          degree: n.degree,
        });
      }
    });

    return pos;
  }, [graph]);

  const activeId = layout.has(selectedId) ? selectedId : graph.seeds[0] || "";
  const neighbors = useMemo(() => {
    return graph.edges
      .filter((e) => e.source === activeId || e.target === activeId)
      .map((e) => ({
        name: e.source === activeId ? e.target : e.source,
        score: e.score,
      }))
      .sort((a, b) => b.score - a.score);
  }, [graph.edges, activeId]);

  const maxScore = Math.max(1, ...neighbors.map((n) => n.score));

  return (
    <div className="space-y-3.5">
      <div
        className="flex flex-wrap items-center justify-between gap-2 border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5"
        style={{ borderRadius: "var(--theme-radius)" }}
      >
        <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
          <Network className="w-3.5 h-3.5 text-music-accent" />
          <span>Session-based artist co-listening graph</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {graph.seeds.map((seed) => {
            const isSel = seed === activeId;
            return (
              <button
                key={seed}
                type="button"
                onClick={() => setSelectedId(seed)}
                className={`font-mono text-[10px] px-2 py-0.5 border cursor-pointer motion-hover focus-ring ${
                  isSel
                    ? "border-music-accent text-music-accent bg-[var(--surface-inset)]"
                    : "border-[var(--border)] text-[var(--text-subtle)] hover:text-[var(--foreground)] bg-transparent"
                }`}
                style={{ borderRadius: "var(--theme-radius)" }}
              >
                {seed}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-3.5">
        <div
          className="border border-[var(--border)] bg-[var(--surface)] p-3"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Co-listening artist similarity network"
          >
            {graph.edges.map((e, i) => {
              const a = layout.get(e.source);
              const b = layout.get(e.target);
              if (!a || !b) return null;
              const hi = e.source === activeId || e.target === activeId;
              return (
                <line
                  key={i}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={hi ? "var(--music-accent)" : "var(--text-ghost)"}
                  strokeWidth={hi ? 1.8 : 0.85}
                  opacity={hi ? 0.9 : 0.45}
                />
              );
            })}

            {[...layout.entries()].map(([id, node]) => {
              const isSel = id === activeId;
              const r = node.isSeed ? 8.5 : Math.min(7, 4 + node.degree * 0.8);
              return (
                <g key={id} className="cursor-pointer" onClick={() => setSelectedId(id)}>
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={r}
                    fill={node.isSeed || isSel ? "var(--music-accent)" : "var(--surface-inset)"}
                    stroke={isSel ? "var(--foreground)" : "var(--music-accent)"}
                    strokeWidth={isSel ? 1.8 : 1.1}
                  />
                  <text
                    x={node.x}
                    y={node.y + r + 12}
                    textAnchor="middle"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                    fill={isSel || node.isSeed ? "var(--foreground)" : "var(--text-muted)"}
                    style={{ pointerEvents: "none" }}
                  >
                    {id.length > 16 ? `${id.slice(0, 15)}…` : id}
                  </text>
                </g>
              );
            })}
          </svg>
          <p className="font-mono text-[10px] text-[var(--text-faint)] mt-1.5">
            Derived from real ListenBrainz listening sessions — shows which artists appear back-to-back in human queues.
          </p>
        </div>

        <div
          className="border border-[var(--border)] bg-[var(--surface)] p-3.5 flex flex-col justify-between"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <div>
            <div className="font-display text-[15px] text-[var(--foreground)] mb-0.5">
              {activeId}
            </div>
            <div className="font-mono text-[10px] text-[var(--text-subtle)] mb-3">
              {neighbors.length} co-listened artists shown
            </div>
            <div className="space-y-2">
              {neighbors.map((n) => {
                const pct = Math.max(8, Math.round((n.score / maxScore) * 100));
                return (
                  <button
                    key={n.name}
                    type="button"
                    onClick={() => setSelectedId(n.name)}
                    className="w-full text-left py-1 border-0 bg-transparent cursor-pointer focus-ring"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-[var(--foreground)] truncate">{n.name}</span>
                      <span className="text-[var(--text-muted)] tabular-nums shrink-0">
                        {Math.round(n.score)}
                      </span>
                    </div>
                    <div className="h-[3px] bg-[var(--surface-skeleton)] mt-1 overflow-hidden">
                      <div className="h-full bg-music-accent" style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {onOpenSearchArtist && activeId && (
            <button
              type="button"
              onClick={() => onOpenSearchArtist(activeId)}
              className="mt-3 w-full font-mono text-[11px] py-1.5 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-music-accent hover:text-music-accent bg-[var(--surface-inset)] cursor-pointer motion-hover focus-ring"
              style={{ borderRadius: "var(--theme-radius)" }}
            >
              Search {activeId} in your index
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
