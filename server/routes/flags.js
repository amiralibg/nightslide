import { Router } from 'express';
import { pool } from '../db.js';

/** Public release flags — the client merges these over its defaults at boot.
 *  The DB is the source of truth; the admin panel flips them live. */
export const flags = Router();

flags.get('/', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT id, enabled FROM flags');
    res.json(Object.fromEntries(rows.map((r) => [r.id, r.enabled])));
  } catch (err) {
    console.error('[api] flags query failed', err);
    res.status(500).json({ error: 'db' });
  }
});
