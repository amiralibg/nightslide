import type { BoardRow, SubmitResult } from './leaderboard';

/**
 * Daily challenge client — the same failure-tolerant contract as
 * `net/leaderboard.ts`: every call resolves to `null` when the network or
 * service is down, so the game plays fine offline and the shell simply hides
 * the daily tile.
 */
const BASE: string = (import.meta.env?.VITE_API_URL as string | undefined) ?? '';

/** The fixed map + mode + car everyone drives today (UTC). */
export interface DailyChallenge {
  /** YYYY-MM-DD, UTC — the day this combo belongs to. */
  date: string;
  map: string;
  mode: string;
  car: string;
}

export interface DailyBoard {
  challenge: DailyChallenge;
  board: BoardRow[];
  me: { rank: number; value: number } | null;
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

/** Today's challenge (null = offline; the daily tile stays hidden). */
export function fetchDaily(): Promise<DailyChallenge | null> {
  return call<DailyChallenge>('/api/daily');
}

/** Today's board, with the caller's rank when `name` is supplied. */
export function fetchDailyBoard(name?: string, limit = 25): Promise<DailyBoard | null> {
  const q = new URLSearchParams({ limit: String(limit) });
  if (name) q.set('name', name);
  return call<DailyBoard>(`/api/daily/board?${q}`);
}

/** Submit a daily attempt. `'taken'` = the name belongs to another device. */
export async function submitDaily(entry: {
  name: string;
  key: string;
  car: string;
  value: number;
}): Promise<SubmitResult | 'taken' | null> {
  try {
    const res = await fetch(`${BASE}/api/daily/scores`, {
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
