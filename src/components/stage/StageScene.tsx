import React from "react";
import { VioletBeams } from "./VioletBeams";

// The backdrop behind the header, tabs and headline. All three scenes are in
// the page and stage.css shows the one that belongs to the current theme, so a
// saved theme never flashes the wrong one. Images load only when shown.

export const StageScene: React.FC = () => (
  <div className="stage-scene theme-backdrop-layer" aria-hidden="true">
    <div className="scene scene-cherry">
      <span className="cherry-glow" />
    </div>
    <div className="scene scene-sky">
      <span className="cloud cloud-far" />
      <span className="cloud cloud-near" />
    </div>
    <div className="scene scene-violet">
      <VioletBeams />
    </div>
  </div>
);

const LINES = [1, 2, 3, 4] as const;

/** Midnight cherry's hairline grid, with a light at every crossing. */
export const CherryGrid: React.FC = () => (
  <div className="cherry-grid" aria-hidden="true">
    {LINES.map((x) => (
      <span key={x} className="grid-col" style={{ left: `var(--x${x})` }} />
    ))}
    {LINES.map((y) => (
      <span key={y} className="grid-row" style={{ top: `var(--y${y})` }} />
    ))}
    {LINES.flatMap((y) =>
      LINES.map((x) => (
        <i key={`${x}-${y}`} className="grid-dot" data-at={`${x}-${y}`} style={{ left: `var(--x${x})`, top: `var(--y${y})` }} />
      ))
    )}
  </div>
);
