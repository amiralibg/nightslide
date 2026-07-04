import { Router } from 'express';
import { pool } from '../db.js';
import { rateLimit } from '../middleware.js';
import { CARS, MAPS, MODES } from './scores.js';

/**
 * Analytics pings — fire-and-forget from the client (run started / finished).
 * Deliberately anonymous: no names, no ids, just what was played. The admin
 * stats aggregate these.
 */
const KINDS = ['run_start', 'run_end'];

export const events = Router();

events.post('/', rateLimit(60), async (req, res) => {
  const { kind, map, mode, car } = req.body ?? {};
  const value = req.body?.value == null ? null : Math.round(Number(req.body.value));
  if (!KINDS.includes(kind)) return res.status(400).json({ error: 'bad kind' });
  try {
    await pool.query('INSERT INTO events (kind, map, mode, car, value) VALUES ($1,$2,$3,$4,$5)', [
      kind,
      MAPS.includes(map) ? map : '',
      MODES.includes(mode) ? mode : '',
      CARS.includes(car) ? car : '',
      Number.isFinite(value) ? value : null,
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[api] event insert failed', err);
    res.status(500).json({ error: 'db' });
  }
});
