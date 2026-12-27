import { test } from "node:test";
import assert from "node:assert/strict";
import { DistributedCacheStore, getRedisRestConfig } from "../src/lib/cache-store";

test("getRedisRestConfig ignores empty or placeholder env values", () => {
  assert.equal(getRedisRestConfig({}), null);
  assert.equal(
    getRedisRestConfig({ UPSTASH_REDIS_REST_URL: "TODO", UPSTASH_REDIS_REST_TOKEN: "abc" }),
    null
  );
  assert.deepEqual(
    getRedisRestConfig({
      UPSTASH_REDIS_REST_URL: "https://redis.example.com///",
      UPSTASH_REDIS_REST_TOKEN: "secret-tok",
    }),
    { url: "https://redis.example.com", token: "secret-tok" }
  );
});

test("DistributedCacheStore coalesces concurrent cold misses into one origin fetch", async () => {
  const store = new DistributedCacheStore(64, fetch, () => null);
  let calls = 0;

  const results = await Promise.all(
    Array.from({ length: 25 }, () =>
      store.getOrSetJson("k:cold", 30, async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { value: "fresh" };
      })
    )
  );

  assert.equal(calls, 1);
  assert.equal(results.filter((r) => r.source === "origin").length, 1);
  assert.equal(results.filter((r) => r.source === "coalesced").length, 24);
  assert.deepEqual(results[0].value, { value: "fresh" });

  const warm = await store.getOrSetJson("k:cold", 30, async () => {
    calls += 1;
    return { value: "stale" };
  });
  assert.equal(calls, 1);
  assert.equal(warm.source, "cache");
  assert.ok(store.getStats().hitRatePct > 0);
});

test("DistributedCacheStore talks Redis REST protocol and opens circuit breaker on repeated errors", async () => {
  const mem = new Map<string, string>();
  let failMode = false;
  let fetchCalls = 0;

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    fetchCalls += 1;
    if (failMode) {
      throw new Error("network down");
    }
    const args = JSON.parse(String(init?.body)) as Array<string | number>;
    const cmd = String(args[0]).toUpperCase();
    if (cmd === "SET") {
      mem.set(String(args[1]), String(args[2]));
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    if (cmd === "GET") {
      return new Response(JSON.stringify({ result: mem.get(String(args[1])) ?? null }), { status: 200 });
    }
    if (cmd === "INCR") {
      const k = String(args[1]);
      const next = (Number.parseInt(mem.get(k) ?? "0", 10) || 0) + 1;
      mem.set(k, String(next));
      return new Response(JSON.stringify({ result: next }), { status: 200 });
    }
    if (cmd === "PING") {
      return new Response(JSON.stringify({ result: "PONG" }), { status: 200 });
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;

  const store = new DistributedCacheStore(
    32,
    mockFetch,
    () => ({ url: "https://redis.local", token: "tok" })
  );

  assert.equal(store.getActiveBackend(), "redis");
  await store.setJson("hello", { ok: true }, 60);
  assert.deepEqual(await store.getJson("hello"), { ok: true });
  assert.equal(await store.bumpEpoch("listening"), 1);
  assert.equal(await store.getEpoch("listening"), 1);
  const ping = await store.ping();
  assert.equal(ping.ok, true);
  assert.equal(ping.backend, "redis");

  // Trigger 3 consecutive errors to open circuit breaker
  failMode = true;
  await store.command(["GET", "a"]);
  await store.command(["GET", "b"]);
  await store.command(["GET", "c"]);
  assert.equal(store.getStats().circuitOpen, true);
  assert.equal(store.getActiveBackend(), "memory");

  const callsBeforeFallback = fetchCalls;
  await store.setJson("fallback", { works: true }, 60);
  assert.deepEqual(await store.getJson("fallback"), { works: true });
  assert.equal(fetchCalls, callsBeforeFallback, "open circuit must skip Redis network calls");
});
