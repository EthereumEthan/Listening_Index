import React from "react";
import { themeSwatch, type ThemeDefinition } from "@/lib/themes";

const SHARES = ["46%", "32%", "22%"];

/** Two mood colours and one accent, in the proportions the theme uses them. */
export const ThemeSwatch: React.FC<{ theme: ThemeDefinition }> = ({ theme }) => (
  <span
    aria-hidden="true"
    className="flex h-3 w-[30px] shrink-0 overflow-hidden rounded-full"
    style={{ boxShadow: "0 0 0 1px var(--border-strong)" }}
  >
    {themeSwatch(theme).map((color, i) => (
      <span key={i} style={{ width: SHARES[i], backgroundColor: color }} />
    ))}
  </span>
);
