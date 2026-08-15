import { applyRemoteFlags } from '../config';

/**
 * Leaderboard client — a thin, failure-tolerant wrapper over the tiny scores
 * API (see server/). Every call resolves to `null` (never throws) when the
 * network or service is down, so the game plays fine fully offline; the shell
 * simply hides the boards. Same-origin `/api` by default (nginx proxies it);
 * override with VITE_API_URL for split hosting.
 */
const BASE: string = (import.meta.env?.VITE_API_URL as string | undefined) ?? '';

export interface BoardRow {
  rank: number;
  name: string;
  car: string;
  value: number;
}

export interface BoardResponse {
  board: BoardRow[];
  me: { rank: number; value: number } | null;
}

export interface SubmitResult {
  rank: number;
  best: number;
}

async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(`${BASE}${path}`, { ...init, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null; // offline / api down — the shell degrades gracefully
  }
}

export function fetchBoard(map: string, mode: string, name?: string, limit = 25): Promise<BoardResponse | null> {
  const q = new URLSearchParams({ map, mode, limit: String(limit) });
  if (name) q.set('name', name);
  return call<BoardResponse>(`/api/scores?${q}`);
}

/** Submit a run. `'taken'` = the name is claimed by another device (409);
 *  `null` = offline/api down. `key` is the device key that claims the name. */
export async function submitScore(entry: {
  name: string;
  key: string;
  map: string;
  mode: string;
  car: string;
  value: number;
  /** Recorded racing line (Time Trial). Stored with the row so others can race it. */
  ghost?: WireGhost;
}): Promise<SubmitResult | 'taken' | null> {
  try {
    const res = await fetch(`${BASE}/api/scores`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 409) return 'taken';
    if (!res.ok) return null;
    return (await res.json()) as SubmitResult;
  } catch {
    return null;
  }
}

/**
 * A ghost as it travels over the wire — the same packed shape the local ghost
 * store uses, so a downloaded ghost and a local one are interchangeable.
 */
export interface WireGhost {
  carId: string;
  timeMs: number;
  splits: number[];
  /** base64 of the Int16 pose buffer. */
  data: string;
}

export interface GhostResponse {
  /** Whose line this is — shown as attribution while you race it. */
  name: string;
  car: string;
  value: number;
  ghost: WireGhost;
}

/** The board leader's recorded line for this map+mode (null = none / offline). */
export function fetchGhost(map: string, mode: string, name?: string): Promise<GhostResponse | null> {
  const q = new URLSearchParams({ map, mode });
  if (name) q.set('name', name);
  return call<GhostResponse>(`/api/scores/ghost?${q}`);
}

/** Anonymous analytics ping (run started/finished) — fire and forget. */
export function postEvent(kind: 'run_start' | 'run_end', data: { map: string; mode: string; car: string; value?: number }): void {
  void call('/api/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, ...data }),
  });
}

/** Pull release-flag overrides from the server (lets an update flip a map live). */
export async function syncFlags(): Promise<void> {
  const remote = await call<Record<string, boolean>>('/api/flags');
  if (remote) applyRemoteFlags(remote);
}

/** The number a mode ranks on, from its results (null = nothing rankable).
 *  timetrial: course time (lower wins) · survival: time alive (higher wins) ·
 *  everything else: score. */
export function rankableValue(modeId: string, model: { score?: number; timeMs?: number }): number | null {
  if (modeId === 'timetrial' || modeId === 'survival') return model.timeMs ?? null;
  return model.score && model.score > 0 ? model.score : null;
}

/** Display formatting for a board value (times in seconds, points otherwise). */
export function formatValue(modeId: string, value: number): string {
  if (modeId === 'timetrial' || modeId === 'survival') return `${(value / 1000).toFixed(2)}s`;
  return value.toLocaleString('en-US');
}
