# NIGHTSLIDE — Competition & Progression (as built)

> Supersedes the old XP/credits design (which was built, then deliberately
> replaced): a grind economy made unlocks feel like purchases, not achievements.
> The game's motivation loop is now **competition + skill milestones**.

## The loop

1. Pick a car, a map and a mode; drive.
2. The run posts to a **global leaderboard** for that map+mode (name is
   honor-system, set once, stored in the profile).
3. Skill milestones unlock the rest of the content — each unlock is something
   you *did*, not something you saved up for.

## Skill milestones (`src/config/unlocks.ts`, checked in `src/progress/`)

| Kind | Example | Reads |
| --- | --- | --- |
| `score` | "Bank 40,000 in one run" | best single-run score |
| `combo` | "Hit a ×8 combo" | best multiplier (tracked from the HUD stream) |
| `timetrial` | "Finish a Time Trial" | completed-course count |
| `runs` | "Complete 25 runs" | lifetime runs |

Gating policy per the design intent: **only gate what is genuinely distinct.**
Nightviper and Pip (two different free flavours) are open from the start;
Voltbolt / Brute / Kaze and the later maps sit behind milestones because they
actually play differently. Locked cards show the milestone and a live progress
meter. Cars bought under the old credit economy stay unlocked (profile
migration).

## Leaderboards (`server/`, `src/net/leaderboard.ts`)

- Tiny Express + Postgres service; one row per (name, map, mode) — a submit
  only sticks if it beats your existing entry. Timetrial ranks ascending
  (time), everything else descending (score).
- Deployed via `docker-compose.yml` (web + api + db) for Dokploy; nginx proxies
  `/api` so the client is zero-config.
- The client never throws when offline — boards hide, runs still count locally.
- Honor-system names, light validation + rate limiting only. Real anti-cheat is
  out of scope for an arcade board.

## Release flags (`src/config/flags.ts`)

Future maps (Docklands, Airfield) ship fully built but flagged off — they
appear in the picker as "SOON" teasers. Release by flipping the flag in an
update, or remotely by setting `FLAGS=docklands` on the api service
(`GET /api/flags` merges over the client defaults at boot).
