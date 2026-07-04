/**
 * Shared middleware: CORS, per-IP rate limiting, and admin bearer auth.
 */

export function cors(req, res, next) {
  res.set('Access-Control-Allow-Origin', process.env.CORS_ORIGIN ?? '*');
  res.set('Access-Control-Allow-Headers', 'content-type, authorization');
  res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
}

/** In-memory per-IP limiter factory (N hits per minute).
 *  ponytail: resets on restart; move to redis if this ever scales out. */
export function rateLimit(perMinute) {
  const hits = new Map();
  return (req, res, next) => {
    const ip = req.headers['x-forwarded-for'] ?? req.ip;
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 10_000) hits.clear(); // crude memory cap
    if (recent.length > perMinute) return res.status(429).json({ error: 'slow down' });
    next();
  };
}

/** Admin routes require `Authorization: Bearer $ADMIN_TOKEN`. With no token
 *  configured the whole admin surface is disabled. */
export function adminAuth(req, res, next) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return res.status(503).json({ error: 'admin disabled (set ADMIN_TOKEN)' });
  if (req.headers.authorization !== `Bearer ${token}`) return res.status(401).json({ error: 'unauthorized' });
  next();
}
