export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Process-local fixed-window limiter.
 *
 * This protects a single API process from accidental or basic abusive bursts.
 * Multi-instance deployments must replace it with a shared store such as Redis.
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();
  private operations = 0;

  constructor(
    private readonly maxRequests = 120,
    private readonly windowMs = 60_000,
    private readonly maxBuckets = 10_000
  ) {
    if (!Number.isInteger(maxRequests) || maxRequests < 1) {
      throw new Error('maxRequests must be a positive integer');
    }
    if (!Number.isInteger(windowMs) || windowMs < 1) {
      throw new Error('windowMs must be a positive integer');
    }
    if (!Number.isInteger(maxBuckets) || maxBuckets < 1) {
      throw new Error('maxBuckets must be a positive integer');
    }
  }

  consume(key: string, now = Date.now()): RateLimitDecision {
    const normalizedKey = key.trim() || 'anonymous';
    let bucket = this.buckets.get(normalizedKey);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 1, resetAt: now + this.windowMs };
      this.buckets.set(normalizedKey, bucket);
    } else if (bucket.count >= this.maxRequests) {
      this.maybePrune(now);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        resetAt: bucket.resetAt,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1_000)),
      };
    } else {
      bucket.count += 1;
    }

    this.maybePrune(now);
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - bucket.count),
      resetAt: bucket.resetAt,
      retryAfterSeconds: 0,
    };
  }

  private maybePrune(now: number): void {
    this.operations += 1;
    if (this.operations % 256 !== 0 && this.buckets.size <= this.maxBuckets) return;

    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }

    // Bound memory if an attacker rotates through many source IPs.
    while (this.buckets.size > this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}
