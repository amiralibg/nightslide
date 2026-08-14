import type { Milestone } from './unlocks';

/**
 * Arena layouts. An arena is pure data — bounds, spawn, and a list of solid
 * rectangles (props/obstacles) the collision system resolves against. The
 * perimeter walls are implied by the bounds. Keeping arenas declarative means a
 * new layout is just another entry here; the Arena/CollisionSystem code is
 * generic, so all maps work with every car and every mode.
 */

export interface SolidRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Visual treatment for the prop. `wall` = plain concrete block (track infield,
   *  parking bumpers); `barrier` = hazard-chevron block; `pillar` = stacked tires. */
  kind: 'pillar' | 'barrier' | 'wall';
  /** Optional prop sprite texture key (e.g. 'prop-tires', 'prop-parked-1'). When
   *  set, it's drawn at the collider instead of the procedural `kind` art. */
  sprite?: string;
  /** Sprite display scale relative to the collider footprint (default 1). */
  spriteScale?: number;
  /** Sprite rotation in degrees (top-down; 0/180 keep aspect; ±90 swaps it —
   *  the Arena renderer compensates). */
  rot?: number;
}

/** A painted line on the floor (parking stalls, lane markings). Non-colliding. */
export interface FloorLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Non-colliding trackside furniture (visual only — the world dressing that
 *  makes a circuit read like a place: stands, trees, brake boards). */
export interface Decor {
  kind: 'tree' | 'grandstand' | 'board' | 'pitwall';
  x: number;
  y: number;
  w?: number;
  h?: number;
  /** Board text (e.g. "100" brake marker). */
  label?: string;
}

/** A closed racing circuit: control points of the centerline (smoothed into a
 *  flowing ribbon at runtime) + the track width. Drivable surface is the ribbon;
 *  off it is grass (grip loss), not a wall. */
export interface TrackSpec {
  centerline: { x: number; y: number }[];
  width: number;
}

export interface ArenaConfig {
  id: string;
  name: string;
  /** One-line character blurb for the map picker. */
  blurb: string;
  /** Playfield size in world px. */
  width: number;
  height: number;
  /** Car spawn pose. */
  spawn: { x: number; y: number; heading: number };
  /** Thickness of the perimeter wall band (visual + collision inset). */
  wallThickness: number;
  /** Draw the red/white racing curb along the perimeter (default true). */
  curbs?: boolean;
  /** Ground surface under the whole world (default 'asphalt'). */
  floor?: 'asphalt' | 'grass';
  /** A closed circuit ribbon. When set, the floor is grass and the drivable
   *  asphalt follows this centerline; off-track loses grip. */
  track?: TrackSpec;
  /** Painted floor markings (e.g. parking stalls), drawn above the tarmac. */
  lines?: FloorLine[];
  /** Non-colliding trackside furniture (trees, stands, boards). */
  decor?: Decor[];
  /** Mode ids this map offers (only the modes that make sense for it). */
  modes: string[];
  /** Skill milestone that unlocks the map (absent = free). See src/progress. */
  unlock?: Milestone;
  /** Release flag gating the map (see flags.ts). Unset = released. */
  flag?: string;
  /** Interior solid obstacles to drift around / off. */
  props: SolidRect[];
}

/** Painted practice markings for the Playground: two skidpad circles plus a
 *  dashed cross, giving the eyes references to orbit against with nothing to hit. */
function buildPlaygroundLines(): FloorLine[] {
  const cx = 1100;
  const cy = 750;
  const lines: FloorLine[] = [];
  const circle = (r: number, segs: number) => {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      lines.push({
        x1: cx + Math.cos(a0) * r,
        y1: cy + Math.sin(a0) * r,
        x2: cx + Math.cos(a1) * r,
        y2: cy + Math.sin(a1) * r,
      });
    }
  };
  const dash = (x1: number, y1: number, x2: number, y2: number, dashLen: number, gapLen: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    for (let d = 0; d < len; d += dashLen + gapLen) {
      const e = Math.min(len, d + dashLen);
      lines.push({ x1: x1 + ux * d, y1: y1 + uy * d, x2: x1 + ux * e, y2: y1 + uy * e });
    }
  };
  circle(430, 64);
  circle(210, 44);
  dash(240, cy, 1960, cy, 90, 60);
  dash(cx, 220, cx, 1280, 90, 60);
  return lines;
}

/** The practice lot: a huge, completely empty surface — no props, nothing to
 *  hit — so new players can learn the slide (and veterans can warm up) before
 *  taking on the obstacle maps. Only the Playground (free drive) mode runs here. */
const playground: ArenaConfig = {
  id: 'playground',
  name: 'Playground',
  blurb: 'Empty lot. Nothing to hit. Just slide.',
  width: 2200,
  height: 1500,
  spawn: { x: 1100, y: 1260, heading: -Math.PI / 2 },
  wallThickness: 24,
  curbs: true,
  modes: ['playground'],
  lines: buildPlaygroundLines(),
  props: [],
};

/** An open lot built for chaining slides: a figure-eight core, a diamond of
 *  transition pillars, and clipping cones — room to breathe, lines to link. */
const driftArena: ArenaConfig = {
  id: 'drift-arena',
  name: 'Drift Arena',
  blurb: 'Open lot. Room to chain.',
  width: 1800,
  height: 1200,
  spawn: { x: 780, y: 880, heading: -Math.PI / 2 }, // facing "up" the lot, offset left so the cone ahead isn't blocking the launch
  wallThickness: 24,
  curbs: true,
  modes: ['scoring', 'gymkhana', 'survival'],
  props: [
    // central figure-eight tire stacks
    { x: 660, y: 558, w: 76, h: 76, kind: 'pillar', sprite: 'prop-tires' },
    { x: 1064, y: 558, w: 76, h: 76, kind: 'pillar', sprite: 'prop-tires' },
    // outer transition pillars — turn the figure-eight into a diamond of lines
    { x: 862, y: 260, w: 64, h: 64, kind: 'pillar', sprite: 'prop-tires-white' },
    { x: 862, y: 876, w: 64, h: 64, kind: 'pillar', sprite: 'prop-tires-white' },
    // sweeping race barriers near the ends
    { x: 360, y: 300, w: 210, h: 62, kind: 'barrier', sprite: 'prop-barrier' },
    { x: 1230, y: 838, w: 210, h: 62, kind: 'barrier', sprite: 'prop-barrier' },
    // clipping cones for read / apex markers
    { x: 560, y: 780, w: 30, h: 30, kind: 'barrier', sprite: 'prop-cone' },
    { x: 1210, y: 390, w: 30, h: 30, kind: 'barrier', sprite: 'prop-cone' },
    { x: 320, y: 940, w: 34, h: 34, kind: 'barrier', sprite: 'prop-barrel' },
    { x: 1450, y: 230, w: 34, h: 34, kind: 'barrier', sprite: 'prop-barrel' },
  ],
};

/** Rows of ACTUAL parked cars (sized like the player car), in painted stalls with
 *  wide lanes to thread between — technical, tight, lots of apexes. Some stalls are
 *  left empty for realism and drift gaps. */
function buildParkingLot(): { props: SolidRect[]; lines: FloorLine[] } {
  const props: SolidRect[] = [];
  const lines: FloorLine[] = [];
  const carW = 28; // ≈ player car footprint
  const carH = 50;
  const stall = 56; // painted stall width
  const x0 = 320;
  const x1 = 1680;
  let n = 0;
  // 3 rows; lanes between them (≈y 520 / 880) + top/bottom stay clear for the
  // gate courses. Stalls are mostly EMPTY (park ~1 in 3) so the lot is drivable.
  for (const ry of [320, 680, 1040]) {
    const top = ry - 8;
    const bot = ry + carH + 8;
    // back line (closed end of the stalls) + vertical dividers
    lines.push({ x1: x0, y1: top, x2: x1, y2: top });
    let i = 0;
    for (let sx = x0; sx <= x1 + 0.5; sx += stall) {
      lines.push({ x1: sx, y1: top, x2: sx, y2: bot });
      i++;
    }
    i = 0;
    for (let sx = x0; sx + stall <= x1 + 0.5; sx += stall) {
      if (i % 3 === 0) {
        const cx = sx + stall / 2;
        props.push({ x: cx - carW / 2, y: ry, w: carW, h: carH, kind: 'wall', sprite: `prop-parked-${(n % 5) + 1}` });
        n++;
      }
      i++;
    }
  }
  // loose track furniture near the lane mouths
  for (const [x, y, s] of [
    [250, 560, 'prop-cone'],
    [1720, 560, 'prop-cone'],
    [250, 920, 'prop-barrel'],
    [1720, 920, 'prop-barrel'],
  ] as const) {
    props.push({ x, y, w: 30, h: 30, kind: 'barrier', sprite: s });
  }
  return { props, lines };
}
const parkingLayout = buildParkingLot();
const parkingLot: ArenaConfig = {
  id: 'parking-lot',
  name: 'Parking Lot',
  blurb: 'Tight bays. Technical apexes.',
  width: 2000,
  height: 1400,
  spawn: { x: 1000, y: 1250, heading: -Math.PI / 2 },
  wallThickness: 26,
  curbs: false,
  modes: ['scoring', 'gymkhana', 'timetrial'],
  // first map unlock — should fall out of a couple of early 120s sessions
  unlock: { kind: 'score', amount: 12_000 },
  lines: parkingLayout.lines,
  props: parkingLayout.props,
};

/** A proper drift GP circuit with a rhythm: a long pit straight, one monster
 *  180° sweeper you can hold a full-angle drift through, a flowing esses
 *  complex across the top, and a tightening double-apex final corner that
 *  spits you back onto the straight. Run wide and the grass takes your grip. */
const circuit: ArenaConfig = {
  id: 'circuit',
  name: 'Grand Prix',
  blurb: 'Sweeper, esses, double apex. Hold the angle.',
  width: 3000,
  height: 2000,
  spawn: { x: 850, y: 1700, heading: 0 }, // on the main straight, facing right
  wallThickness: 28,
  curbs: false,
  floor: 'grass',
  modes: ['timetrial', 'scoring', 'survival'],
  unlock: { kind: 'combo', x: 5 },
  track: {
    // every turn radius stays wider than the half-width so the ribbon (and its
    // kerbs) never fold in on itself.
    width: 220,
    centerline: [
      { x: 620, y: 1700 }, // ── main straight (left→right)
      { x: 1350, y: 1720 },
      { x: 2050, y: 1690 },
      { x: 2480, y: 1560 }, // T1 — the monster sweeper, 180° up the right side
      { x: 2720, y: 1280 },
      { x: 2760, y: 940 },
      { x: 2600, y: 660 },
      { x: 2340, y: 510 }, // over the crest
      { x: 2040, y: 470 }, // ── the esses: left-right-left rhythm section
      { x: 1760, y: 620 },
      { x: 1480, y: 440 },
      { x: 1200, y: 590 },
      { x: 920, y: 440 }, // last flick, opens onto the top-left
      { x: 620, y: 430 },
      { x: 400, y: 560 }, // top-left hook
      { x: 300, y: 820 }, // down the left wall
      { x: 310, y: 1120 },
      { x: 420, y: 1380 }, // double-apex final corner…
      { x: 500, y: 1560 }, // …tightens, then releases onto the straight
    ],
  },
  props: [
    // tire walls just off the fastest exits (the only hard hits out here)
    { x: 2895, y: 920, w: 64, h: 64, kind: 'pillar', sprite: 'prop-tires-white' },
    { x: 2700, y: 460, w: 64, h: 64, kind: 'pillar', sprite: 'prop-tires-white' },
    { x: 150, y: 790, w: 64, h: 64, kind: 'pillar', sprite: 'prop-tires-white' },
    { x: 230, y: 1500, w: 64, h: 64, kind: 'pillar', sprite: 'prop-tires-white' },
    // clipping cones on the esses + final-corner apexes (drift zone markers)
    { x: 1746, y: 716, w: 28, h: 28, kind: 'barrier', sprite: 'prop-cone' },
    { x: 1466, y: 344, w: 28, h: 28, kind: 'barrier', sprite: 'prop-cone' },
    { x: 522, y: 1400, w: 28, h: 28, kind: 'barrier', sprite: 'prop-cone' },
  ],
  decor: [
    // grandstands facing the main straight + T1 entry
    { kind: 'grandstand', x: 750, y: 1870, w: 560, h: 84 },
    { kind: 'grandstand', x: 1500, y: 1870, w: 560, h: 84 },
    { kind: 'grandstand', x: 2560, y: 1750, w: 340, h: 76 },
    // pit wall inside the straight
    { kind: 'pitwall', x: 700, y: 1544, w: 820, h: 14 },
    // brake-marker boards into T1
    { kind: 'board', x: 2210, y: 1810, label: '150' },
    { kind: 'board', x: 2360, y: 1770, label: '100' },
    { kind: 'board', x: 2490, y: 1700, label: '50' },
    // tree lines — infield + around the far side
    ...[
      [1050, 1000], [1180, 940], [1330, 1010], [1490, 950], [1660, 1020], [1850, 960], [2010, 1050],
      [700, 200], [880, 170], [1560, 180], [2120, 180], [2480, 200],
      [90, 400], [80, 1650], [170, 1780], [2930, 1450], [2940, 620], [420, 120],
    ].map(([x, y]) => ({ kind: 'tree' as const, x: x!, y: y! })),
  ],
};

/** Shipping-container port: long steel corridors that force an S-weave, plus
 *  scattered single containers as clipping walls. Tight, committed, industrial. */
const docklands: ArenaConfig = {
  id: 'docklands',
  name: 'Docklands',
  blurb: 'Container canyons. Commit to the gap.',
  width: 2400,
  height: 1600,
  spawn: { x: 320, y: 1400, heading: 0 },
  wallThickness: 26,
  curbs: false,
  modes: ['scoring', 'gymkhana', 'timetrial'],
  // rescaled for the 120s session (see the balance note in unlocks.ts)
  unlock: { kind: 'score', amount: 70_000 },
  flag: 'docklands',
  props: [
    // container walls — three staggered rows forming the S-weave
    { x: 500, y: 400, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-1' },
    { x: 650, y: 400, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-2' },
    { x: 800, y: 400, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-3' },
    { x: 1050, y: 760, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-2' },
    { x: 1200, y: 760, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-1' },
    { x: 1350, y: 760, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-3' },
    { x: 500, y: 1120, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-3' },
    { x: 650, y: 1120, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-1' },
    { x: 800, y: 1120, w: 150, h: 56, kind: 'wall', sprite: 'prop-container-2' },
    // lone containers, stood on end — clipping walls in the open east yard
    { x: 1750, y: 300, w: 56, h: 150, kind: 'wall', sprite: 'prop-container-1', rot: 90 },
    { x: 2000, y: 640, w: 56, h: 150, kind: 'wall', sprite: 'prop-container-2', rot: 90 },
    { x: 1750, y: 1000, w: 56, h: 150, kind: 'wall', sprite: 'prop-container-3', rot: 90 },
    // dock furniture
    { x: 1450, y: 260, w: 66, h: 66, kind: 'pillar', sprite: 'prop-tires' },
    { x: 1500, y: 1250, w: 66, h: 66, kind: 'pillar', sprite: 'prop-tires' },
    { x: 2150, y: 1300, w: 34, h: 34, kind: 'barrier', sprite: 'prop-barrel' },
    { x: 300, y: 760, w: 30, h: 30, kind: 'barrier', sprite: 'prop-cone' },
    { x: 2100, y: 200, w: 34, h: 34, kind: 'barrier', sprite: 'prop-barrel' },
  ],
};

/** A decommissioned runway: huge, fast and empty, with painted runway markings,
 *  a cone slalom down the centreline and islands to orbit at each end. */
function buildAirfield(): { props: SolidRect[]; lines: FloorLine[] } {
  const props: SolidRect[] = [];
  const lines: FloorLine[] = [];
  // runway edge lines + dashed centreline (painted, non-colliding)
  lines.push({ x1: 260, y1: 660, x2: 2940, y2: 660 });
  lines.push({ x1: 260, y1: 1140, x2: 2940, y2: 1140 });
  for (let x = 340; x < 2860; x += 150) lines.push({ x1: x, y1: 900, x2: x + 80, y2: 900 });
  // threshold bars (piano keys) at both ends
  for (let y = 700; y <= 1100; y += 50) {
    lines.push({ x1: 300, y1: y, x2: 420, y2: y });
    lines.push({ x1: 2780, y1: y, x2: 2900, y2: y });
  }
  // slalom cones down the runway
  for (let i = 0; i < 6; i++) {
    props.push({ x: 900 + i * 260, y: i % 2 === 0 ? 800 : 970, w: 30, h: 30, kind: 'barrier', sprite: 'prop-cone' });
  }
  // orbit islands at each end + apron furniture off-runway
  props.push({ x: 560, y: 866, w: 70, h: 70, kind: 'pillar', sprite: 'prop-tires-white' });
  props.push({ x: 2570, y: 866, w: 70, h: 70, kind: 'pillar', sprite: 'prop-tires-white' });
  props.push({ x: 1350, y: 300, w: 210, h: 62, kind: 'barrier', sprite: 'prop-barrier' });
  props.push({ x: 1640, y: 1440, w: 210, h: 62, kind: 'barrier', sprite: 'prop-barrier' });
  props.push({ x: 700, y: 1350, w: 34, h: 34, kind: 'barrier', sprite: 'prop-barrel' });
  props.push({ x: 2450, y: 380, w: 34, h: 34, kind: 'barrier', sprite: 'prop-barrel' });
  return { props, lines };
}
const airfieldLayout = buildAirfield();
const airfield: ArenaConfig = {
  id: 'airfield',
  name: 'Airfield',
  blurb: 'A whole runway. Fourth-gear entries.',
  width: 3200,
  height: 1800,
  // offset south of the runway centreline: the old (500,900) put the nose 45px
  // from the near orbit island and pointed straight at it, which is no way to
  // start a map whose whole pitch is fourth-gear entries
  spawn: { x: 400, y: 1010, heading: 0 },
  wallThickness: 28,
  curbs: false,
  modes: ['scoring', 'timetrial', 'survival'],
  unlock: { kind: 'runs', count: 25 },
  flag: 'airfield',
  lines: airfieldLayout.lines,
  props: airfieldLayout.props,
};

export const ARENAS = {
  playground: playground,
  'drift-arena': driftArena,
  'parking-lot': parkingLot,
  circuit: circuit,
  docklands: docklands,
  airfield: airfield,
} as const;
export type ArenaId = keyof typeof ARENAS;
export const DEFAULT_ARENA: ArenaId = 'drift-arena';

export const ARENA_LIST: ArenaConfig[] = Object.values(ARENAS);

export function arenaById(id: string): ArenaConfig {
  return (ARENAS as Record<string, ArenaConfig>)[id] ?? ARENAS[DEFAULT_ARENA];
}
