import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initDb } from './db.js';
import { cors } from './middleware.js';
import { admin } from './routes/admin.js';
import { daily } from './routes/daily.js';
import { events } from './routes/events.js';
import { flags } from './routes/flags.js';
import { scores } from './routes/scores.js';

/**
 * NIGHTSLIDE API — bootstrap only; the actual behavior lives in routes/:
 *
 *   /api/scores        the leaderboard (GET board, POST run)
 *   /api/flags         public release flags (DB-backed, admin-editable)
 *   /api/events        anonymous analytics pings
 *   /api/admin/*       stats + flag toggles + moderation (Bearer ADMIN_TOKEN)
 *   /admin             the one-file admin panel
 *   /api/health        liveness
 */
const PORT = Number(process.env.PORT ?? 3000);
const adminHtml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'admin.html'), 'utf8');

const app = express();
// A Time Trial submit carries a ghost (the recorded racing line), so the scores
// route gets a bigger body budget than everything else. Mounted FIRST so it
// parses those requests before the tight global limit sees them; the ghost
// itself is still capped and validated in routes/scores.js.
app.use('/api/scores', express.json({ limit: '96kb' }));
app.use(express.json({ limit: '2kb' }));
app.use(cors);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/scores', scores);
app.use('/api/daily', daily);
app.use('/api/flags', flags);
app.use('/api/events', events);
app.use('/api/admin', admin);
app.get('/admin', (_req, res) => res.type('html').send(adminHtml));

await initDb();
app.listen(PORT, () => console.log(`[api] nightslide api on :${PORT}`));
