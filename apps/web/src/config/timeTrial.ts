/**
 * Time Trial courses — an ordered list of gate centres the car must pass through,
 * PER ARENA (each map authors its own line). Pure data, like everything else in
 * config/. The circuit course is lap-based: the gates are checkpoints around the
 * loop and you run `laps` of them.
 */
export interface Gate {
  x: number;
  y: number;
}

export interface TimeTrialConfig {
  gates: Gate[];
  /** Pass radius (px) — within this of the next gate counts as crossing it. */
  gateRadius: number;
  /** Car must be moving faster than this (px/s) for the clock to start. */
  startSpeed: number;
  bestStorageKey: string;
  /** Number of laps of the gate loop (default 1 = run the sequence once). */
  laps?: number;
}

/** Parking Lot — a tight weave through the lanes between the parked rows. */
const parkingLot: TimeTrialConfig = {
  gates: [
    { x: 1000, y: 1180 },
    { x: 360, y: 880 },
    { x: 1640, y: 880 },
    { x: 1640, y: 520 },
    { x: 360, y: 520 },
    { x: 1000, y: 180 },
  ],
  gateRadius: 56,
  startSpeed: 25,
  bestStorageKey: 'nightslide:best-time-parking',
};

/** Grand Prix — checkpoints on the racing line; run 2 laps across start/finish. */
const circuit: TimeTrialConfig = {
  gates: [
    { x: 2050, y: 1690 },
    { x: 2720, y: 1280 },
    { x: 2600, y: 660 },
    { x: 2040, y: 470 },
    { x: 1480, y: 440 },
    { x: 920, y: 440 },
    { x: 400, y: 560 },
    { x: 310, y: 1120 },
    { x: 620, y: 1700 }, // back across the start/finish line → lap complete
  ],
  gateRadius: 110, // = track half-width: drive the line through it
  startSpeed: 25,
  bestStorageKey: 'nightslide:best-time-circuit',
  laps: 2,
};

/** Docklands — thread the container corridors, out through the east yard. */
const docklands: TimeTrialConfig = {
  gates: [
    { x: 1200, y: 1400 },
    { x: 700, y: 950 },
    { x: 1200, y: 600 },
    { x: 700, y: 250 },
    { x: 1600, y: 480 },
    { x: 1900, y: 850 },
    { x: 2200, y: 1400 },
  ],
  gateRadius: 60,
  startSpeed: 25,
  bestStorageKey: 'nightslide:best-time-docklands',
};

/** Airfield — a flat-out runway sprint through the slalom, loop the far island,
 *  and bring it home down the apron. */
/**
 * Airfield: weave the cone slalom, orbit the far island, return down the aprons.
 *
 * The gates sit in the GAPS between the slalom cones and on the opposite side
 * of each, so the line actually weaves. (They were originally authored on the
 * cones' own coordinates — the cone list uses top-left corners, so three gates
 * ended up buried inside a collider and could never be reached.)
 * Cones run at x = 900 + i·260, alternating y = 800 / 970.
 */
const airfield: TimeTrialConfig = {
  gates: [
    { x: 1045, y: 1010 }, // under cone 1…
    { x: 1305, y: 790 }, // …over cone 2
    { x: 1565, y: 1010 },
    { x: 1825, y: 790 },
    { x: 2085, y: 1010 }, // slalom done, now open it up
    { x: 2780, y: 900 }, // round the far orbit island
    { x: 2200, y: 350 }, // back along the north apron
    { x: 1100, y: 1350 }, // cross to the south apron
    { x: 420, y: 900 }, // home threshold
  ],
  gateRadius: 72,
  startSpeed: 25,
  bestStorageKey: 'nightslide:best-time-airfield',
};

export const TIME_TRIAL_COURSES: Record<string, TimeTrialConfig> = {
  'parking-lot': parkingLot,
  circuit,
  docklands,
  airfield,
};

/** The Time Trial course for an arena (falls back to the parking lot). */
export function timeTrialCourse(arenaId: string): TimeTrialConfig {
  return TIME_TRIAL_COURSES[arenaId] ?? parkingLot;
}
