import { Router } from 'express';
import { containsBadWord } from '@nightslide/profanity';
import { pool } from '../db.js';
import { rateLimit } from '../middleware.js';
import { CARS, MAX_VALUE, cleanName } from './scores.js';

/**
 * Daily challenge — one fixed map + mode + car for everyone, rolling over at
 * 00:00 UTC, with its own board.
 *
 * The combo is picked SERVER-SIDE and stored, for three reasons: everyone
 * provably gets the same one, the pool can be curated to combos that actually
 * play well, and a bad day can be fixed from the admin panel without shipping a
 * client. The client only reads it.
 *
 * The daily deliberately ignores the player's unlock state — driving a car you
 * haven't earned for a day is the best advert for earning it.
 */

/**
 * Curated (map, mode) pairs. Each must appear in that arena's `modes` list in
 * config/arenas.ts, and flagged/unreleased maps stay out until they ship.
 */
const POOL = [
  { map: 'drift-arena', mode: 'scoring' },
  { map: 'drift-arena', mode: 'gymkhana' },
  { map: 'drift-arena', mode: 'survival' },
  { map: 'parking-lot', mode: 'scoring' },
  { map: 'parking-lot', mode: 'gymkhana' },
  { map: 'parking-lot', mode: 'timetrial' },
  { map: 'circuit', mode: 'timetrial' },
  { map: 'circuit', mode: 'scoring' },
  { map: 'circuit', mode: 'survival' },
];

const lowerIsBetter = (mode) => mode === 'timetrial';

/** Today in UTC as YYYY-MM-DD — the rollover boundary every player shares. */
export function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** Stable hash of the date string, so a given day always maps to one combo. */
function seedFor(date) {
  let h = 2166136261;
  for (let i = 0; i < date.length; i++) {
    h ^= date.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Select the row with the date rendered as TEXT. A Postgres DATE comes back as
 * a JS Date at LOCAL midnight, so converting it back to a UTC day shifts it by
 * one for any server east of UTC — the label would name the wrong day.
 */
const SEL = `SELECT to_char(date, 'YYYY-MM-DD') AS date, map, mode, car FROM daily WHERE date=$1`;

/** Read today's row, creating it from the pool on first request of the day. */
async function ensureDaily(date) {
  const { rows } = await pool.query(SEL, [date]);
  if (rows[0]) return rows[0];

  const seed = seedFor(date);
  const pick = POOL[seed % POOL.length];
  const car = CARS[(seed >> 5) % CARS.length];
  // ON CONFLICT DO NOTHING: two first-requests of the day can race here
  await pool.query('INSERT INTO daily (date, map, mode, car) VALUES ($1,$2,$3,$4) ON CONFLICT (date) DO NOTHING', [
    date,
    pick.map,
    pick.mode,
    car,
  ]);
  const again = await pool.query(SEL, [date]);
  return again.rows[0];
}

function shape(row) {
  return { date: row.date, map: row.map, mode: row.mode, car: row.car };
}

export const daily = Router();

/** Today's challenge. */
daily.get('/', async (_req, res) => {
  try {
    res.json(shape(await ensureDaily(utcDay())));
  } catch (err) {
    console.error('[api] daily lookup failed', err);
    res.status(500).json({ error: 'db' });
  }
});

/** Today's board (plus the caller's rank when `name` is given). */
daily.get('/board', async (req, res) => {
  const date = utcDay();
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  try {
    const today = await ensureDaily(date);
    const dir = lowerIsBetter(today.mode) ? 'ASC' : 'DESC';
    const { rows } = await pool.query(
      `SELECT name, car, value FROM daily_scores WHERE date=$1 ORDER BY value ${dir}, created_at ASC LIMIT $2`,
      [date, limit],
    );
    const board = rows.map((r, i) => ({ rank: i + 1, name: r.name, car: r.car, value: Number(r.value) }));
    const who = cleanName(req.query.name);
    let me = null;
    if (who) {
      const cmp = lowerIsBetter(today.mode) ? '<' : '>';
      const { rows: mine } = await pool.query(
        `SELECT value, (SELECT COUNT(*)+1 FROM daily_scores b WHERE b.date=$1 AND b.value ${cmp} a.value) AS rank
         FROM daily_scores a WHERE a.date=$1 AND a.name=$2`,
        [date, who],
      );
      if (mine[0]) me = { rank: Number(mine[0].rank), value: Number(mine[0].value) };
    }
    res.json({ challenge: shape(today), board, me });
  } catch (err) {
    console.error('[api] daily board failed', err);
    res.status(500).json({ error: 'db' });
  }
});

/**
 * Submit a daily attempt. Reuses the same name-ownership claim as the main
 * board, so a name means the same person in both places.
 */
daily.post('/scores', rateLimit(10), async (req, res) => {
  const date = utcDay();
  const name = cleanName(req.body?.name);
  const key = typeof req.body?.key === 'string' ? req.body.key.slice(0, 64) : '';
  const value = Math.round(Number(req.body?.value));
  const car = req.body?.car;
  if (!name) return res.status(400).json({ error: 'bad name' });
  if (containsBadWord(req.body?.name) || containsBadWord(name)) return res.status(400).json({ error: 'profanity' });
  if (!key) return res.status(400).json({ error: 'bad key' });
  if (!Number.isFinite(value) || value <= 0) return res.status(400).json({ error: 'bad value' });
  try {
    const today = await ensureDaily(date);
    // the plausible ceiling depends on the mode, which only today's row knows
    if (value > (MAX_VALUE[today.mode] ?? 0)) return res.status(400).json({ error: 'bad value' });
    if (lowerIsBetter(today.mode) && value < 3000) return res.status(400).json({ error: 'bad value' });

    await pool.query('INSERT INTO names (name, owner_key) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING', [name, key]);
    const { rows: owner } = await pool.query('SELECT owner_key FROM names WHERE name=$1', [name]);
    if (owner[0].owner_key !== key) return res.status(409).json({ error: 'name taken' });

    await pool.query(
      `INSERT INTO daily_scores (date, name, car, value) VALUES ($1,$2,$3,$4)
       ON CONFLICT (date, name) DO UPDATE SET value = EXCLUDED.value, car = EXCLUDED.car, created_at = now()
       WHERE ($5 AND EXCLUDED.value < daily_scores.value) OR (NOT $5 AND EXCLUDED.value > daily_scores.value)`,
      [date, name, CARS.includes(car) ? car : '', value, lowerIsBetter(today.mode)],
    );

    const cmp = lowerIsBetter(today.mode) ? '<' : '>';
    const { rows } = await pool.query(
      `SELECT value, (SELECT COUNT(*)+1 FROM daily_scores b WHERE b.date=$1 AND b.value ${cmp} a.value) AS rank
       FROM daily_scores a WHERE a.date=$1 AND a.name=$2`,
      [date, name],
    );
    res.json({ rank: Number(rows[0].rank), best: Number(rows[0].value) });
  } catch (err) {
    console.error('[api] daily submit failed', err);
    res.status(500).json({ error: 'db' });
  }
});

export { POOL as DAILY_POOL };
