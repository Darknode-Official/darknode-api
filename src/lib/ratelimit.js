// Fixed-window, in-memory rate limiter. Good for one machine; use a shared store
// (for example Redis) once the API runs on more than one.
function clientIp(c) {
  return (
    c.req.header("fly-client-ip") ||
    (c.req.header("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}

function rateLimit({ windowMs, max, key, name = "default" }) {
  const hits = new Map();
  return async (c, next) => {
    const now = Date.now();
    const id = `${name}:${key(c)}`;
    let entry = hits.get(id);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      hits.set(id, entry);
    }
    entry.count += 1;
    if (hits.size > 50000) {
      for (const [k, e] of hits) if (now - e.start >= windowMs) hits.delete(k);
    }
    if (entry.count > max) {
      c.header("Retry-After", String(Math.ceil((entry.start + windowMs - now) / 1000)));
      return c.json({ error: "too many requests, try again later" }, 429);
    }
    await next();
  };
}

module.exports = { rateLimit, clientIp };
