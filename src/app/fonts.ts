import {
  Anton,
  DM_Sans,
  Figtree,
  Fraunces,
  IBM_Plex_Mono,
  Inter_Tight,
  Newsreader,
  Plus_Jakarta_Sans,
  Spline_Sans_Mono,
} from "next/font/google";

// Every font is downloaded at build time and served from this site, so no
// visitor's browser ever talks to Google.

// The default Terminal theme, preloaded because most first visits show it.
const ibmPlexMono = IBM_Plex_Mono({
  variable: "--font-ibm-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

const splineSansMono = Spline_Sans_Mono({
  variable: "--font-spline-sans-mono",
  subsets: ["latin"],
});

// The other themes' fonts. `preload: false` keeps them off the wire until a
// theme that uses them is on screen.
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  axes: ["opsz"],
  preload: false,
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz"],
  preload: false,
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  preload: false,
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  preload: false,
});

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  preload: false,
});

const anton = Anton({
  variable: "--font-anton",
  subsets: ["latin"],
  weight: "400",
  preload: false,
});

const interTight = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin"],
  preload: false,
});

/** Class names that define every `--font-*` variable globals.css refers to. */
export const fontVariables = [
  ibmPlexMono,
  splineSansMono,
  newsreader,
  fraunces,
  dmSans,
  plusJakartaSans,
  figtree,
  anton,
  interTight,
]
  .map((font) => font.variable)
  .join(" ");
