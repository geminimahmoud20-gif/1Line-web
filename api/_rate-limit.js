// In-memory, per warm instance: stops one address (or a burst from many) flooding a route. It is not a
// hard quota (a cold start resets it), so the routes that use it also have their own checks.
export function createRateLimiter({ max, windowMs }, now = () => Date.now()) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const entry = hits.get(key);
    if (!entry || t - entry.start > windowMs) {
      if (hits.size > 5000) hits.clear();
      hits.set(key, { start: t, count: 1 });
      return false;
    }
    entry.count += 1;
    return entry.count > max;
  };
}

/** The caller's address as Vercel passes it */
export const clientIp = (request) => (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';

/**
 * Distributed rate limiter for Vercel serverless routes: uses Upstash Redis REST
 * when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are configured, and
 * falls back cleanly to the in-memory limiter otherwise.
 */
export function createDistributedRateLimiter({ max, windowMs, prefix = 'rl' }, now = () => Date.now()) {
  const local = createRateLimiter({ max, windowMs }, now);
  return async (key) => {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return local(key);
    try {
      const redisKey = `${prefix}:${key}`;
      const res = await fetch(`${url}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['PEXPIRE', redisKey, String(windowMs), 'NX']
        ])
      });
      if (!res.ok) return local(key);
      const data = await res.json();
      const count = Number(data?.[0]?.result || 0);
      return count > max;
    } catch {
      return local(key);
    }
  };
}
