/**
 * Release flags — content that ships in the build but stays hidden until a
 * flag flips. Flipping one in an update (or remotely: the leaderboard API can
 * serve overrides that `applyRemoteFlags` merges at boot) releases the content
 * to every player with no other code change. Flagged-off maps still show in
 * the picker as "coming soon" teasers.
 */
export const FLAGS: Record<string, boolean> = {
  docklands: false,
  airfield: false,
};

/** True when the content behind `flag` is released (no flag = always on). */
export function flagEnabled(flag?: string): boolean {
  return !flag || FLAGS[flag] === true;
}

/** Merge server-side overrides (e.g. `{ docklands: true }`) over the defaults. */
export function applyRemoteFlags(remote: Record<string, boolean>): void {
  for (const [k, v] of Object.entries(remote)) if (k in FLAGS && typeof v === 'boolean') FLAGS[k] = v;
}
