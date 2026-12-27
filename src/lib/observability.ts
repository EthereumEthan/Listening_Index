import crypto from "node:crypto";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface SpanAttributes {
  [key: string]: string | number | boolean | undefined;
}

export interface RouteMetricsSummary {
  count: number;
  errorCount: number;
  errorRatePct: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

interface MetricBucket {
  samples: number[];
  writeIndex: number;
  totalCount: number;
  errorCount: number;
  sumMs: number;
  maxMs: number;
}

interface CompletedSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  durationMs: number;
  status: "OK" | "ERROR";
  attributes: SpanAttributes;
}

const MAX_SAMPLES_PER_BUCKET = 256;
const MAX_BUCKETS = 64;
const OTLP_FLUSH_TIMEOUT_MS = 2500;

const globalForObs = globalThis as unknown as {
  __listeningIndexMetrics?: Map<string, MetricBucket>;
  __listeningIndexCounters?: Map<string, number>;
  __listeningIndexStartedAt?: number;
};

const metricBuckets = (globalForObs.__listeningIndexMetrics ??= new Map<string, MetricBucket>());
const counters = (globalForObs.__listeningIndexCounters ??= new Map<string, number>());
const startedAtMs = (globalForObs.__listeningIndexStartedAt ??= Date.now());

function serializeError(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      ...(error.stack ? { stack: error.stack.split("\n").slice(0, 5).join("\n") } : {}),
    };
  }
  return { message: String(error) };
}

export function createRequestId(incomingHeader?: string | null): string {
  const cleaned = incomingHeader?.trim();
  if (cleaned && /^[A-Za-z0-9._-]{8,64}$/.test(cleaned)) {
    return cleaned;
  }
  return crypto.randomUUID();
}

export function generateTraceId(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function generateSpanId(): string {
  return crypto.randomBytes(8).toString("hex");
}

export function parseTraceparent(header?: string | null): { traceId: string; parentSpanId: string } | null {
  if (!header) return null;
  const match = header.trim().match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i);
  if (!match) return null;
  return { traceId: match[1].toLowerCase(), parentSpanId: match[2].toLowerCase() };
}

export function emitLog(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
  if (process.env.NODE_ENV === "test" && process.env.OBS_TEST_LOGS !== "1") {
    return;
  }
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    service: process.env.OTEL_SERVICE_NAME || "listening-index",
    msg: message,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    entry[key] = value instanceof Error ? serializeError(value) : value;
  }
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, fields?: Record<string, unknown>) => emitLog("debug", message, fields),
  info: (message: string, fields?: Record<string, unknown>) => emitLog("info", message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => emitLog("warn", message, fields),
  error: (message: string, fields?: Record<string, unknown>) => emitLog("error", message, fields),
};

export function incrementCounter(name: string, delta = 1): void {
  counters.set(name, (counters.get(name) ?? 0) + delta);
}

export function getCounter(name: string): number {
  return counters.get(name) ?? 0;
}

export function recordTiming(name: string, durationMs: number, isError = false): void {
  const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  let bucket = metricBuckets.get(name);
  if (!bucket) {
    if (metricBuckets.size >= MAX_BUCKETS) {
      const oldest = metricBuckets.keys().next().value;
      if (oldest) metricBuckets.delete(oldest);
    }
    bucket = {
      samples: [],
      writeIndex: 0,
      totalCount: 0,
      errorCount: 0,
      sumMs: 0,
      maxMs: 0,
    };
    metricBuckets.set(name, bucket);
  }

  if (bucket.samples.length < MAX_SAMPLES_PER_BUCKET) {
    bucket.samples.push(safeDuration);
  } else {
    bucket.samples[bucket.writeIndex] = safeDuration;
    bucket.writeIndex = (bucket.writeIndex + 1) % MAX_SAMPLES_PER_BUCKET;
  }
  bucket.totalCount += 1;
  if (isError) bucket.errorCount += 1;
  bucket.sumMs += safeDuration;
  if (safeDuration > bucket.maxMs) bucket.maxMs = safeDuration;
}

function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computePercentile(sorted: number[], percentile: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return roundMs(sorted[0]);
  const clamped = Math.min(1, Math.max(0, percentile));
  const rank = clamped * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return roundMs(sorted[low]);
  const weight = rank - low;
  return roundMs(sorted[low] * (1 - weight) + sorted[high] * weight);
}

export function getRouteMetrics(): Record<string, RouteMetricsSummary> {
  const summary: Record<string, RouteMetricsSummary> = {};
  for (const [name, bucket] of metricBuckets.entries()) {
    const sorted = [...bucket.samples].sort((a, b) => a - b);
    summary[name] = {
      count: bucket.totalCount,
      errorCount: bucket.errorCount,
      errorRatePct:
        bucket.totalCount > 0
          ? Math.round((bucket.errorCount / bucket.totalCount) * 10_000) / 100
          : 0,
      avgMs: bucket.totalCount > 0 ? roundMs(bucket.sumMs / bucket.totalCount) : 0,
      p50Ms: computePercentile(sorted, 0.5),
      p95Ms: computePercentile(sorted, 0.95),
      p99Ms: computePercentile(sorted, 0.99),
      maxMs: roundMs(bucket.maxMs),
    };
  }
  return summary;
}

export function getAllCounters(): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [k, v] of counters.entries()) {
    result[k] = v;
  }
  return result;
}

export function getUptimeSeconds(): number {
  return Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
}

export function resetObservabilityMetrics(): void {
  metricBuckets.clear();
  counters.clear();
}

function toOtlpValue(value: string | number | boolean) {
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  return { stringValue: value };
}

async function exportSpanOtlp(span: CompletedSpan): Promise<void> {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!endpoint) return;

  const url = endpoint.endsWith("/v1/traces")
    ? endpoint
    : `${endpoint.replace(/\/+$/, "")}/v1/traces`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const rawHeaders = process.env.OTEL_EXPORTER_OTLP_HEADERS?.trim();
  if (rawHeaders) {
    for (const pair of rawHeaders.split(",")) {
      const idx = pair.indexOf("=");
      if (idx > 0) {
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        if (k && v) headers[k] = v;
      }
    }
  }

  const payload = {
    resourceSpans: [
      {
        resource: {
          attributes: [
            {
              key: "service.name",
              value: { stringValue: process.env.OTEL_SERVICE_NAME || "listening-index" },
            },
          ],
        },
        scopeSpans: [
          {
            scope: { name: "listening-index.tracer", version: "1.0.0" },
            spans: [
              {
                traceId: span.traceId,
                spanId: span.spanId,
                ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
                name: span.name,
                kind: 2, // SPAN_KIND_SERVER
                startTimeUnixNano: span.startTimeUnixNano,
                endTimeUnixNano: span.endTimeUnixNano,
                attributes: Object.entries(span.attributes)
                  .filter(([, v]) => v !== undefined)
                  .map(([key, v]) => ({ key, value: toOtlpValue(v!) })),
                status: { code: span.status === "ERROR" ? 2 : 1 },
              },
            ],
          },
        ],
      },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OTLP_FLUSH_TIMEOUT_MS);
  try {
    await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    // Telemetry export must never disrupt request execution
  } finally {
    clearTimeout(timer);
  }
}

export interface SpanOptions {
  traceparent?: string | null;
  attributes?: SpanAttributes;
  requestId?: string;
}

/**
 * Measures an async operation, records rolling latency percentiles, emits a structured
 * completion log, and optionally exports an OTLP/HTTP JSON span when configured.
 */
export async function withSpan<T>(
  name: string,
  fn: (ctx: { traceId: string; spanId: string; requestId: string }) => Promise<T>,
  options: SpanOptions = {}
): Promise<T> {
  const parent = parseTraceparent(options.traceparent);
  const traceId = parent?.traceId ?? generateTraceId();
  const spanId = generateSpanId();
  const requestId = options.requestId ?? createRequestId();
  const startWallMs = Date.now();
  const startPerf = performance.now();
  let status: "OK" | "ERROR" = "OK";
  let caughtError: unknown;

  try {
    return await fn({ traceId, spanId, requestId });
  } catch (err) {
    status = "ERROR";
    caughtError = err;
    throw err;
  } finally {
    const durationMs = Math.max(0, performance.now() - startPerf);
    const endWallMs = startWallMs + durationMs;
    recordTiming(name, durationMs, status === "ERROR");

    const attributes: SpanAttributes = {
      ...options.attributes,
      "request.id": requestId,
      "duration.ms": roundMs(durationMs),
    };

    if (status === "ERROR") {
      logger.error(`span:${name} failed`, {
        traceId,
        spanId,
        requestId,
        durationMs: roundMs(durationMs),
        error: caughtError,
      });
    } else {
      logger.info(`span:${name}`, {
        traceId,
        spanId,
        requestId,
        durationMs: roundMs(durationMs),
        ...options.attributes,
      });
    }

    if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()) {
      const span: CompletedSpan = {
        traceId,
        spanId,
        parentSpanId: parent?.parentSpanId,
        name,
        startTimeUnixNano: `${Math.round(startWallMs)}000000`,
        endTimeUnixNano: `${Math.round(endWallMs)}000000`,
        durationMs: roundMs(durationMs),
        status,
        attributes,
      };
      void exportSpanOtlp(span);
    }
  }
}

export function attachTraceHeaders(
  headers: Headers,
  requestId: string,
  durationMs?: number
): void {
  headers.set("X-Request-Id", requestId);
  if (durationMs !== undefined && Number.isFinite(durationMs)) {
    headers.set("Server-Timing", `app;dur=${roundMs(durationMs)}`);
  }
}

export function getObservabilitySnapshot() {
  const mem = typeof process !== "undefined" && process.memoryUsage ? process.memoryUsage() : null;
  return {
    uptimeSeconds: getUptimeSeconds(),
    otlpExportEnabled: Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()),
    memoryMb: mem
      ? {
          rss: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
          heapUsed: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
          heapTotal: Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10,
        }
      : null,
    counters: getAllCounters(),
    routes: getRouteMetrics(),
  };
}
