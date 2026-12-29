import { isSpotifyTrackId, truncateToSeconds } from "./history-parser";

export type PrivatePlay = { trackId: string; trackName: string; artistName: string; playedAt: string };
export type PrivateSummary = {
  count: number;
  recent: PrivatePlay[];
  artists: [string, number][];
  added: number;
};

export function cleanLabel(value: unknown): value is string {
  return typeof value === "string" && value.length <= 300 && !!value.trim() && !/\p{Cc}/u.test(value);
}

// Rebuild from an allowlist even when the client has already filtered the export.
export function privatePlay(input: unknown): PrivatePlay {
  if (!input || typeof input !== "object") throw new Error("Invalid play");
  const {trackId, trackName, artistName, playedAt} = input as PrivatePlay;
  if (!isSpotifyTrackId(trackId) || !cleanLabel(trackName) || !cleanLabel(artistName) ||
      typeof playedAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(playedAt) ||
      !Number.isFinite(Date.parse(playedAt)) || Date.parse(playedAt) > Date.now() + 300000 ||
      Date.parse(playedAt) < Date.UTC(2006,0,1)) throw new Error("Invalid play");
  return {trackId, trackName:trackName.trim(), artistName:artistName.trim(), playedAt:truncateToSeconds(playedAt)};
}
