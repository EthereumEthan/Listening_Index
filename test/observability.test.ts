import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attachTraceHeaders,
  computePercentile,
  createRequestId,
  getAllCounters,
  getRouteMetrics,
  incrementCounter,
  parseTraceparent,
  recordTiming,
  resetObservabilityMetrics,
  withSpan,
} from "../src/lib/observability";

test("createRequestId preserves safe incoming IDs and generates UUIDs otherwise", () => {
  assert.equal(createRequestId("req_abc12345"), "req_abc12345");
  const generated = createRequestId("bad header with spaces!");
  assert.match(generated, /^[0-9a-f-]{36}$/i);
  assert.match(createRequestId(null), /^[0-9a-f-]{36}$/i);
});

test("parseTraceparent extracts valid W3C traceparent ids and rejects malformed headers", () => {
  const valid = parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
  assert.deepEqual(valid, {
    traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
    parentSpanId: "00f067aa0ba902b7",
  });
  assert.equal(parseTraceparent("invalid"), null);
  assert.equal(parseTraceparent(null), null);
});

test("computePercentile and recordTiming calculate accurate p50/p95/p99 and error rates", () => {
  resetObservabilityMetrics();
  assert.equal(computePercentile([], 0.95), 0);
  assert.equal(computePercentile([42], 0.95), 42);
  assert.equal(computePercentile([10, 20, 30, 40, 50], 0.5), 30);

  for (let i = 1; i <= 100; i += 1) {
    recordTiming("GET /api/test", i, i > 95);
  }
  const metrics = getRouteMetrics()["GET /api/test"];
  assert.ok(metrics);
  assert.equal(metrics.count, 100);
  assert.equal(metrics.errorCount, 5);
  assert.equal(metrics.errorRatePct, 5);
  assert.equal(metrics.p50Ms, 50.5);
  assert.ok(metrics.p95Ms >= 94 && metrics.p95Ms <= 96);
  assert.ok(metrics.p99Ms >= 98 && metrics.p99Ms <= 100);
  assert.equal(metrics.maxMs, 100);

  incrementCounter("cache.test.hit", 3);
  assert.equal(getAllCounters()["cache.test.hit"], 3);
});

test("withSpan tracks success/error timings and attachTraceHeaders sets response headers", async () => {
  resetObservabilityMetrics();
  const value = await withSpan("span.ok", async (ctx) => {
    assert.equal(ctx.traceId.length, 32);
    assert.equal(ctx.spanId.length, 16);
    return "done";
  });
  assert.equal(value, "done");

  await assert.rejects(() =>
    withSpan("span.fail", async () => {
      throw new Error("boom");
    })
  );

  const metrics = getRouteMetrics();
  assert.equal(metrics["span.ok"].count, 1);
  assert.equal(metrics["span.ok"].errorCount, 0);
  assert.equal(metrics["span.fail"].count, 1);
  assert.equal(metrics["span.fail"].errorCount, 1);

  const headers = new Headers();
  attachTraceHeaders(headers, "req-12345678", 12.345);
  assert.equal(headers.get("X-Request-Id"), "req-12345678");
  assert.equal(headers.get("Server-Timing"), "app;dur=12.35");
});
