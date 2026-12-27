"use client";

import React, { useMemo, useState } from "react";
import { Users, Loader2, ExternalLink } from "lucide-react";
import type { AtlasNeighborGraph } from "@/lib/atlas-types";

interface TasteNeighborsGraphProps {
  graph: AtlasNeighborGraph;
  onExploreUser: (username: string) => void;
  isLoadingUser: boolean;
  defaultUserHint?: string;
}

const W = 680;
const H = 330;
const CX = W / 2;
const CY = H / 2;

export const TasteNeighborsGraph: React.FC<TasteNeighborsGraphProps> = ({
  graph,
  onExploreUser,
  isLoadingUser,
  defaultUserHint,
}) => {
  const [userInput, setUserInput] = useState(graph.root || defaultUserHint || "");
  const [selectedUser, setSelectedUser] = useState<string>(graph.root);

  const layout = useMemo(() => {
    const pos = new Map<string, { x: number; y: number; sim: number; isRoot: boolean }>();
    const peers = graph.nodes.filter((n) => n.userName !== graph.root);
    pos.set(graph.root, { x: CX, y: CY, sim: 1, isRoot: true });

    peers.forEach((p, idx) => {
      const angle = (idx / Math.max(peers.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const dist = 78 + (1 - Math.min(0.99, Math.max(0.1, p.similarity))) * 155;
      const x = CX + Math.cos(angle) * Math.min(dist, CX - 56);
      const y = CY + Math.sin(angle) * Math.min(dist * 0.78, CY - 34);
      pos.set(p.userName, { x, y, sim: p.similarity, isRoot: false });
    });

    return pos;
  }, [graph]);

  const activeUser = layout.has(selectedUser) ? selectedUser : graph.root;

  const connectedPeers = useMemo(() => {
    return graph.edges
      .filter((e) => e.source === activeUser || e.target === activeUser)
      .map((e) => ({
        userName: e.source === activeUser ? e.target : e.source,
        similarity: e.similarity,
      }))
      .sort((a, b) => b.similarity - a.similarity);
  }, [graph.edges, activeUser]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = userInput.trim();
    if (!trimmed) return;
    onExploreUser(trimmed);
  };

  return (
    <div className="space-y-3.5">
      {/* Username explorer bar */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap items-center justify-between gap-2.5 border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5"
        style={{ borderRadius: "var(--theme-radius)" }}
      >
        <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
          <Users className="w-3.5 h-3.5 text-music-accent" />
          <span>ListenBrainz 2-hop taste neighborhood</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            placeholder="your_username"
            aria-label="ListenBrainz username"
            className="bg-[var(--surface-inset)] border border-[var(--border-strong)] text-[var(--foreground)] font-mono text-[11px] px-2.5 py-1 w-40 focus:border-music-accent focus:outline-none"
            style={{ borderRadius: "var(--theme-radius)" }}
          />
          <button
            type="submit"
            disabled={isLoadingUser}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] px-3 py-1 border border-music-accent text-music-accent hover:bg-music-accent/15 bg-transparent cursor-pointer motion-hover focus-ring disabled:opacity-60"
            style={{ borderRadius: "var(--theme-radius)" }}
          >
            {isLoadingUser && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Explore</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-3.5">
        {/* Constellation SVG */}
        <div
          className="border border-[var(--border)] bg-[var(--surface)] p-3"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`Taste neighbor constellation for ${graph.root}`}
          >
            {/* Subtle concentric distance rings */}
            {[60, 110, 160].map((r) => (
              <ellipse
                key={r}
                cx={CX}
                cy={CY}
                rx={r}
                ry={r * 0.78}
                fill="none"
                stroke="var(--border-subtle)"
                strokeDasharray="2 4"
              />
            ))}

            {/* Edges */}
            {graph.edges.map((e, i) => {
              const a = layout.get(e.source);
              const b = layout.get(e.target);
              if (!a || !b) return null;
              const isHighlighted = e.source === activeUser || e.target === activeUser;
              return (
                <line
                  key={i}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isHighlighted ? "var(--music-accent)" : "var(--text-ghost)"}
                  strokeWidth={isHighlighted ? 1.15 + e.similarity * 0.9 : 0.75}
                  opacity={isHighlighted ? 0.85 : 0.45}
                />
              );
            })}

            {/* Nodes */}
            {[...layout.entries()].map(([userName, node]) => {
              const isSelected = userName === activeUser;
              const r = node.isRoot ? 9 : isSelected ? 7 : 4.2 + node.sim * 2.8;
              return (
                <g
                  key={userName}
                  className="cursor-pointer"
                  onClick={() => setSelectedUser(userName)}
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={r}
                    fill={node.isRoot || isSelected ? "var(--music-accent)" : "var(--surface-inset)"}
                    stroke={isSelected ? "var(--foreground)" : "var(--music-accent)"}
                    strokeWidth={node.isRoot ? 1.8 : 1.1}
                  />
                  <text
                    x={node.x}
                    y={node.y - r - 5}
                    textAnchor="middle"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                    fill={isSelected || node.isRoot ? "var(--foreground)" : "var(--text-muted)"}
                    style={{ pointerEvents: "none" }}
                  >
                    {userName.length > 14 ? `${userName.slice(0, 13)}…` : userName}
                  </text>
                </g>
              );
            })}
          </svg>
          <p className="font-mono text-[10px] text-[var(--text-faint)] mt-1.5">
            Closer nodes share higher taste similarity. Cross-edges reveal mutual listener clusters.
          </p>
        </div>

        {/* Selected User Details */}
        <div
          className="border border-[var(--border)] bg-[var(--surface)] p-3.5 flex flex-col justify-between"
          style={{ borderRadius: "var(--theme-radius)" }}
        >
          <div>
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="min-w-0">
                <div className="font-display text-[15px] text-[var(--foreground)] truncate">
                  {activeUser}
                </div>
                <div className="font-mono text-[10px] text-[var(--text-subtle)]">
                  {connectedPeers.length} mutual links in cluster
                </div>
              </div>
              <a
                href={`https://listenbrainz.org/user/${encodeURIComponent(activeUser)}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--text-faint)] hover:text-music-accent shrink-0 focus-ring"
                title="Open on ListenBrainz"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="space-y-2 max-h-[220px] overflow-y-auto scrollbar-hidden">
              {connectedPeers.map((peer) => {
                const pct = Math.round(peer.similarity * 100);
                return (
                  <button
                    key={peer.userName}
                    type="button"
                    onClick={() => setSelectedUser(peer.userName)}
                    className="w-full text-left py-1.5 border-b border-[var(--border-subtle)] last:border-b-0 cursor-pointer bg-transparent border-x-0 border-t-0 hover:text-music-accent motion-hover focus-ring"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-[var(--foreground)] truncate">{peer.userName}</span>
                      <span className="text-music-accent tabular-nums shrink-0">{pct}%</span>
                    </div>
                    <div className="h-[3px] bg-[var(--surface-skeleton)] mt-1 overflow-hidden">
                      <div className="h-full bg-music-accent" style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {activeUser !== graph.root && (
            <button
              type="button"
              onClick={() => {
                setUserInput(activeUser);
                onExploreUser(activeUser);
              }}
              className="mt-3 w-full font-mono text-[11px] py-1.5 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-music-accent hover:text-music-accent bg-[var(--surface-inset)] cursor-pointer motion-hover focus-ring"
              style={{ borderRadius: "var(--theme-radius)" }}
            >
              Re-center graph on {activeUser}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
