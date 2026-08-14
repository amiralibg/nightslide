import type { PhysicsConfig } from './physics';
import type { Milestone } from './unlocks';

/**
 * Car roster — each model is data: a silhouette + colours (for the procedurally
 * drawn art in game/CarArt.ts) AND a `handling` profile that overrides the base
 * `drift` preset so each car FEELS distinct, not just looks distinct. The scene
 * applies these on top of the default preset when a car is selected.
 *
 * EVERY car is a drift car — provokable, slidy, counter-steerable. What varies
 * is the CHARACTER of the slide: where it initiates, how big the angle gets,
 * how fast it transitions, how much speed it carries. Locked cars are gated by
 * skill milestones (see unlocks.ts), and only where the feel is genuinely
 * different — no fake achievements.
 */
export type CarShape = 'sport' | 'super' | 'muscle' | 'compact';

export interface CarModel {
  id: string;
  name: string;
  shape: CarShape;
  /** One-line character blurb for the garage. */
  blurb: string;
  /** Main body colour (0xRRGGBB) — realistic automotive paint. */
  body: number;
  /** Livery / accent (stripes, tail lights). */
  accent: number;
  /** Window glass tint. */
  glass: number;
  /** Physics overrides applied over the base drift preset (per-car feel). */
  handling: Partial<PhysicsConfig>;
  /**
   * Optional path to a top-down sprite (under /assets/cars/, nose +x, flat-lit).
   * If present and it loads, it replaces the procedural art for this car;
   * otherwise CarArt.ts draws it.
   */
  spriteAsset?: string;
  /** Skill milestone that unlocks the car (absent = free from the start). */
  unlock?: Milestone;
}

export const CARS: CarModel[] = [
  {
    id: 'viper',
    name: 'Nightviper',
    shape: 'sport',
    blurb: 'The baseline — balanced, honest drift feel',
    body: 0xd22d2d, // racing red
    accent: 0xeef0f2, // white stripe
    glass: 0x0e1418,
    spriteAsset: 'assets/cars/viper.svg',
    handling: {}, // the baseline drift feel
  },
  {
    id: 'pip',
    name: 'Pip',
    shape: 'compact',
    blurb: 'Featherweight — flicks in, snaps transitions',
    body: 0xe8b007, // sunflower
    accent: 0x222831, // black trim
    glass: 0x141414,
    spriteAsset: 'assets/cars/pip.svg',
    handling: {
      // hairpin specialist: rotates instantly, easy to throw, easy to catch
      mass: 0.82,
      topSpeed: 490,
      enginePower: 790,
      yawInertia: 0.85,
      steerRate: 7.5,
      maxSteer: 0.66,
      rearGripMax: 800,
      throttleSteerHold: 0.5,
      handbrakeGripMult: 0.24,
      driftAssist: 0.8,
      maxAngularVelocity: 6.0,
    },
  },
  {
    id: 'bolt',
    name: 'Voltbolt',
    shape: 'super',
    blurb: 'Speed drifter — huge fourth-gear angles',
    body: 0x2057c9, // electric blue
    accent: 0xc8d4e0, // silver
    glass: 0x0b1018,
    spriteAsset: 'assets/cars/bolt.svg',
    unlock: { kind: 'score', amount: 40_000 },
    handling: {
      // long, fast arcs: needs commitment to break loose, then holds a big
      // stable drift at speed — front bites hard for counter-steer authority
      topSpeed: 640,
      enginePower: 980,
      frontGripMax: 1460,
      rearGripMax: 920,
      tireShape: 1.62,
      handbrakeGripMult: 0.3,
      throttleSteerHold: 0.46,
      yawInertia: 1.32,
      steerSpeedReduction: 0.55,
      driftAssist: 0.72,
      maxAngularVelocity: 4.6,
    },
  },
  {
    id: 'brute',
    name: 'Brute',
    shape: 'muscle',
    blurb: 'Drift spec — loose, tail-happy, all smoke',
    body: 0x3b4250, // gunmetal graphite
    accent: 0xff7a1a, // orange drift livery
    glass: 0x10151b,
    spriteAsset: 'assets/cars/brute.svg',
    unlock: { kind: 'combo', x: 8 },
    handling: {
      // THE drift car — this exact profile is the user-approved perfect drift feel.
      mass: 1.35,
      enginePower: 1020,
      brakeStrength: 1100,
      topSpeed: 545,
      rearGripMax: 760,
      yawInertia: 1.45,
      throttleSteerHold: 0.55,
      handbrakeGripMult: 0.28,
      maxAngularVelocity: 4.7,
    },
  },
  {
    id: 'kaze',
    name: 'Kaze',
    shape: 'super',
    blurb: 'Angle machine — maximum slide, minimum grip',
    body: 0xe8e4dc, // pearl white
    accent: 0xd946a8, // magenta livery
    glass: 0x0c1116,
    spriteAsset: 'assets/cars/kaze.svg',
    // 150k was set against endless runs; it sits above the realistic ceiling of
    // a 120s session (see the balance note in unlocks.ts)
    unlock: { kind: 'score', amount: 100_000 },
    handling: {
      // competition drift build: the rear barely grips, the front always
      // bites — lives sideways at angles the others can't reach
      enginePower: 990,
      topSpeed: 575,
      frontGripMax: 1420,
      rearGripMax: 720,
      tireShape: 1.7,
      tireStiffnessRear: 6.8,
      throttleSteerHold: 0.6,
      handbrakeGripMult: 0.22,
      minRearGrip: 0.32,
      yawInertia: 1.2,
      yawDamp: 4.0,
      driftAssist: 0.78,
      maxAngularVelocity: 5.4,
    },
  },
];

export const DEFAULT_CAR = 'viper';

export function carById(id: string): CarModel {
  return CARS.find((c) => c.id === id) ?? CARS[0]!;
}

/** Phaser texture key for a model's drawn sprite. */
export function carTextureKey(id: string): string {
  return `car-${id}`;
}
