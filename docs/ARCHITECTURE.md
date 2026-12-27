# Listening_Index — System Architecture

## Overview

`Listening_Index` is a full-stack listening archive and time-series analytics engine built on **Next.js (App Router)**, **TypeScript**, **PostgreSQL**, and an optional **Redis REST** distributed cache/rate-limit layer with automatic graceful degradation.

```mermaid
flowchart LR
  Client["Browser / Next.js UI"] --> API["Next.js API Routes<br/>(X-Request-Id, Server-Timing)"]
  API --> RL["Sliding-Window Rate Limiter<br/>(O(1) Weighted Counter)"]
  RL --> Cache["Two-Tier Cache<br/>L1 Memory Singleflight + L2 Redis REST"]
  Cache -->|Miss| DB[("PostgreSQL 16 / Neon<br/>Indexed Plays & Tracks")]
  API --> Ext["External APIs<br/>(Spotify, Radio Browser)"]
  API --> Obs["Observability Layer<br/>(JSON Logs, p50/p95/p99, OTLP/HTTP)"]
  Obs --> Health["GET /api/health"]
```

## Key Systems Components

| Component | Path | Responsibility |
| --- | --- | --- |
| **Distributed Cache Store** | `src/lib/cache-store.ts` | Redis REST adapter (Upstash / `serverless-redis-http`) with circuit-breaker fallback (3 failures → 30s cooldown) to bounded LRU memory, singleflight coalescing, and epoch-based cross-replica invalidation. |
| **Two-Tier Read Cache** | `src/lib/db/server-cache.ts` | Combines L1 in-process `KeyedAsyncCache` (zero-latency hit + in-flight deduplication) with optional L2 Redis REST read-through/write-through and epoch bumping on sync/upload. |
| **Sliding-Window Rate Limiter** | `src/lib/rate-limit.ts` | O(1) weighted previous+current bucket counter preventing boundary bursts across `read`, `search`, `radio`, and `upload` policies with standard `X-RateLimit-*` and `Retry-After` headers. |
| **Observability & Tracing** | `src/lib/observability.ts` | Structured JSON logging, W3C `traceparent` parsing, `X-Request-Id` correlation, `Server-Timing` headers, rolling ring-buffer `p50`/`p95`/`p99` percentiles, and optional non-blocking OTLP/HTTP trace export. |
| **Health Endpoint** | `src/app/api/health/route.ts` | Reports DB `SELECT 1` latency, cache backend & hit rate, memory/uptime, and per-route latency percentiles (`200 ok` / `503 degraded`). |
| **Benchmark Harness** | `scripts/benchmark.ts` | Simulates 200-way cold-cache stampedes, measures rate-limiter throughput, and runs optional PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` benchmarks. |

## Architecture Decision Records (ADRs)

### ADR-001: REST-based Redis Client with Circuit-Breaker Fallback
- **Context:** Serverless runtimes (Vercel, Edge, cold containers) incur connection overhead and exhaustion risks with persistent TCP Redis pools, and contributors may run the app locally without Redis.
- **Decision:** Communicate with Redis via HTTP REST (`UPSTASH_REDIS_REST_URL` or local `serverless-redis-http`), falling back automatically to an in-process bounded LRU cache when unconfigured or after 3 consecutive errors (30s cooldown).
- **Tradeoff:** Slight per-call HTTP overhead vs. persistent TCP sockets, traded for serverless compatibility, zero extra dependencies, and high availability during cache outages.

### ADR-002: Epoch-Based Invalidation Instead of `SCAN`/`DEL`
- **Context:** Syncs and history uploads invalidate many cached views (`overview`, `stream-log`, `calendar`, `search-browse`) across multiple timezones and ranges.
- **Decision:** Key entries by a monotonically increasing namespace epoch (`li:v1:<ns>:<epoch>:<logicalKey>`). Invalidation is a single `INCR` operation; old entries expire naturally via TTL.
- **Tradeoff:** Slightly higher transient memory usage until TTL expiry, eliminating expensive O(N) key scans and cross-replica stale-read races.

### ADR-003: Weighted Sliding-Window Counter Rate Limiting
- **Context:** Fixed-window counters allow 2× burst traffic across window boundaries; sorted-set sliding logs grow linearly with request volume.
- **Decision:** Use a weighted sliding-window counter (`prevCount * remainingOverlap + currCount`) stored with `INCR` + `EXPIRE`.
- **Tradeoff:** Approximate smoothing near boundary edges in exchange for O(1) memory and O(1) atomic operations per client.

### ADR-004: Zero-SDK OTLP/HTTP Span Export + Local Ring Buffers
- **Context:** Heavy telemetry SDKs inflate serverless cold-start bundles and break isolated unit tests.
- **Decision:** Keep tracing/metrics in a lightweight module that records bounded rolling percentiles locally for `/api/health` and fires optional OTLP/HTTP JSON trace payloads only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
- **Tradeoff:** Less automatic instrumentation than full `@opentelemetry/sdk-node`, traded for minimal cold-start cost and zero hard runtime dependencies.

## Local Full-Stack Stack (Docker Compose)

```bash
docker compose up --build
```

Boots:
- `postgres:16-alpine` (port `5432`, health-checked)
- `redis:7-alpine` (port `6379`, AOF + `allkeys-lru` 128MB cap)
- `serverless-redis-http` (port `8079`, Redis REST bridge)
- `app` (port `3000`, multi-stage standalone Next.js build, non-root `nextjs` user, `HEALTHCHECK` on `/api/health`)

## Running Benchmarks

```bash
npm run benchmark
# Optional PostgreSQL EXPLAIN ANALYZE against a separate DB:
BENCHMARK_DATABASE_URL="postgres://..." npm run benchmark -- --seed 50000
```
