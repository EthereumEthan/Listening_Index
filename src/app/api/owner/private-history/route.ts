import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedAdminRequest } from "@/lib/admin-auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { localHistory } from "@/lib/private-history";
import { liveTrack, recentPlays } from "@/lib/local-spotify";

const headers = {
  "Cache-Control":"private, no-store",
  "Cross-Origin-Resource-Policy":"same-origin",
  "X-Content-Type-Options":"nosniff",
};
const reply = (data: unknown,status=200) => NextResponse.json(data,{headers,status});

async function boundedJson(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 2_000_000) { await reader.cancel(); return null; }
    parts.push(value);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

export async function POST(request: NextRequest) {
  if (process.env.PRIVATE_SPOTIFY_LOCAL !== "true" || process.env.NODE_ENV === "production")
    return reply({error:"Disabled"},404);
  const host = request.headers.get("host");
  if (!host || !/^127\.0\.0\.1(:\d{1,5})?$/.test(host) ||
      request.headers.get("origin") !== "http://" + host ||
      ![null,"same-origin"].includes(request.headers.get("sec-fetch-site")) ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply({error:"Local requests only"},403);
  if (!isAuthorizedAdminRequest(request)) return reply({error:"Sign in again"},401);
  const {blockedResponse} = await enforceRateLimit(request, {name:"private-history",limit:60,windowSeconds:60});
  if (blockedResponse) return reply({error:"Please wait before retrying"},429);
  const data = await boundedJson(request).catch(() => null);
  try {
    switch (data?.action) {
      case "live": return reply({live:await liveTrack()});
      case "read": return reply(localHistory([]));
      case "sync": return reply(localHistory(await recentPlays()));
      case "import":
        if (Array.isArray(data.plays) && data.plays.length > 0 && data.plays.length <= 2000)
          return reply(localHistory(data.plays));
    }
    return reply({error:"Invalid or oversized request"},400);
  } catch {
    return reply({error:"Could not complete this request. Check Spotify access, local storage and encryption settings."},503);
  }
}
