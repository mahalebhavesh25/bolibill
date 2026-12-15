export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  maxBuckets?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiter {
  check(key: string, now?: number): RateLimitDecision;
  size(): number;
  clear(): void;
}

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 30;
const DEFAULT_MAX_BUCKETS = 2_000;

const registeredLimiters = new Map<string, SlidingWindowRateLimiter>();

/**
 * Creates a bounded in-memory sliding-window rate limiter with TTL pruning and
 * max-bucket eviction so spoofed client headers cannot cause unbounded growth.
 */
export function createSlidingWindowRateLimiter(
  options: RateLimitOptions = {}
): SlidingWindowRateLimiter {
  const windowMs = Math.max(1_000, Math.round(options.windowMs ?? DEFAULT_WINDOW_MS));
  const maxRequests = Math.max(1, Math.round(options.maxRequests ?? DEFAULT_MAX_REQUESTS));
  const maxBuckets = Math.max(16, Math.round(options.maxBuckets ?? DEFAULT_MAX_BUCKETS));
  const buckets = new Map<string, number[]>();

  const evictExpired = (now: number): void => {
    for (const [bucketKey, timestamps] of buckets) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(bucketKey);
      } else if (fresh.length !== timestamps.length) {
        buckets.set(bucketKey, fresh);
      }
    }
  };

  const check = (rawKey: string, now = Date.now()): RateLimitDecision => {
    const key = (rawKey || "local").slice(0, 128);
    const existing = buckets.get(key) || [];
    const active = existing.filter((t) => now - t < windowMs);

    if (active.length >= maxRequests) {
      buckets.set(key, active);
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000)
      );
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    if (!buckets.has(key) && buckets.size >= maxBuckets) {
      evictExpired(now);
      while (buckets.size >= maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }

    active.push(now);
    // Refresh insertion order for FIFO/LRU eviction fairness
    buckets.delete(key);
    buckets.set(key, active);

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  };

  return {
    check,
    size: () => buckets.size,
    clear: () => buckets.clear(),
  };
}

export function getNamedRateLimiter(
  name: string,
  options?: RateLimitOptions
): SlidingWindowRateLimiter {
  const existing = registeredLimiters.get(name);
  if (existing) return existing;
  const created = createSlidingWindowRateLimiter(options);
  registeredLimiters.set(name, created);
  return created;
}

export function resetRateLimiterForTests(): void {
  for (const limiter of registeredLimiters.values()) {
    limiter.clear();
  }
}
