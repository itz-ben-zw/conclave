import { describe, expect, it } from 'vitest';
import { InMemoryRateLimiter } from './rate-limit';

describe('InMemoryRateLimiter', () => {
  it('allows requests up to the limit and then blocks the next request', () => {
    const limiter = new InMemoryRateLimiter(2, 10_000);
    const first = limiter.consume('user:1', 1_000);
    const second = limiter.consume('user:1', 1_100);
    const third = limiter.consume('user:1', 1_200);

    expect(first).toMatchObject({ allowed: true, remaining: 1, limit: 2 });
    expect(second).toMatchObject({ allowed: true, remaining: 0, limit: 2 });
    expect(third).toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 10,
      resetAt: 11_000,
    });
  });

  it('resets a bucket when its fixed window expires', () => {
    const limiter = new InMemoryRateLimiter(1, 1_000);
    expect(limiter.consume('ip:127.0.0.1', 1_000).allowed).toBe(true);
    expect(limiter.consume('ip:127.0.0.1', 1_500).allowed).toBe(false);
    expect(limiter.consume('ip:127.0.0.1', 2_000)).toMatchObject({
      allowed: true,
      remaining: 0,
      resetAt: 3_000,
    });
  });

  it('keeps separate limits for separate users or IP addresses', () => {
    const limiter = new InMemoryRateLimiter(1, 1_000);
    expect(limiter.consume('user:1', 1_000).allowed).toBe(true);
    expect(limiter.consume('user:2', 1_000).allowed).toBe(true);
    expect(limiter.consume('ip:127.0.0.1', 1_000).allowed).toBe(true);
    expect(limiter.consume('user:1', 1_100).allowed).toBe(false);
  });

  it('rejects invalid limiter configuration', () => {
    expect(() => new InMemoryRateLimiter(0, 1_000)).toThrow();
    expect(() => new InMemoryRateLimiter(10, 0)).toThrow();
  });
});
