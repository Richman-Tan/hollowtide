// Reef sharks. Not in the original. Blacktips, a metre and a half long, sculpted the way the turtle and the whale
// are (a distance function meshed with surface nets): model space has x to the shark's right, y up, z the way it
// swims. Each vertex is told whether it is on a fin, how far out along it (the tips are black), and how much of
// it the tail fin's own swing moves; shaders/shark.wgsl bends the rest along the spine by where it is.
//
// Three of them go round the canyons on a circuit charted when the world is made (life/patrol.ts): two together,
// the third alone half a lap behind.
import { capsule, melt, sculpt, smoothstep } from '../body/sculpt';
import type { Camera } from '../camera/camera';
import { patrolAt, STRAY, type Patrol } from './patrol';
import type { TurtleMesh } from './turtle';
import { fin, girthAt } from './whale';

/** From the tip of the snout to the tip of the tail, metres; and where the snout is along z. */
export const SHARK_LENGTH = 1.63;
export const SHARK_NOSE = 0.76;
/** Where the tail fin leaves the stock: what it swings about. */
export const SHARK_STOCK = [0, 0, -0.5] as const;
/** An eye (x mirrored for the other), and where the first of the five gill slits is, and how far apart they are. */
export const SHARK_EYE = [0.074, 0.024, 0.585] as const;
export const SHARK_GILLS = [0.37, 0.03] as const;

/** Its girth along its length: z, then the reach above the middle line, below it, and to each side. */
const GIRTH = [
  [0.76, 0.004, 0.004, 0.004],
  [0.72, 0.03, 0.024, 0.042],
  [0.63, 0.062, 0.046, 0.082],
  [0.5, 0.097, 0.074, 0.104],
  [0.32, 0.124, 0.108, 0.114],
  [0.12, 0.134, 0.122, 0.11],
  [-0.08, 0.122, 0.112, 0.096],
  [-0.26, 0.088, 0.084, 0.07],
  [-0.4, 0.054, 0.052, 0.042],
  [-0.5, 0.032, 0.03, 0.022],
  [-0.56, 0.004, 0.004, 0.004],
] as const;
/**
 * And a nurse shark's, sculpted to the same length (it is drawn half as large again): the head broad and flat,
 * the body low.
 */
const NURSE_GIRTH = [
  [0.76, 0.004, 0.004, 0.004],
  [0.735, 0.022, 0.02, 0.062],
  [0.66, 0.042, 0.034, 0.108],
  [0.52, 0.07, 0.058, 0.13],
  [0.34, 0.098, 0.086, 0.128],
  [0.12, 0.11, 0.098, 0.112],
  [-0.08, 0.1, 0.09, 0.092],
  [-0.26, 0.078, 0.07, 0.066],
  [-0.4, 0.052, 0.046, 0.042],
  [-0.5, 0.034, 0.03, 0.024],
  [-0.56, 0.004, 0.004, 0.004],
] as const;
const girth: number[] = [];

function trunk(table: readonly (readonly number[])[], x: number, y: number, z: number): number {
  girthAt(table, z, girth);
  const h = y > 0 ? girth[1]! : girth[2]!;
  const w = girth[3]!;
  const d = (Math.hypot(x / w, y / h) - 1) * Math.min(w, h);
  const beyond = Math.max(z - table[0]![0]!, table[table.length - 1]![0]! - z, 0);
  return beyond ? Math.hypot(Math.max(d, 0), beyond) : d;
}

/**
 * The fins: from, to, the plane each lies in (what it is square to), its chord and its thickness; whether there
 * is one on each side; and whether it is the tail fin (which swings on its own).
 */
type Fin = readonly [number[], number[], number[], number, number, boolean, boolean];
const FINS: readonly Fin[] = [
  [[0, 0.1, 0.13], [0, 0.335, -0.075], [1, 0, 0], 0.088, 0.013, false, false], // the first dorsal: tall, swept back
  [[0, 0.06, -0.3], [0, 0.125, -0.385], [1, 0, 0], 0.032, 0.011, false, false], // the second
  [[0.075, -0.07, 0.28], [0.38, -0.175, 0.03], [0.32, 1, 0.12], 0.078, 0.013, true, false], // the pectorals
  [[0.03, -0.085, -0.16], [0.105, -0.15, -0.27], [0.5, 1, 0], 0.036, 0.011, true, false], // the pelvics
  [[0, -0.05, -0.33], [0, -0.115, -0.42], [1, 0, 0], 0.03, 0.011, false, false], // the anal fin
  [[0, 0.005, -0.49], [0, 0.275, -0.8], [1, 0, 0], 0.066, 0.012, false, true], // the tail: the long upper lobe
  [[0, -0.005, -0.49], [0, -0.155, -0.635], [1, 0, 0], 0.05, 0.012, false, true], // and the lower
];
/** A nurse shark's: two rounded dorsals of a size, set far back; broad pectorals held flat; a long low tail. */
const NURSE_FINS: readonly Fin[] = [
  [[0, 0.1, -0.14], [0, 0.13, -0.18], [1, 0, 0], 0.09, 0.013, false, false],
  [[0, 0.075, -0.32], [0, 0.1, -0.355], [1, 0, 0], 0.075, 0.012, false, false],
  [[0.09, -0.04, 0.3], [0.33, -0.064, 0.1], [0.12, 1, 0.05], 0.098, 0.013, true, false],
  [[0.03, -0.066, -0.14], [0.13, -0.09, -0.25], [0.25, 1, 0], 0.046, 0.011, true, false],
  [[0, -0.04, -0.36], [0, -0.088, -0.44], [1, 0, 0], 0.034, 0.011, false, false],
  [[0, 0.005, -0.49], [0, 0.092, -0.8], [1, 0, 0], 0.06, 0.012, false, true],
  [[0, -0.005, -0.5], [0, -0.058, -0.6], [1, 0, 0], 0.034, 0.012, false, true],
];
const finAt = (fins: readonly Fin[], i: number, x: number, y: number, z: number) => {
  const [a, b, flat, chord, thick, both] = fins[i]!;
  return fin(both ? Math.abs(x) : x, y, z, a, b, flat, chord, thick);
};

/** A nurse shark's barbels: one under each nostril, at the front of its snout (x mirrored for the other). */
const BARBEL = [
  [0.03, -0.014, 0.74],
  [0.034, -0.038, 0.75],
] as const;

/** A reef shark, or (with `nurse`) a nurse shark. */
export function buildShark(nurse = false): TurtleMesh {
  const [table, fins] = nurse ? [NURSE_GIRTH, NURSE_FINS] : [GIRTH, FINS];
  const mesh = sculpt({
    distance(x, y, z) {
      let d = trunk(table, x, y, z);
      for (let i = 0; i < fins.length; i++) d = melt(d, finAt(fins, i, x, y, z), 0.022);
      return nurse ? melt(d, capsule(Math.abs(x), y, z, BARBEL[0], BARBEL[1], 0.007, 0.0045), 0.005) : d;
    },
    describe(x, y, z, out) {
      out[0] = out[1] = out[2] = out[3] = 0;
      let [nearest, least] = [-1, trunk(table, x, y, z)];
      for (let i = 0; i < fins.length; i++) {
        const d = finAt(fins, i, x, y, z);
        if (d < least) [nearest, least] = [i, d];
      }
      if (nearest < 0) return;
      const [a, b, , , , both, tail] = fins[nearest]!;
      // how far out along the fin, from where it leaves the body to its tip
      const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const out1 = ((both ? Math.abs(x) : x) - a[0]!) * ux + (y - a[1]!) * uy + (z - a[2]!) * uz;
      out[0] = tail ? 2 : 1;
      out[1] = Math.round(255 * Math.max(0, Math.min(1, out1 / (ux * ux + uy * uy + uz * uz))));
      if (tail) out[2] = smoothstep(SHARK_STOCK[2] + 0.02, SHARK_STOCK[2] - 0.1, z);
    },
    // (a fin reaches a little past the point it is drawn to: the box has room for that)
    min: nurse ? [-0.46, -0.2, -0.92] : [-0.48, -0.26, -0.92],
    max: nurse ? [0.46, 0.28, 0.8] : [0.48, 0.44, 0.8],
    voxel: 0.0105,
  });
  return { vertices: new Uint8Array(mesh.vertices), indices: mesh.indices };
}

// ---------------------------------------------------------------- how they go round

/** Floats a shark as the shader has it: place and size; heading and roll; the tail's beat, how the body is bent into a turn, how hard it swims, a number of its own. */
export const SHARK_FLOATS = 12;
export const SHARKS = 3;
/** How much larger than sculpted the largest is (a big blacktip is nearly two metres); the others are smaller. */
export const SHARK_SIZE = 1.25;
/** Metres a second at an easy pace, and strokes of the tail for each metre gone (a faster shark beats faster). */
export const SHARK_SPEED = 1.35;
const BEATS = 0.72;
/** How near the swimmer one takes notice, metres; how far it then keeps to one side, and how much faster it goes. */
export const NOTICE = 6.5;
const VEER = 1.3;
const HASTE = 2.4;

/** What a shark remembers from one frame to the next: the metres it has made up in hurrying past, and how far it has veered (to a side, and up). */
export interface Shoal {
  readonly hurried: number[];
  readonly veered: number[];
  /** where each was last: x, y, z, then the way it was heading */
  readonly where: number[][];
}
export const createShoal = (): Shoal => ({
  hurried: [0, 0, 0],
  veered: [0, 0, 0, 0, 0, 0],
  where: [0, 1, 2].map(() => [0, 0, 0, 0, 0, 1]),
});

/** Now and then one puts on a burst: this many metres gained over this many seconds, and lost again by and by. */
const BURST = 7;
const BURST_SECONDS = 3.2;
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * How far round the circuit shark `i` has gone by `time` (leaving out what it has hurried), and how fast it is
 * going. Two travel together, one behind the other; the third is half a lap away.
 */
export function gone(i: number, time: number, lap: number, out: number[]): number[] {
  // (the pair burst together; what a burst gains is given back slowly, so that none gets ahead for good)
  const period = i === 2 ? 71 : 53;
  const turn = (time + (i === 2 ? 31 : 0)) / period;
  const within = (turn - Math.floor(turn)) * period;
  const burst = Math.min(1, within / BURST_SECONDS);
  const back = Math.max(0, (within - BURST_SECONDS) / (period - BURST_SECONDS));
  // (the pair: the second falls back from the first and closes up again, never abreast where the way is narrow)
  const drift = i === 1 ? 2.6 * Math.sin(time * 0.043) - 4 : 0;
  out[0] = (i === 2 ? lap / 2 : 0) + SHARK_SPEED * time + BURST * (smooth(burst) - smooth(back)) + drift;
  out[1] =
    SHARK_SPEED +
    (burst < 1
      ? (BURST * 6 * burst * (1 - burst)) / BURST_SECONDS
      : (-BURST * 6 * back * (1 - back)) / (period - BURST_SECONDS)) +
    (i === 1 ? 2.6 * 0.043 * Math.cos(time * 0.043) : 0);
  return out;
}

const place = [0, 0, 0];
const heading = [0, 0, 1];
const ahead = [0, 0, 0];
const turned = [0, 0, 1];
const pace = [0, 0];

/**
 * Where the three are at scene time `time`: fills `out` (SHARKS times SHARK_FLOATS) for the shader and
 * `shoal.where` for the page. Each weaves across its lane, rises and sinks a little, leans into the turns of the
 * circuit; and within a few metres of the swimmer it veers to the far side and hurries by (`dt` is how long it
 * has been since the last frame: 0 holds what they remember as it is).
 */
export function sharksAt(
  patrol: Patrol,
  time: number,
  dt: number,
  camera: Camera,
  shoal: Shoal,
  out: Float32Array,
): void {
  for (let i = 0; i < SHARKS; i++) {
    gone(i, time, patrol.length, pace);
    const metres = pace[0]! + shoal.hurried[i]!;
    const room = patrolAt(patrol, metres, place, heading);
    const [tx, ty, tz] = heading as [number, number, number];
    const sl = Math.hypot(tx, tz) || 1;
    const [sx, sz] = [-tz / sl, tx / sl]; // its right side, level
    // ---- the swimmer: how near, and on which side
    const was = shoal.where[i]!;
    const [dx, dy, dz] = [was[0]! - camera.x, was[1]! - camera.y, was[2]! - camera.z];
    const d = Math.hypot(dx, dy, dz);
    const near = dt > 0 && d < NOTICE ? 1 - d / NOTICE : 0;
    const ease = Math.min(1, dt * 2.5);
    const side = dx * sx + dz * sz >= 0 ? 1 : -1;
    shoal.veered[i * 2] = shoal.veered[i * 2]! + (side * VEER * near - shoal.veered[i * 2]!) * ease;
    shoal.veered[i * 2 + 1] =
      shoal.veered[i * 2 + 1]! + ((dy >= 0 ? 0.6 : -0.4) * near - shoal.veered[i * 2 + 1]!) * ease;
    const haste = HASTE * near;
    shoal.hurried[i] = shoal.hurried[i]! + haste * dt;
    const speed = pace[1]! + haste;
    // ---- its lane: a weave to either side, a slow rise and fall, and what the swimmer has made of it
    const lane = (i === 0 ? 0.55 : i === 1 ? -0.55 : 0) + (i === 2 ? 0.7 : 0.35) * Math.sin(time * 0.37 + i * 2.1);
    const sway = (i === 2 ? 0.7 : 0.35) * 0.37 * Math.cos(time * 0.37 + i * 2.1);
    const across = Math.max(-room, Math.min(room, Math.max(-STRAY, Math.min(STRAY, lane + shoal.veered[i * 2]!))));
    const up = (i - 1) * 0.3 + 0.3 * Math.sin(time * 0.23 + i * 1.3) + shoal.veered[i * 2 + 1]!;
    const [x, y, z] = [place[0]! + sx * across, place[1]! + up, place[2]! + sz * across];
    // the way it heads: along the circuit, turned a little the way its weave is taking it
    let [hx, hy, hz] = [
      tx + (sx * sway) / speed,
      ty + (0.3 * 0.23 * Math.cos(time * 0.23 + i * 1.3)) / speed,
      tz + (sz * sway) / speed,
    ];
    const hl = Math.hypot(hx, hy, hz) || 1;
    [hx, hy, hz] = [hx / hl, hy / hl, hz / hl];
    // how the circuit turns over the next two metres: it bends its body into the turn, and leans into it
    patrolAt(patrol, metres + 2, ahead, turned);
    // (positive towards the side the shader calls x: the ends of the body are carried that way)
    const turn = Math.max(-1, Math.min(1, (tz * turned[0]! - tx * turned[2]!) * 2.2));
    const effort = Math.max(0.8, Math.min(1.6, 0.9 + 0.45 * (speed / SHARK_SPEED - 1)));
    const beat = ((BEATS * metres * Math.PI * 2) % (Math.PI * 2)) + i;
    out.set(
      [x, y, z, SHARK_SIZE - i * 0.09, hx, hy, hz, -turn * 0.45, beat, turn, effort, i / SHARKS],
      i * SHARK_FLOATS,
    );
    [was[0], was[1], was[2], was[3], was[4], was[5]] = [x, y, z, hx, hy, hz];
  }
}
