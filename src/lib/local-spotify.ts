import { readFileSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { parse } from "dotenv";
import { isConfigured } from "./env-value";
import { refreshAccessToken } from "./spotify";
import { cleanLabel, privatePlay, type PrivatePlay } from "./private-play";

let cached: { value:string; until:number } | undefined;
let pending: Promise<string> | undefined;
let cooldown = 0;

function checkStatus(response: Response) {
  if (response.status === 429) {
    const delay = Number(response.headers.get("retry-after"));
    cooldown = Date.now() + (Number.isFinite(delay) && delay > 0 ? delay : 60) * 1000;
  }
  if (!response.ok) throw new Error("Spotify HTTP " + response.status);
}

async function refresh() {
  const file = ".env.local";
  const lock = file + ".spotify-lock";
  writeFileSync(lock, "", { flag:"wx", mode:0o600 });
  try {
    const source = readFileSync(file,"utf8");
    const env = parse(source);
    const id = env.SPOTIFY_CLIENT_ID || env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID;
    const token = env.SPOTIFY_REFRESH_TOKEN;
    if (!isConfigured(id) || !isConfigured(token)) throw new Error("Missing credentials");
    const response = await refreshAccessToken(token,id,env.SPOTIFY_CLIENT_SECRET);
    checkStatus(response);
    const data = await response.json();
    if (typeof data.access_token !== "string" || !data.access_token || !Number.isFinite(data.expires_in) ||
        data.expires_in <= 0) throw new Error("Invalid token response");
    if (data.refresh_token && data.refresh_token !== token) {
      if (typeof data.refresh_token !== "string" || /[\r\n]/.test(data.refresh_token)) throw new Error("Invalid refresh token");
      const updated = source.replace(/^SPOTIFY_REFRESH_TOKEN=.*$/m, () =>
        "SPOTIFY_REFRESH_TOKEN=" + JSON.stringify(data.refresh_token));
      if (parse(updated).SPOTIFY_REFRESH_TOKEN !== data.refresh_token || readFileSync(file,"utf8") !== source)
        throw new Error("Config changed");
      const temp = file + ".rotate-" + process.pid;
      writeFileSync(temp, updated, { flag:"wx", mode:0o600 });
      renameSync(temp,file);
    }
    cached = {value:data.access_token, until:Date.now()+(data.expires_in-60)*1000};
    return cached.value;
  } finally { unlinkSync(lock); }
}

export async function localSpotify(endpoint: "recently-played?limit=50" | "currently-playing" | "") {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (Date.now() < cooldown) throw new Error("Spotify cooldown");
    const token = cached && cached.until > Date.now() ? cached.value :
      await (pending ??= refresh().finally(() => { pending = undefined; }));
    const response = await fetch("https://api.spotify.com/v1/me/player" + (endpoint ? "/" + endpoint : ""), {
      headers:{Authorization:"Bearer " + token}, cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000)
    });
    if (response.status === 401) {
      if (cached?.value === token) cached = undefined;
      if (!attempt) continue;
    }
    checkStatus(response);
    return response;
  }
  throw new Error("Spotify authorization failed");
}

export async function recentPlays() {
  const {items} = await (await localSpotify("recently-played?limit=50")).json();
  if (!Array.isArray(items) || items.length > 50) throw new Error("Invalid history");
  const plays: PrivatePlay[] = [];
  for (const row of items) {
    const track = row?.track;
    if (!track?.id || track.is_local || track.type !== "track") continue;
    plays.push(privatePlay({trackId:track.id,trackName:track.name,artistName:track.artists?.[0]?.name,playedAt:row.played_at}));
  }
  return plays;
}

export async function liveTrack() {
  const response = await localSpotify("currently-playing");
  if (response.status === 204) return null;
  const {item,is_playing} = await response.json();
  if (!is_playing || item?.type !== "track" || item.is_local || !cleanLabel(item.name) ||
      !cleanLabel(item.artists?.[0]?.name)) return null;
  return {trackName:item.name,artistName:item.artists[0].name};
}
