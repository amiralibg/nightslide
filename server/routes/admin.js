import { Router } from 'express';
import { pool } from '../db.js';
import { adminAuth } from '../middleware.js';
import { CARS, MAPS, MODES, cleanName } from './scores.js';
import { DAILY_POOL, utcDay } from './daily.js';

/**
 * Admin surface (Bearer ADMIN_TOKEN): analytics rollups, live flag toggles,
 * and board moderation. The panel at /admin consumes exactly these.
 */
export const admin = Router();
admin.use(adminAuth);

admin.get('/stats', async (_req, res) => {
  try {
    const one = async (sql, params = []) => (await pool.query(sql, params)).rows;
    const [totals] = await one(`
      SELECT
        (SELECT COUNT(*) FROM scores)                                            AS entries,
        (SELECT COUNT(DISTINCT name) FROM scores)                                AS players,
        (SELECT COUNT(*) FROM events WHERE kind='run_start')                     AS runs_all,
        (SELECT COUNT(*) FROM events WHERE kind='run_start'
           AND created_at > now() - interval '1 day')                            AS runs_24h,
        (SELECT COUNT(*) FROM events WHERE kind='run_start'
           AND created_at > now() - interval '7 days')                           AS runs_7d`);
    const byMap = await one(
      `SELECT map, COUNT(*) AS runs FROM events WHERE kind='run_start' AND map<>'' GROUP BY map ORDER BY runs DESC`,
    );
    const byMode = await one(
      `SELECT mode, COUNT(*) AS runs FROM events WHERE kind='run_start' AND mode<>'' GROUP BY mode ORDER BY runs DESC`,
    );
    const byCar = await one(
      `SELECT car, COUNT(*) AS runs FROM events WHERE kind='run_start' AND car<>'' GROUP BY car ORDER BY runs DESC`,
    );
    const recent = await one(
      `SELECT name, map, mode, car, value, created_at FROM scores ORDER BY created_at DESC LIMIT 20`,
    );
    const daily = await one(
      `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, COUNT(*) AS runs
       FROM events WHERE kind='run_start' AND created_at > now() - interval '14 days'
       GROUP BY 1 ORDER BY 1`,
    );
    res.json({ totals, byMap, byMode, byCar, recent, daily });
  } catch (err) {
    console.error('[api] stats failed', err);
    res.status(500).json({ error: 'db' });
  }
});

/** Board browser with filters (map/mode whitelisted, name = substring). */
admin.get('/scores', async (req, res) => {
  const { map, mode, name } = req.query;
  const conds = [];
  const params = [];
  if (map && MAPS.includes(map)) {
    params.push(map);
    conds.push(`map=$${params.length}`);
  }
  if (mode && MODES.includes(mode)) {
    params.push(mode);
    conds.push(`mode=$${params.length}`);
  }
  if (typeof name === 'string' && name.trim()) {
    params.push(`%${name.trim().slice(0, 16)}%`);
    conds.push(`name ILIKE $${params.length}`);
  }
  params.push(Math.min(200, Math.max(1, Number(req.query.limit) || 50)));
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT id, name, map, mode, car, value, created_at FROM scores ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
    params,
  );
  res.json(rows);
});

/** Surgical moderation: drop one board entry by id. */
admin.delete('/scores/id/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'bad id' });
  const { rowCount } = await pool.query('DELETE FROM scores WHERE id=$1', [id]);
  res.json({ deleted: rowCount });
});

admin.get('/flags', async (_req, res) => {
  const { rows } = await pool.query('SELECT id, enabled, updated_at FROM flags ORDER BY id');
  res.json(rows);
});

admin.put('/flags/:id', async (req, res) => {
  const id = String(req.params.id);
  const enabled = req.body?.enabled;
  if (!/^[a-z0-9-]{1,32}$/.test(id) || typeof enabled !== 'boolean') return res.status(400).json({ error: 'bad flag' });
  await pool.query(
    'INSERT INTO flags (id, enabled) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET enabled=$2, updated_at=now()',
    [id, enabled],
  );
  res.json({ id, enabled });
});

/** Today's daily challenge plus the curated pool, for the panel's picker. */
admin.get('/daily', async (_req, res) => {
  const date = utcDay();
  const { rows } = await pool.query("SELECT to_char(date, 'YYYY-MM-DD') AS date, map, mode, car FROM daily WHERE date=$1", [date]);
  const { rows: counts } = await pool.query('SELECT COUNT(*)::int AS entries FROM daily_scores WHERE date=$1', [date]);
  res.json({ date, current: rows[0] ?? null, pool: DAILY_POOL, cars: CARS, entries: counts[0].entries });
});

/**
 * Override today's combo. Curating a bad day matters more than it sounds: the
 * daily is the one thing every player sees, and without this the only fix would
 * be a redeploy. Existing entries are cleared, because scores set under the old
 * combo aren't comparable to the new one.
 */
admin.put('/daily', async (req, res) => {
  const { map, mode, car } = req.body ?? {};
  const valid = DAILY_POOL.some((p) => p.map === map && p.mode === mode);
  if (!valid || !CARS.includes(car)) return res.status(400).json({ error: 'bad combo' });
  const date = utcDay();
  await pool.query(
    `INSERT INTO daily (date, map, mode, car) VALUES ($1,$2,$3,$4)
     ON CONFLICT (date) DO UPDATE SET map=EXCLUDED.map, mode=EXCLUDED.mode, car=EXCLUDED.car`,
    [date, map, mode, car],
  );
  const { rowCount } = await pool.query('DELETE FROM daily_scores WHERE date=$1', [date]);
  res.json({ date, map, mode, car, clearedEntries: rowCount });
});

/** Moderation: drop a player's board entries (optionally one map/mode). */
admin.delete('/scores/:name', async (req, res) => {
  const name = cleanName(req.params.name);
  if (!name) return res.status(400).json({ error: 'bad name' });
  const { map, mode } = req.query;
  const conds = ['name=$1'];
  const params = [name];
  if (map) {
    params.push(map);
    conds.push(`map=$${params.length}`);
  }
  if (mode) {
    params.push(mode);
    conds.push(`mode=$${params.length}`);
  }
  const { rowCount } = await pool.query(`DELETE FROM scores WHERE ${conds.join(' AND ')}`, params);
  // full delete (no map/mode filter) also frees the claimed name
  if (!map && !mode) await pool.query('DELETE FROM names WHERE name=$1', [name]);
  res.json({ deleted: rowCount });
});
