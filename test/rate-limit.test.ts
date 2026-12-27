import { test } from "node:test";
import assert from "node:assert/strict";
import { DistributedCacheStore } from "../src/lib/cache-store";
import {
  applyRateLimitHeaders,
  checkSlidingWindowRateLimit,
  getClientIdentifier,
  RATE_LIMIT_POLICIES,
} from "../src/lib/rate-limit";

test("getClientIdentifier prefers edge header and ignores untrusted forwarded headers unless TRUST_PROXY=true", () => {
  const prevTrustProxy = process.env.TRUST_PROXY;
  try {
    delete process.env.TRUST_PROXY;

    const vercelReq = new Request("http://localhost/api/test", {
      headers: {
        "x-vercel-forwarded-for": "192.0.2.10, 10.0.0.1",
        "x-forwarded-for": "203.0.113.5",
      },
    });
    assert.equal(getClientIdentifier(vercelReq), "192.0.2.10");

    const spoofedReq = new Request("http://localhost/api/test", {
      headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
    });
    assert.equal(getClientIdentifier(spoofedReq), "local");

    process.env.TRUST_PROXY = "true";

    // Rightmost hop is appended by the trusted proxy; leftmost can be client-spoofed.
    const proxiedReq = new Request("http://localhost/api/test", {
      headers: { "x-forwarded-for": "203.0.113.5, 198.51.100.77" },
    });
    assert.equal(getClientIdentifier(proxiedReq), "198.51.100.77");

    const realIpReq = new Request("http://localhost/api/test", {
      headers: { "x-real-ip": "198.51.100.9" },
    });
    assert.equal(getClientIdentifier(realIpReq), "198.51.100.9");

    assert.equal(getClientIdentifier(new Request("http://localhost/api/test")), "local");
  } finally {
    if (prevTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = prevTrustProxy;
    }
  }
});

test("RATE_LIMIT_POLICIES protects auth and allows large chunked uploads", () => {
  assert.ok(RATE_LIMIT_POLICIES.auth.limit <= 10);
  assert.ok(RATE_LIMIT_POLICIES.auth.windowSeconds >= 900);
  assert.ok(RATE_LIMIT_POLICIES.upload.limit >= 100);
});

test("sliding-window rate limiter enforces quota and weights previous window to smooth bursts", async () => {
  const store = new DistributedCacheStore(128, fetch, () => null);
  const policy = { name: "test", limit: 5, windowSeconds: 60 };
  const window1Start = 60_000 * 1000;

  // Fill previous window with 4 requests
  for (let i = 0; i < 4; i += 1) {
    const r = await checkSlidingWindowRateLimit("1.2.3.4", policy, store, window1Start + 50_000);
    assert.equal(r.allowed, true);
  }

  // 10% into the next window -> previousWeight = 0.9, weighted prev = 3.6
  // 1st request: ceil(3.6 + 1) = 5 -> allowed
  const r1 = await checkSlidingWindowRateLimit("1.2.3.4", policy, store, window1Start + 66_000);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 0);

  // 2nd request: ceil(3.6 + 2) = 6 > 5 -> blocked (boundary burst prevented!)
  const r2 = await checkSlidingWindowRateLimit("1.2.3.4", policy, store, window1Start + 66_000);
  assert.equal(r2.allowed, false);
  assert.ok(r2.retryAfterSec >= 1);

  const headers = new Headers();
  applyRateLimitHeaders(headers, r2);
  assert.equal(headers.get("X-RateLimit-Limit"), "5");
  assert.equal(headers.get("X-RateLimit-Remaining"), "0");
  assert.ok(Number(headers.get("Retry-After")) >= 1);

  // Far later in next window (90% elapsed -> previousWeight = 0.1, weighted prev = 0.4)
  // 3rd request: ceil(0.4 + 3) = 4 <= 5 -> allowed again
  const r3 = await checkSlidingWindowRateLimit("1.2.3.4", policy, store, window1Start + 114_000);
  assert.equal(r3.allowed, true);
});
