// Nurse sharks, asleep. Not in the original. Four of them lie in a pile on the sand in a sheltered place, as
// nurse sharks do by day: against a wall or under an overhang, where the floor is level and nothing grows or
// lies in the way. The place is found where the world is made (world/generate.ts). They are not statues: their
// gills work and their tails sway; and when a swimmer comes close the one on top stirs.
//
// They are sculpted and drawn as the reef sharks are (life/shark.ts, shaders/shark.wgsl), from other numbers.
import type { Camera } from '../camera/camera';
import { rockDistance, type CollisionField } from '../world/collision';
import type { WorldData } from '../world/data';
import { floorAt, type Patrol } from './patrol';
import { SHARK_FLOATS } from './shark';
import { groundUnder } from './silt';
import { kelpNear, kelpSquares } from './turtle';

export const NURSES = 4;
/** How much larger than sculpted the largest is: about two and a quarter metres. */
const SIZE = 1.4;

export interface Rest {
  /**
   * the middle of the pile, on the sand (x, y, z); the way it faces, radians, 0 along x; and how sheltered the
   * place is: 3 for rock overhead, and 1 for each of the eight ways round it that there is a wall within a few metres
   */
  readonly at: readonly number[];
  /** each sleeper: where it lies (x, y, z) and its size; the way it points, how it is curled, a number of its own, how its head is raised (the sand is not level) */
  readonly lie: Float32Array;
}

/**
 * The places a pile is looked for near, in order: x, z. The first that has a place for one has it. (They were
 * chosen by eye on the seabed as it is: hollows of sand in the sun with rock close by. What grows and lies there
 * differs from one world to another, which is what the others are for.)
 */
export const HAUNTS: readonly (readonly [number, number])[] = [
  [-12, 16.5], // the west side of the main canyon, across from where the swimmer wakes
  [2.5, 57], // before the grotto, where the tour ends
  [27, 43.5], // east of the hall
  [52.5, 30], // towards the wreck
  [-45, 55.5], // by the second arch
];
/** How far from a haunt a place is looked for, metres. */
const ROAM = 6;

/** How each lies in the pile: ahead of its middle and to the right, turned, its size, its curl, and how far it is raised (on the others). */
const LIE = [
  [0.5, -0.27, -0.12, 1, 0.3, 0],
  [0.4, 0.27, 0.1, 0.93, -0.38, 0],
  [-0.62, 0.12, 0.62, 0.86, 0.5, 0],
  [0.22, 0, 0.14, 0.8, -0.22, 0.11],
] as const;
/**
 * How far from its middle the pile reaches: its bed. What grows there is pressed flat, and the small things
 * scattered there (smaller than CLEARED) are not drawn (shaders/leaf.wgsl, shaders/solid.wgsl).
 */
export const BED = 2;
export const CLEARED = 0.6;

/**
 * What stands on this seabed that a pile cannot lie on or against: the place and the reach of every rock,
 * sponge and coral too large to be cleared away (x, y, z, reach), and the wreck and the stone tail.
 */
export function standing(world: Pick<WorldData, 'solids' | 'chunks' | 'props'>): Float32Array {
  const out: number[] = [];
  const take = (all: Float32Array, from: number, count: number, reach = 0) => {
    for (let i = from * 12; i < (from + count) * 12; i += 12)
      if (reach || all[i + 3]! >= CLEARED) out.push(all[i]!, all[i + 1]!, all[i + 2]!, reach || all[i + 3]!);
  };
  // (meshes 10 and 11 are the stone tail and the wreck, which are far larger than their scale says)
  world.solids.ranges.forEach(([first, count], mesh) =>
    take(world.solids.instances, first, count, mesh === 10 ? 4 : mesh === 11 ? 11 : 0),
  );
  for (const set of [...world.chunks.slice(0, 6), ...world.props]) take(set.instances, 0, set.instances.length / 12);
  return new Float32Array(out);
}

const AROUND = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);

/**
 * Where a pile can lie in this world: near one of the haunts, on level ground with water over it, sheltered
 * (rock over it, or beside it on several sides), with no kelp within reach, none of the `things` that stand on
 * the seabed in the way (see standing), and off the reef sharks' circuit. Null if there is no such place.
 */
export function findRest(
  field: CollisionField,
  kelp: Float32Array,
  things: ArrayLike<number>,
  patrol: Patrol | null,
  haunts = HAUNTS,
): Rest | null {
  const squares = kelpSquares(kelp);
  const ground = (x: number, z: number) => {
    const floor = floorAt(field, x, z);
    return floor === floor ? groundUnder(field, x, floor + 1.5, z, 3) : null;
  };
  /** How well sheltered a place is (the more the better), or -1 if a pile cannot lie there; `open` gets the way out. */
  const rate = (x: number, z: number, open: number[]): number => {
    const g = ground(x, z);
    if (g === null || rockDistance(field, x, g + 1.2, z) > -0.6) return -1;
    for (const r of [0.9, 1.8]) {
      for (const [c, s] of AROUND) {
        const there = ground(x + c * r, z + s * r);
        if (there === null || Math.abs(there - g) > r / 3) return -1;
      }
    }
    if (kelpNear(kelp, squares, x, g + 1, z, 3.5) >= 0) return -1;
    for (let i = 0; i < things.length; i += 4) {
      const reach = things[i + 3]!;
      if (Math.abs(things[i + 1]! - g) < reach + 1.5 && Math.hypot(things[i]! - x, things[i + 2]! - z) < reach + BED)
        return -1;
    }
    for (let m = 0; patrol && m < patrol.length; m++)
      if (Math.hypot(patrol.way[m * 4]! - x, patrol.way[m * 4 + 2]! - z) < 4) return -1;
    // rock overhead counts for most; and each side on which there is a wall within a few metres
    let shelter = 0;
    for (let up = 2.5; up <= 6; up += 0.5) if (rockDistance(field, x, g + up, z) > -0.2) shelter = 3;
    open[0] = open[1] = 0;
    for (const [c, s] of AROUND) {
      if ([2.5, 3.5, 4.5].some((out) => rockDistance(field, x + c * out, g + 1.2, z + s * out) > -0.2)) shelter++;
      else [open[0], open[1]] = [open[0]! + c, open[1]! + s];
    }
    return shelter >= 3 ? shelter : -1;
  };
  const open = [0, 0];
  for (const [hx, hz] of haunts) {
    let best: number[] | null = null;
    for (let dz = -ROAM; dz <= ROAM; dz += 1.5) {
      for (let dx = -ROAM; dx <= ROAM; dx += 1.5) {
        // (the better sheltered wins; of two alike, the nearer the haunt)
        const score = rate(hx + dx, hz + dz, open) - Math.hypot(dx, dz) / 100;
        if (score > 0 && (!best || score > best[0]!)) best = [score, hx + dx, hz + dz, Math.atan2(open[1]!, open[0]!)];
      }
    }
    if (!best) continue;
    const [score, x, z, facing] = best as [number, number, number, number];
    const y = ground(x, z)!;
    const lie = new Float32Array(NURSES * 8);
    const [fx, fz] = [Math.cos(facing), Math.sin(facing)];
    let [highest, sloped] = [-Infinity, 0];
    LIE.forEach(([ahead, right, turned, size, curl, raised], k) => {
      const [px, pz] = [x + fx * ahead - fz * right, z + fz * ahead + fx * right];
      // The sand is not level. One that lies on it lies along it: its head as much higher than its tail as the
      // sand is, and nowhere sunk into it. The one that lies on the others lies as they do, on their backs.
      const half = 0.6 * size * SIZE;
      const [tx, tz] = [Math.cos(facing + turned) * half, Math.sin(facing + turned) * half];
      const [tail, middle, head] = [-1, 0, 1].map((along) => ground(px + tx * along, pz + tz * along) ?? y);
      const slope = raised ? sloped / 2 : Math.max(-0.25, Math.min(0.25, (head! - tail!) / (2 * half)));
      const py = raised ? highest + raised * SIZE : Math.max(middle!, (head! + tail!) / 2) + 0.1 * size * SIZE;
      if (k < 2) sloped += slope;
      highest = Math.max(highest, py);
      lie.set([px, py, pz, SIZE * size, facing + turned, curl, k / NURSES, slope], k * 8);
    });
    return { at: [x, y, z, facing, Math.round(score)], lie };
  }
  return null;
}

/** How near the swimmer they stir, metres from the middle of the pile. */
export const STIRRED_WITHIN = 4.4;
/** How near the pile a swimmer's eye can come: along the way it faces, above it, and across it, from its middle. */
const BERTH = [2.2, 1, 1.45] as const;

/** What the pile remembers from one frame to the next: how far it is stirred (0..1), and where each tail is in its sway. */
export interface Sleep {
  stirred: number;
  /** how fast that is rising, a second (the silt goes up as they stir) */
  rising: number;
  readonly beat: number[];
}
export const createSleep = (): Sleep => ({ stirred: 0, rising: 0, beat: [0, 1.7, 3.4, 5.1] });

/**
 * The pile at scene time `time`: fills `out` (NURSES times SHARK_FLOATS) for the shader. Asleep, a tail sways a
 * little now and then; with the swimmer within a few metres the one on top lifts itself, swings its head and
 * sweeps its tail, and the others shift (`dt` is how long since the last frame: 0 holds them as they are).
 */
export function nursesAt(rest: Rest, time: number, dt: number, camera: Camera, sleep: Sleep, out: Float32Array): void {
  const [cx, cy, cz] = rest.at as [number, number, number];
  const d = Math.hypot(camera.x - cx, camera.y - cy - 0.4, camera.z - cz);
  const want = dt > 0 ? Math.max(0, Math.min(1, (STIRRED_WITHIN - d) / 2)) : sleep.stirred;
  // (roused in a second, settled again in several)
  const next = sleep.stirred + (want - sleep.stirred) * Math.min(1, dt * (want > sleep.stirred ? 1.6 : 0.35));
  sleep.rising = dt > 0 ? Math.max(0, next - sleep.stirred) / dt : 0;
  sleep.stirred = next;
  for (let k = 0; k < NURSES; k++) {
    const [x, y, z, size, points, curl, own, slope] = rest.lie.subarray(k * 8, k * 8 + 8) as unknown as number[];
    const awake = sleep.stirred * (k === NURSES - 1 ? 1 : 0.3);
    sleep.beat[k] = sleep.beat[k]! + dt * (0.5 + 2.6 * awake);
    // Roused, it raises its head and swings it slowly from side to side. It turns about its tail stock, which
    // stays where it lay (on the sand, or on the others): half its length behind its middle.
    const way = points! + awake * 0.24 * Math.sin(time * 1.1 + k);
    const raised = awake * (0.13 + 0.03 * Math.sin(time * 0.9 + k));
    const [up, long, flat] = [slope! + raised, Math.hypot(1, slope! + raised), Math.hypot(1, slope!)];
    const half = 0.5 * size!;
    const roll = k === NURSES - 1 ? 0.16 : 0.07 * (k - 1);
    out.set(
      [
        x! + (Math.cos(way) / long - Math.cos(points!) / flat) * half,
        y! + (up / long - slope! / flat) * half + 0.03 * awake,
        z! + (Math.sin(way) / long - Math.sin(points!) / flat) * half,
        size!,
        Math.cos(way),
        up,
        Math.sin(way),
        roll,
        sleep.beat[k]! % (Math.PI * 2),
        curl! * (1 - 0.45 * awake),
        0.2 + 0.8 * awake,
        1 + own!,
      ],
      k * SHARK_FLOATS,
    );
  }
}

/** They cannot be swum through: a swimmer nearer the pile than it is long, high and wide is put back outside it. */
export function keepOff(camera: Camera, rest: Rest): boolean {
  const [x, y, z, facing] = rest.at as [number, number, number, number];
  const [fx, fz] = [Math.cos(facing), Math.sin(facing)];
  const [px, py, pz] = [camera.x - x, camera.y - y - 0.1, camera.z - z];
  // (measured in berths: within one of the middle is too near)
  const [a, u, r] = [(px * fx + pz * fz) / BERTH[0], py / BERTH[1], (pz * fx - px * fz) / BERTH[2]];
  const d = Math.hypot(a, u, r);
  if (d >= 1) return false;
  const [oa, ou, or] = d ? [(a / d) * BERTH[0], (u / d) * BERTH[1], (r / d) * BERTH[2]] : [0, BERTH[1], 0];
  camera.x = x + fx * oa - fz * or;
  camera.y = y + 0.1 + ou;
  camera.z = z + fz * oa + fx * or;
  return true;
}
