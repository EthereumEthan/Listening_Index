import { test } from "node:test";
import assert from "node:assert/strict";
import { __setMockOwnerCredentialForTesting } from "../src/lib/owner-spotify";
import { fetchRecentlyPlayed, resetSpotifyTokenCache, SpotifyApiError } from "../src/lib/spotify";

const cases = [
  ["ok", 200], ["empty", 200], ["expired", 200], ["persistent401", 401],
  ["denied", 403], ["missing", 404], ["limited", 429], ["server", 500],
  ["gateway", 502], ["unavailable", 503], ["timeout", 504], ["badJson", 502],
  ["badItems", 502], ["refresh400", 400], ["refresh401", 401], ["refresh429", 429],
  ["refresh503", 503], ["refreshBadJson", 502], ["refreshNoToken", 502], ["refreshBadExpiry", 502],
] as const;

for (const secret of [false, true]) {
  for (const [scenario, expected] of cases) {
    test((secret ? "confidential" : "PKCE") + " / " + scenario + " / limits 1..50", async (t) => {
      const original = { ...process.env };
      t.after(() => {
        process.env = original;
        __setMockOwnerCredentialForTesting(undefined);
        resetSpotifyTokenCache();
      });
      process.env.SPOTIFY_CLIENT_ID = "test-id";
      if (secret) process.env.SPOTIFY_CLIENT_SECRET = "test-secret";
      else delete process.env.SPOTIFY_CLIENT_SECRET;
      __setMockOwnerCredentialForTesting({ refreshToken: "test-refresh", displayName: null });
      let refreshes = 0, reads = 0, limit = 0;
      const errorResponse = () => new Response("upstream", {status: expected, headers: {"Retry-After":"17"}});
      t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        const headers = new Headers(init.headers);
        assert.ok(init.signal);
        if (url === "https://accounts.spotify.com/api/token") {
          refreshes++;
          const body = new URLSearchParams(String(init.body));
          assert.equal(body.get("refresh_token"), "test-refresh");
          assert.equal(body.get("client_id"), secret ? null : "test-id");
          assert.equal(headers.get("Authorization"), secret ? "Basic " + Buffer.from("test-id:test-secret").toString("base64") : null);
          if (scenario === "refreshBadJson") return new Response("{");
          if (scenario === "refreshNoToken") return Response.json({ expires_in: 3600 });
          if (scenario === "refreshBadExpiry") return Response.json({ access_token: "bad", expires_in: 0 });
          if (scenario.startsWith("refresh")) return errorResponse();
          return Response.json({access_token: "access-" + refreshes, expires_in: 3600});
        }
        reads++;
        assert.equal(url, "https://api.spotify.com/v1/me/player/recently-played?limit=" + limit);
        const auth = headers.get("Authorization");
        assert.match(auth ?? "", /^Bearer access-[12]$/);
        if (scenario === "expired" && auth === "Bearer access-1") return new Response(null, {status:401});
        if (scenario === "badJson") return new Response("{");
        if (scenario === "badItems") return Response.json({items:null});
        if (expected !== 200) return errorResponse();
        return Response.json({items: scenario === "empty" ? [] : Array.from({length:limit}, (_,i) => ({played_at:i}))});
      });
      for (limit = 1; limit <= 50; limit++) {
        resetSpotifyTokenCache();
        refreshes = reads = 0;
        const parallel = 1 + (limit - 1) % 5;
        await Promise.all(Array.from({length:parallel}, async () => {
          if (expected === 200) {
            const result = await fetchRecentlyPlayed(limit);
            assert.equal(result.items.length, scenario === "empty" ? 0 : limit);
          } else {
            await assert.rejects(fetchRecentlyPlayed(limit), (e: unknown) =>
              e instanceof SpotifyApiError && e.status === expected && (expected !== 429 || e.retryAfter === 17));
          }
        }));
        const retry = scenario === "expired" || scenario === "persistent401";
        assert.equal(refreshes, retry ? 2 : 1, "refresh count at limit " + limit);
        assert.equal(reads, scenario.startsWith("refresh") ? 0 : parallel * (retry ? 2 : 1));
      }
    });
  }
}
