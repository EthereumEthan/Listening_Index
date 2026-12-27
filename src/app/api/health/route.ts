import { NextRequest } from "next/server";
import { isAuthorizedAdminRequest } from "@/lib/admin-auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { cacheStore } from "@/lib/cache-store";
import { attachTraceHeaders, createRequestId, getObservabilitySnapshot } from "@/lib/observability";
import { jsonNoCache } from "@/lib/route-utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const start = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));
  const isAdmin = isAuthorizedAdminRequest(request);

  let dbStatus: { configured: boolean; ok: boolean; latencyMs: number | null; error?: string } = {
    configured: isDbConfigured(),
    ok: !isDbConfigured(),
    latencyMs: null,
  };

  if (dbStatus.configured) {
    const dbStart = performance.now();
    try {
      const sql = getDb();
      await sql`SELECT 1`;
      dbStatus = {
        configured: true,
        ok: true,
        latencyMs: Math.round((performance.now() - dbStart) * 100) / 100,
      };
    } catch {
      dbStatus = {
        configured: true,
        ok: false,
        latencyMs: Math.round((performance.now() - dbStart) * 100) / 100,
        error: "Database connectivity check failed",
      };
    }
  }

  const cachePing = await cacheStore.ping();
  const cacheStats = cacheStore.getStats();
  const healthy = dbStatus.ok && (cachePing.ok || cacheStats.backend === "memory");
  const totalMs = performance.now() - start;

  const body = isAdmin
    ? {
        status: healthy ? "ok" : "degraded",
        timestamp: new Date().toISOString(),
        service: process.env.OTEL_SERVICE_NAME || "listening-index",
        version: process.env.APP_VERSION || "0.1.0",
        dependencies: {
          database: dbStatus,
          cache: {
            ...cachePing,
            stats: cacheStats,
          },
        },
        observability: getObservabilitySnapshot(),
      }
    : {
        status: healthy ? "ok" : "degraded",
        timestamp: new Date().toISOString(),
        dependencies: {
          database: { ok: dbStatus.ok },
          cache: { ok: cachePing.ok || cacheStats.backend === "memory", backend: cacheStats.backend },
        },
      };

  const response = jsonNoCache(body, healthy ? 200 : 503);
  attachTraceHeaders(response.headers, requestId, totalMs);
  return response;
}
