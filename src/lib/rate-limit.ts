import { NextRequest, NextResponse } from "next/server";
import { cacheStore, DistributedCacheStore } from "./cache-store";
import { incrementCounter } from "./observability";

export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  policy: string;
  limit: number;
  remaining: number;
  resetAt: number; // unix epoch seconds
  retryAfterSec: number;
  estimatedCount: number;
}

export const RATE_LIMIT_POLICIES = {
  read: { name: "read", limit: 120, windowSeconds: 60 },
  search: { name: "search", limit: 60, windowSeconds: 60 },
  radio: { name: "radio", limit: 45, windowSeconds: 60 },
  upload: { name: "upload", limit: 120, windowSeconds: 60 },
  auth: { name: "auth", limit: 10, windowSeconds: 900 },
} as const satisfies Record<string, RateLimitPolicy>;

export function getClientIdentifier(request: Request | NextRequest): string {
  // Prefer platform-set headers that clients cannot spoof on Vercel edge.
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const firstIp = vercelForwarded.split(",")[0]?.trim();
    if (firstIp) return firstIp.slice(0, 64);
  }

  // Only trust generic proxy headers when explicitly configured behind a trusted proxy.
  if (process.env.TRUST_PROXY === "true") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);

    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const hops = forwarded
        .split(",")
        .map((ip) => ip.trim())
        .filter(Boolean);
      const clientIp = hops[hops.length - 1];
      if (clientIp) return clientIp.slice(0, 64);
    }
  }

  return "local";
}

/**
 * Sliding-window counter rate limiter (O(1) memory per client/window).
 * Blends the previous fixed window weighted by remaining overlap with the current
 * window to prevent boundary-burst abuse without storing per-request timestamps.
 */
export async function checkSlidingWindowRateLimit(
  identifier: string,
  policy: RateLimitPolicy,
  store: DistributedCacheStore = cacheStore,
  nowMs: number = Date.now()
): Promise<RateLimitResult> {
  const windowMs = Math.max(1000, policy.windowSeconds * 1000);
  const currentWindow = Math.floor(nowMs / windowMs);
  const previousWindow = currentWindow - 1;
  const elapsedInWindowMs = nowMs % windowMs;
  const previousWeight = Math.max(0, 1 - elapsedInWindowMs / windowMs);
  const resetAt = Math.ceil(((currentWindow + 1) * windowMs) / 1000);

  const safeId = identifier.replace(/[^a-zA-Z0-9._:-]/g, "_").slice(0, 64) || "anon";
  const currentKey = `li:rl:${policy.name}:${safeId}:${currentWindow}`;
  const previousKey = `li:rl:${policy.name}:${safeId}:${previousWindow}`;

  const [prevRaw, currentCount] = await Promise.all([
    store.getString(previousKey),
    store.incrementWithTtl(currentKey, policy.windowSeconds * 2),
  ]);

  const previousCount = prevRaw ? Number.parseInt(prevRaw, 10) || 0 : 0;
  const estimatedCount = Math.ceil(previousCount * previousWeight + currentCount);
  const allowed = estimatedCount <= policy.limit;
  const remaining = Math.max(0, policy.limit - estimatedCount);
  const retryAfterSec = allowed
    ? 0
    : Math.max(1, resetAt - Math.floor(nowMs / 1000));

  incrementCounter(allowed ? "rate_limit.allowed" : "rate_limit.blocked");

  return {
    allowed,
    policy: policy.name,
    limit: policy.limit,
    remaining,
    resetAt,
    retryAfterSec,
    estimatedCount,
  };
}

export function applyRateLimitHeaders(headers: Headers, result: RateLimitResult): void {
  headers.set("X-RateLimit-Limit", String(result.limit));
  headers.set("X-RateLimit-Remaining", String(result.remaining));
  headers.set("X-RateLimit-Reset", String(result.resetAt));
  if (!result.allowed) {
    headers.set("Retry-After", String(result.retryAfterSec));
  }
}

export async function enforceRateLimit(
  request: Request | NextRequest,
  policy: RateLimitPolicy,
  store: DistributedCacheStore = cacheStore
): Promise<{ result: RateLimitResult; blockedResponse: NextResponse | null }> {
  const clientId = getClientIdentifier(request);
  const result = await checkSlidingWindowRateLimit(clientId, policy, store);
  if (result.allowed) {
    return { result, blockedResponse: null };
  }

  const response = NextResponse.json(
    {
      error: "Too many requests. Please slow down and try again shortly.",
      retryAfterSec: result.retryAfterSec,
    },
    { status: 429 }
  );
  applyRateLimitHeaders(response.headers, result);
  return { result, blockedResponse: response };
}
