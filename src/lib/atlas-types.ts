export type AtlasRange = "month" | "all_time";

export interface AtlasCountryArtist {
  name: string;
  listens: number;
}

export interface AtlasCountry {
  code: string; // ISO-3 (e.g. "USA")
  iso2: string; // ISO-2 (e.g. "US")
  name: string;
  listens: number;
  artists: number;
  topArtists: AtlasCountryArtist[];
}

export interface AtlasChartSong {
  name: string;
  artist: string;
  artwork?: string;
  url?: string;
}

export interface AtlasNeighborNode {
  userName: string;
  similarity: number;
}

export interface AtlasNeighborEdge {
  source: string;
  target: string;
  similarity: number;
}

export interface AtlasNeighborGraph {
  root: string;
  nodes: AtlasNeighborNode[];
  edges: AtlasNeighborEdge[];
}

export interface AtlasCoListenNode {
  id: string;
  isSeed: boolean;
  degree: number;
}

export interface AtlasCoListenEdge {
  source: string;
  target: string;
  score: number;
}

export interface AtlasCoListenGraph {
  seeds: string[];
  nodes: AtlasCoListenNode[];
  edges: AtlasCoListenEdge[];
}

export interface AtlasPayload {
  source: "live" | "snapshot";
  range: AtlasRange;
  fetchedAt: string;
  countries: AtlasCountry[];
  countryCharts: Record<string, AtlasChartSong[]>;
  neighbors: AtlasNeighborGraph;
  coListening: AtlasCoListenGraph;
}

export interface RadioStation {
  stationuuid: string;
  name: string;
  url: string;
  country: string;
  countrycode: string;
  tags: string;
  bitrate: number;
  favicon?: string;
  codec?: string;
}

export interface ListeningInsightsPayload {
  source: "database" | "demo";
  rangeLabel: string;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  repeatRatePct: number; // % of plays that are repeat listens of already-heard tracks
  discoveryRatePct: number; // % of plays that are first-time track plays
  concentrationTop5Pct: number; // % of plays belonging to top 5 artists
  artistsPer100Plays: number;
  peakHour: number | null;
  forgottenFavorites: Array<{
    key: string;
    name: string;
    kind: "artist" | "track";
    artist?: string;
    plays: number;
    lastPlayedAt: string;
    daysSince: number;
  }>;
  topLoops: Array<{
    key: string;
    name: string;
    artist: string;
    plays: number;
  }>;
}
