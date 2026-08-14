import pg from 'pg';

/**
 * Database layer — one pool, schema init (idempotent, retried while the db
 * container starts), and the tiny query surface the routes share.
 *
 * Tables:
 *   scores  one row per (name, map, mode); the board.
 *   flags   release flags — THE source of truth (env FLAGS only seeds them).
 *   events  lightweight analytics pings (run_start / run_end).
 */
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://nightslide:nightslide@localhost:5432/nightslide';

export const pool = new pg.Pool({ connectionString: DATABASE_URL });

// an idle client dropping (db restart, failover) must not crash the process —
// the pool replaces it on the next query
pool.on('error', (err) => console.error('[api] idle pg client error:', err.message));

/** Flags that exist in the client (src/config/flags.ts) — seeded on boot. */
const KNOWN_FLAGS = ['docklands', 'airfield'];

export async function initDb() {
  for (let i = 0; ; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS scores (
          id BIGSERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          map TEXT NOT NULL,
          mode TEXT NOT NULL,
          car TEXT NOT NULL DEFAULT '',
          value BIGINT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (name, map, mode)
        )`);
      await pool.query('CREATE INDEX IF NOT EXISTS scores_board ON scores (map, mode, value)');
      // ghost = the recorded racing line for this row's run (Time Trial), so a
      // player can download and race the world #1. Added after the fact, hence
      // the separate ALTER rather than a column in CREATE TABLE.
      await pool.query('ALTER TABLE scores ADD COLUMN IF NOT EXISTS ghost JSONB');
      await pool.query(`
        CREATE TABLE IF NOT EXISTS flags (
          id TEXT PRIMARY KEY,
          enabled BOOLEAN NOT NULL DEFAULT false,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS events (
          id BIGSERIAL PRIMARY KEY,
          kind TEXT NOT NULL,
          map TEXT NOT NULL DEFAULT '',
          mode TEXT NOT NULL DEFAULT '',
          car TEXT NOT NULL DEFAULT '',
          value BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      await pool.query('CREATE INDEX IF NOT EXISTS events_time ON events (created_at)');
      // name claiming: first device to post under a name owns it (see scores.js)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS names (
          name TEXT PRIMARY KEY,
          owner_key TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      // daily challenge: one fixed map+mode+car for everyone, resetting at
      // 00:00 UTC. Its scores live in their OWN table rather than in `scores`,
      // so the live UNIQUE (name, map, mode) key never has to be migrated and a
      // daily attempt can't disturb a player's all-time board entry.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS daily (
          date DATE PRIMARY KEY,
          map TEXT NOT NULL,
          mode TEXT NOT NULL,
          car TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS daily_scores (
          id BIGSERIAL PRIMARY KEY,
          date DATE NOT NULL,
          name TEXT NOT NULL,
          car TEXT NOT NULL DEFAULT '',
          value BIGINT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (date, name)
        )`);
      await pool.query('CREATE INDEX IF NOT EXISTS daily_board ON daily_scores (date, value)');
      await seedFlags();
      return;
    } catch (err) {
      // auth/missing-db errors never heal on retry — fail loud with a hint
      if (err.code === '28000' || err.code === '28P01' || err.code === '3D000') {
        console.error(
          `[api] postgres refused the login: ${err.message}\n` +
            `      url: ${DATABASE_URL.replace(/:[^:@/]+@/, ':…@')}\n` +
            `      local postgres? create the role + db once:\n` +
            `        psql -d postgres -c "CREATE ROLE nightslide LOGIN PASSWORD 'nightslide'"\n` +
            `        psql -d postgres -c "CREATE DATABASE nightslide OWNER nightslide"\n` +
            `      or point DATABASE_URL at an existing db.`,
        );
        throw err;
      }
      if (i >= 30) throw err;
      console.log(`[api] waiting for postgres… (${err.message})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

/** Insert known flags if missing; env FLAGS ("docklands,airfield") sets the
 *  initial enabled state only — after that the admin panel owns them. */
async function seedFlags() {
  const envOn = new Set((process.env.FLAGS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  for (const id of KNOWN_FLAGS) {
    await pool.query('INSERT INTO flags (id, enabled) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [id, envOn.has(id)]);
  }
}
