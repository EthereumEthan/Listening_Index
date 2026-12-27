/**
 * Distributed cache store abstraction supporting Upstash/serverless-redis-http REST API
 * with automatic circuit-breaker fallback to an in-process bounded LRU cache.
 *
 * Zero extra npm dependencies required: works in Node.js, Next.js Serverless, and Edge.
 */

export type CacheBackend = "redis" | "memory";

export interface CacheStats {
  backend: CacheBackend;
  redisConfigured: boolean;
  circuitOpen: boolean;
  hits: number;
  misses: number;
  coalesced: number;
  sets: number;
  redisErrors: number;
  memoryEntries: number;
  hitRatePct: number;
}

export interface RedisRestConfig {
  url: string;
  token: string;
}

interface MemoryItem {
  value: string;
  expiresAt: number;
}

const DEFAULT_MAX_MEMORY_ENTRIES = 512;
const REDIS_TIMEOUT_MS = 1200;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 30_000;

export function getRedisRestConfig(env: Record<string, string | undefined> = process.env): RedisRestConfig | null {
  const url = (env.UPSTASH_REDIS_REST_URL || env.REDIS_REST_URL || "").trim().replace(/\/+$/, "");
  const token = (env.UPSTASH_REDIS_REST_TOKEN || env.REDIS_REST_TOKEN || "").trim();
  if (!url || !token || /^(todo|placeholder)/i.test(url) || /^(todo|placeholder)/i.test(token)) {
    return null;
  }
  if (!/^https?:\/\//i.test(url)) return null;
  return { url, token };
}

export class DistributedCacheStore {
  private memory = new Map<string, MemoryItem>();
  private inFlight = new Map<string, Promise<unknown>>();
  private stats = {
    hits: 0,
    misses: 0,
    coalesced: 0,
    sets: 0,
    redisErrors: 0,
  };
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;

  constructor(
    private readonly maxMemoryEntries = DEFAULT_MAX_MEMORY_ENTRIES,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly configProvider: () => RedisRestConfig | null = () => getRedisRestConfig()
  ) {}

  private isCircuitOpen(): boolean {
    return Date.now() < this.circuitOpenUntil;
  }

  private recordRedisSuccess(): void {
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  private recordRedisFailure(): void {
    this.stats.redisErrors += 1;
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      this.circuitOpenUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
    }
  }

  getActiveBackend(): CacheBackend {
    return this.configProvider() && !this.isCircuitOpen() ? "redis" : "memory";
  }

  async command<T = unknown>(args: Array<string | number>): Promise<T | null> {
    const config = this.configProvider();
    if (!config || this.isCircuitOpen()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REDIS_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(config.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) {
        this.recordRedisFailure();
        return null;
      }
      const payload = (await response.json()) as { result?: T; error?: string };
      if (payload?.error) {
        this.recordRedisFailure();
        return null;
      }
      this.recordRedisSuccess();
      return (payload?.result ?? null) as T | null;
    } catch {
      this.recordRedisFailure();
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private memoryGet(key: string): string | null {
    const entry = this.memory.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.memory.delete(key);
      return null;
    }
    // Promote to MRU position
    this.memory.delete(key);
    this.memory.set(key, entry);
    return entry.value;
  }

  private memorySet(key: string, value: string, ttlSeconds: number): void {
    const now = Date.now();
    const expiresAt = now + Math.max(1, ttlSeconds) * 1000;
    this.memory.delete(key);
    this.memory.set(key, { value, expiresAt });
    if (this.memory.size > this.maxMemoryEntries) {
      for (const [k, item] of this.memory) {
        if (now >= item.expiresAt) this.memory.delete(k);
        if (this.memory.size <= this.maxMemoryEntries) break;
      }
      while (this.memory.size > this.maxMemoryEntries) {
        const oldest = this.memory.keys().next().value;
        if (!oldest) break;
        this.memory.delete(oldest);
      }
    }
  }

  async getString(key: string): Promise<string | null> {
    if (this.getActiveBackend() === "redis") {
      const redisValue = await this.command<string>(["GET", key]);
      if (typeof redisValue === "string") {
        this.stats.hits += 1;
        return redisValue;
      }
      if (!this.isCircuitOpen()) {
        // Fall through to memory only if Redis failed open; otherwise it's a real miss
        const memFallback = this.memoryGet(key);
        if (memFallback !== null) {
          this.stats.hits += 1;
          return memFallback;
        }
        this.stats.misses += 1;
        return null;
      }
    }

    const memValue = this.memoryGet(key);
    if (memValue !== null) {
      this.stats.hits += 1;
      return memValue;
    }
    this.stats.misses += 1;
    return null;
  }

  async setString(key: string, value: string, ttlSeconds: number): Promise<void> {
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    this.stats.sets += 1;
    this.memorySet(key, value, ttl);
    if (this.getActiveBackend() === "redis") {
      await this.command(["SET", key, value, "EX", ttl]);
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.getString(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.setString(key, JSON.stringify(value), ttlSeconds);
  }

  /**
   * Increments a numeric counter with expiration (used for sliding-window rate limits
   * and distributed cache invalidation epochs).
   */
  async incrementWithTtl(key: string, ttlSeconds: number): Promise<number> {
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    if (this.getActiveBackend() === "redis") {
      const count = await this.command<number>(["INCR", key]);
      if (typeof count === "number" && Number.isFinite(count)) {
        if (count === 1) {
          await this.command(["EXPIRE", key, ttl]);
        }
        return count;
      }
    }

    const now = Date.now();
    const existing = this.memory.get(key);
    if (!existing || now >= existing.expiresAt) {
      this.memorySet(key, "1", ttl);
      return 1;
    }
    const next = (Number.parseInt(existing.value, 10) || 0) + 1;
    this.memory.delete(key);
    this.memory.set(key, { value: String(next), expiresAt: existing.expiresAt });
    return next;
  }

  async delete(key: string): Promise<void> {
    this.memory.delete(key);
    if (this.getActiveBackend() === "redis") {
      await this.command(["DEL", key]);
    }
  }

  async getEpoch(namespace: string): Promise<number> {
    const key = `li:epoch:${namespace}`;
    if (this.getActiveBackend() === "redis") {
      const raw = await this.command<string | number>(["GET", key]);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
    const local = this.memoryGet(key);
    return local ? Number.parseInt(local, 10) || 0 : 0;
  }

  async bumpEpoch(namespace: string): Promise<number> {
    const key = `li:epoch:${namespace}`;
    if (this.getActiveBackend() === "redis") {
      const next = await this.command<number>(["INCR", key]);
      if (typeof next === "number" && Number.isFinite(next)) {
        this.memorySet(key, String(next), 86_400 * 30);
        return next;
      }
    }
    const current = Number.parseInt(this.memoryGet(key) ?? "0", 10) || 0;
    const next = current + 1;
    this.memorySet(key, String(next), 86_400 * 30);
    return next;
  }

  /**
   * Cache-aside helper with in-process singleflight coalescing so N concurrent requests
   * for a cold key execute only one upstream fetch.
   */
  async getOrSetJson<T>(
    key: string,
    ttlSeconds: number,
    fetcher: () => Promise<T>
  ): Promise<{ value: T; source: "cache" | "origin" | "coalesced" }> {
    const cached = await this.getJson<T>(key);
    if (cached !== null) {
      return { value: cached, source: "cache" };
    }

    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.stats.coalesced += 1;
      const value = await existing;
      return { value, source: "coalesced" };
    }

    let promise!: Promise<T>;
    promise = (async () => {
      try {
        const fresh = await fetcher();
        await this.setJson(key, fresh, ttlSeconds);
        return fresh;
      } finally {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      }
    })();

    this.inFlight.set(key, promise);
    const value = await promise;
    return { value, source: "origin" };
  }

  async ping(): Promise<{ ok: boolean; backend: CacheBackend; latencyMs: number }> {
    const start = performance.now();
    if (this.getActiveBackend() === "redis") {
      const res = await this.command<string>(["PING"]);
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      return { ok: res === "PONG", backend: "redis", latencyMs };
    }
    return {
      ok: true,
      backend: "memory",
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }

  getStats(): CacheStats {
    const totalReads = this.stats.hits + this.stats.misses;
    return {
      backend: this.getActiveBackend(),
      redisConfigured: Boolean(this.configProvider()),
      circuitOpen: this.isCircuitOpen(),
      hits: this.stats.hits,
      misses: this.stats.misses,
      coalesced: this.stats.coalesced,
      sets: this.stats.sets,
      redisErrors: this.stats.redisErrors,
      memoryEntries: this.memory.size,
      hitRatePct:
        totalReads > 0 ? Math.round((this.stats.hits / totalReads) * 10_000) / 100 : 0,
    };
  }

  clearMemory(): void {
    this.memory.clear();
  }

  resetStats(): void {
    this.stats = {
      hits: 0,
      misses: 0,
      coalesced: 0,
      sets: 0,
      redisErrors: 0,
    };
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }
}

const globalForStore = globalThis as unknown as {
  __listeningIndexCacheStore?: DistributedCacheStore;
};

export const cacheStore = (globalForStore.__listeningIndexCacheStore ??= new DistributedCacheStore());
