import { Router } from 'express';
import { containsBadWord } from '@nightslide/profanity';
import { pool } from '../db.js';
import { rateLimit } from '../middleware.js';

/**
 * The leaderboard. One row per (name, map, mode) — a submit only sticks if it
 * BEATS the player's existing entry (lower time for timetrial, higher score
 * otherwise). Names are honor-system (no accounts): same name = same entry.
 */

// keep in sync with src/config (arenas.ts / ModeLoader)
export const MAPS = ['playground', 'drift-arena', 'parking-lot', 'circuit', 'docklands', 'airfield'];
// playground is practice-only: it's tracked in analytics but never rankable —
// the client only submits scores for modes that produce one (see rankableValue)
export const MODES = ['playground', 'scoring', 'gymkhana', 'survival', 'timetrial'];
export const CARS = ['viper', 'pip', 'bolt', 'brute', 'kaze'];
const lowerIsBetter = (mode) => mode === 'timetrial';

export function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16);
  return name.length >= 2 ? name : null;
}

async function rankOf(map, mode, name) {
  const cmp = lowerIsBetter(mode) ? '<' : '>';
  const { rows } = await pool.query(
    `SELECT value, (SELECT COUNT(*)+1 FROM scores b WHERE b.map=$1 AND b.mode=$2 AND b.value ${cmp} a.value) AS rank
     FROM scores a WHERE a.map=$1 AND a.mode=$2 AND a.name=$3`,
    [map, mode, name],
  );
  return rows[0] ? { rank: Number(rows[0].rank), value: Number(rows[0].value) } : null;
}

export const scores = Router();

scores.get('/', async (req, res) => {
  const { map, mode, name } = req.query;
  if (!MAPS.includes(map) || !MODES.includes(mode)) return res.status(400).json({ error: 'bad map/mode' });
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const dir = lowerIsBetter(mode) ? 'ASC' : 'DESC';
  try {
    const { rows } = await pool.query(
      `SELECT name, car, value FROM scores WHERE map=$1 AND mode=$2 ORDER BY value ${dir}, created_at ASC LIMIT $3`,
      [map, mode, limit],
    );
    const board = rows.map((r, i) => ({ rank: i + 1, name: r.name, car: r.car, value: Number(r.value) }));
    const who = cleanName(name);
    const mine = who ? await rankOf(map, mode, who) : null;
    res.json({ board, me: mine && { rank: mine.rank, value: mine.value } });
  } catch (err) {
    console.error('[api] board query failed', err);
    res.status(500).json({ error: 'db' });
  }
});

scores.post('/', rateLimit(10), async (req, res) => {
  const { map, mode, car } = req.body ?? {};
  const name = cleanName(req.body?.name);
  const key = typeof req.body?.key === 'string' ? req.body.key.slice(0, 64) : '';
  const value = Math.round(Number(req.body?.value));
  if (!name) return res.status(400).json({ error: 'bad name' });
  // hard profanity gate: checked on the raw input too, so leet attempts that
  // cleaning would mangle ("Sh!t" → "Sht") still get caught. Nothing is
  // written to the DB when this trips.
  if (containsBadWord(req.body?.name) || containsBadWord(name)) return res.status(400).json({ error: 'profanity' });
  if (!key) return res.status(400).json({ error: 'bad key' });
  if (!MAPS.includes(map) || !MODES.includes(mode)) return res.status(400).json({ error: 'bad map/mode' });
  if (!Number.isFinite(value) || value <= 0 || value > 100_000_000) return res.status(400).json({ error: 'bad value' });
  if (lowerIsBetter(mode) && value < 3000) return res.status(400).json({ error: 'bad value' }); // sub-3s "laps" aren't real
  try {
    // claim-on-first-use: the first device key to post under a name owns it,
    // so strangers can't post as you. (Clearing site data forfeits the claim —
    // the admin panel can free a name by deleting the player.)
    await pool.query('INSERT INTO names (name, owner_key) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING', [name, key]);
    const { rows: owner } = await pool.query('SELECT owner_key FROM names WHERE name=$1', [name]);
    if (owner[0].owner_key !== key) return res.status(409).json({ error: 'name taken' });
    // only overwrite the player's row if this run BEATS it
    await pool.query(
      `INSERT INTO scores (name, map, mode, car, value) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (name, map, mode) DO UPDATE SET value = EXCLUDED.value, car = EXCLUDED.car, created_at = now()
       WHERE ($6 AND EXCLUDED.value < scores.value) OR (NOT $6 AND EXCLUDED.value > scores.value)`,
      [name, map, mode, CARS.includes(car) ? car : '', value, lowerIsBetter(mode)],
    );
    const mine = await rankOf(map, mode, name);
    res.json({ rank: mine.rank, best: mine.value });
  } catch (err) {
    console.error('[api] submit failed', err);
    res.status(500).json({ error: 'db' });
  }
});
