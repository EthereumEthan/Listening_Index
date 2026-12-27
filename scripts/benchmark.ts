/**
 * Listening_Index Performance & Systems Benchmark
 *
 * Usage:
 *   npx tsx scripts/benchmark.ts
 *   BENCHMARK_DATABASE_URL="postgres://..." npx tsx scripts/benchmark.ts --seed 50000
 *
 * Benchmarks:
 *   1. Cache-aside + singleflight stampede coalescing (200 concurrent cold requests)
 *   2. Sliding-window counter rate limiter throughput (10,000 checks)
 *   3. Optional PostgreSQL EXPLAIN ANALYZE against a separate benchmark DB
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ quiet: true });

import { performance } from "node:perf_hooks";
import { DistributedCacheStore } from "../src/lib/cache-store";
import { checkSlidingWindowRateLimit } from "../src/lib/rate-limit";
import { computePercentile } from "../src/lib/observability";

function formatSummary(label: string, durationsMs: number[], extra = "") {
  const sorted = [...durationsMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = sorted.length > 0 ? sum / sorted.length : 0;
  const p50 = computePercentile(sorted, 0.5);
  const p95 = computePercentile(sorted, 0.95);
  const p99 = computePercentile(sorted, 0.99);
  const max = sorted[sorted.length - 1] ?? 0;
  console.log(
    `[bench] ${label}\n` +
      `        n=${sorted.length}  avg=${avg.toFixed(2)}ms  p50=${p50.toFixed(2)}ms  ` +
      `p95=${p95.toFixed(2)}ms  p99=${p99.toFixed(2)}ms  max=${max.toFixed(2)}ms` +
      (extra ? `  | ${extra}` : "")
  );
}

async function benchSingleflight() {
  const store = new DistributedCacheStore(512, fetch, () => null);
  let originCalls = 0;
  const simulatedDbLatencyMs = 25;

  const coldStart = performance.now();
  const coldDurations: number[] = [];
  const concurrency = 200;

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      const t0 = performance.now();
      await store.getOrSetJson("bench:overview:all", 60, async () => {
        originCalls += 1;
        await new Promise((r) => setTimeout(r, simulatedDbLatencyMs));
        return { totalPlays: 12450, uniqueTracks: 2340, generatedAt: Date.now() };
      });
      coldDurations.push(performance.now() - t0);
    })
  );
  const coldWallMs = performance.now() - coldStart;

  const warmDurations: number[] = [];
  for (let i = 0; i < 1000; i += 1) {
    const t0 = performance.now();
    await store.getOrSetJson("bench:overview:all", 60, async () => {
      originCalls += 1;
      return { totalPlays: 12450, uniqueTracks: 2340, generatedAt: Date.now() };
    });
    warmDurations.push(performance.now() - t0);
  }

  const stats = store.getStats();
  formatSummary(
    "Singleflight stampede (200 concurrent cold requests)",
    coldDurations,
    `originCalls=${originCalls} coalesced=${stats.coalesced} wall=${coldWallMs.toFixed(1)}ms`
  );
  formatSummary(
    "Warm cache read (1,000 sequential hits)",
    warmDurations,
    `hitRate=${stats.hitRatePct}% originCalls=${originCalls}`
  );
}

async function benchRateLimiter() {
  const store = new DistributedCacheStore(4096, fetch, () => null);
  const durations: number[] = [];
  let allowed = 0;
  let blocked = 0;
  const total = 2000;
  const policy = { name: "bench", limit: 120, windowSeconds: 60 };
  const tStart = performance.now();

  for (let i = 0; i < total; i += 1) {
    const ip = `10.0.${Math.floor(i / 250)}.${i % 250}`;
    const t0 = performance.now();
    const res = await checkSlidingWindowRateLimit(ip, policy, store);
    durations.push(performance.now() - t0);
    if (res.allowed) allowed += 1;
    else blocked += 1;
  }
  const wallMs = performance.now() - tStart;
  const rps = Math.round((total / wallMs) * 1000);
  formatSummary(
    "Sliding-window rate limiter (2,000 checks)",
    durations,
    `throughput=${rps} req/s allowed=${allowed} blocked=${blocked}`
  );
}

async function benchPostgresIfConfigured() {
  const dbUrl = (process.env.BENCHMARK_DATABASE_URL || process.env.TEST_DATABASE_URL || "").trim();
  if (!dbUrl) {
    console.log(
      "[bench] Postgres EXPLAIN ANALYZE skipped (set BENCHMARK_DATABASE_URL or TEST_DATABASE_URL to enable)."
    );
    return;
  }

  const seedArgIdx = process.argv.indexOf("--seed");
  const seedCount =
    seedArgIdx >= 0 ? Math.max(0, Number.parseInt(process.argv[seedArgIdx + 1] || "0", 10) || 0) : 0;

  process.env.DATABASE_URL = dbUrl;
  const { getDb } = await import("../src/lib/db");
  const { migrateSchema } = await import("../src/lib/db/queries/schema");
  await migrateSchema();
  const sql = getDb();

  if (seedCount > 0) {
    console.log(`[bench] Seeding ${seedCount} synthetic plays into benchmark DB...`);
    const tracks = Array.from({ length: 200 }, (_, i) => ({
      id: `benchtrack${String(i).padStart(12, "0")}`,
      name: `Bench Track ${i}`,
      artist: `Bench Artist ${i % 40}`,
      album: `Bench Album ${i % 25}`,
    }));
    for (const t of tracks) {
      await sql`
        INSERT INTO tracks (id, name, artist_name, album_name, artist_group_key, album_group_key, duration_ms, enrichment_status)
        VALUES (${t.id}, ${t.name}, ${t.artist}, ${t.album}, ${t.artist.toLowerCase()}, ${t.album.toLowerCase()}, 210000, 'complete')
        ON CONFLICT (id) DO NOTHING
      `;
    }
    const baseMs = Date.now() - 365 * 24 * 60 * 60 * 1000;
    const chunkSize = 500;
    for (let offset = 0; offset < seedCount; offset += chunkSize) {
      const count = Math.min(chunkSize, seedCount - offset);
      const timestamps = Array.from({ length: count }, (_, j) =>
        new Date(baseMs + ((offset + j) * 61_000) % (365 * 24 * 60 * 60 * 1000)).toISOString()
      );
      const trackIds = Array.from({ length: count }, (_, j) => tracks[(offset + j) % tracks.length].id);
      const msList = Array.from({ length: count }, () => 180_000);
      await sql`
        INSERT INTO plays (played_at, track_id, ms_played)
        SELECT * FROM UNNEST(${timestamps}::timestamptz[], ${trackIds}::text[], ${msList}::int[])
        ON CONFLICT DO NOTHING
      `;
    }
    console.log("[bench] Seed complete.");
  }

  const queries: Array<{ name: string; run: () => Promise<unknown> }> = [
    {
      name: "Stream log cursor page (DESC index scan)",
      run: () =>
        sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT p.id, p.played_at, t.name FROM plays p JOIN tracks t ON t.id = p.track_id ORDER BY p.played_at DESC, p.id DESC LIMIT 50`,
    },
    {
      name: "Top tracks 30d aggregation",
      run: () =>
        sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT p.track_id, COUNT(*) AS plays FROM plays p WHERE p.played_at >= NOW() - INTERVAL '30 days' GROUP BY p.track_id ORDER BY plays DESC LIMIT 10`,
    },
  ];

  for (const q of queries) {
    const t0 = performance.now();
    const rows = (await q.run()) as Array<Record<string, unknown>>;
    const elapsed = performance.now() - t0;
    const planJson = rows?.[0]?.["QUERY PLAN"] as Array<{ "Execution Time"?: number }> | undefined;
    const execMs = planJson?.[0]?.["Execution Time"];
    console.log(
      `[bench] Postgres: ${q.name}  wall=${elapsed.toFixed(2)}ms` +
        (typeof execMs === "number" ? `  dbExec=${execMs.toFixed(2)}ms` : "")
    );
  }
}

async function main() {
  console.log("=== Listening_Index Systems Benchmark ===");
  await benchSingleflight();
  await benchRateLimiter();
  await benchPostgresIfConfigured();
}

main().catch((err) => {
  console.error("[bench] Failed:", err);
  process.exit(1);
});
