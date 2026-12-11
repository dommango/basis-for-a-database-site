// A small in-memory sliding window per client address: enough for a reader feedback form
// on one process, with no dependency. Every request counts, accepted or not.
export function slidingWindowLimiter({ limit, windowMs, now = () => Date.now(), maxKeys = 10_000 }) {
  let hits = new Map();

  // Drops addresses whose window has emptied, so the map cannot grow without bound.
  function prune(at) {
    hits = new Map([...hits].map(([k, times]) => [k, times.filter((t) => t > at - windowMs)]).filter(([, times]) => times.length));
  }

  return function rateLimit(req, res, next) {
    const at = now();
    if (hits.size >= maxKeys) prune(at);
    const key = req.ip || 'unknown';
    const recent = (hits.get(key) || []).filter((t) => t > at - windowMs);
    if (recent.length >= limit) {
      res.setHeader('Retry-After', String(Math.ceil((recent[0] + windowMs - at) / 1000)));
      return res.status(429).json({ success: false, error: 'too many submissions, try again later' });
    }
    hits.set(key, [...recent, at]);
    return next();
  };
}
