// The reef sharks' circuit. The world was laid out with clearings that make a ring: down the main canyon, under
// the great arch, round the south basin, up the west canyon, under the second arch and back to the hall where
// the swimmer wakes. This charts a way round it a couple of metres off the floor: a search over the collision
// field from each of those places to the next, smoothed, moved off any stalk of kelp, and checked once more at a
// shark's width. It is worked out where the world is made (world/generate.ts), not on the page.
import { rockDistance, type CollisionField } from '../world/collision';
import { openWater } from '../world/jellies';
import { kelpNear, kelpSquares } from './turtle';

export interface Patrol {
  /**
   * Points round the circuit, a metre apart: x, y, z, and how far to either side of the point a shark has room
   * (rock and kelp allowing). The last point is the first again.
   */
  readonly way: Float32Array;
  /** how many metres round it is */
  readonly length: number;
}

/** The places the circuit goes by, in order: x, z. */
export const RING: readonly (readonly [number, number])[] = [
  [6, 30], // the hall
  [8, 5], // past the place the swimmer wakes
  [7, -22], // down the main canyon, east of the great arch's near foot
  [-7, -34], // under the arch, across the canyon
  [-3, -62], // out of the canyon's mouth
  [-10, -86], // the south basin
  [-34, -74],
  [-56, -48], // into the west canyon
  [-60, -20],
  [-60, 10],
  [-56, 36],
  [-40, 44], // under the second arch
  [-18, 46],
  [0, 42], // and back
];

/** The search is over squares of this many metres, out to this far from the middle of the world. */
const CELL = 2;
const HALF = 136;
const N = (HALF * 2) / CELL + 1;
/** How far off the floor the circuit runs, and the lowest it may come to it once it is smoothed. */
const LIFT = 2;
const LEAST = 1.6;
/** The water a shark needs: to each side and above and below (jellies.ts: openWater adds its own margin). */
const ACROSS = 0.9;
const UP = 0.7;
/** How near a stalk of kelp the middle of the way may pass, and how far to a side a shark ever strays. */
const STALK = 0.9;
export const STRAY = 1.5;

/**
 * The floor of a canyon at a place: the lowest water with two metres of water over it. NaN where there is none
 * down there (rock, or the top of the rock: the sharks keep to the canyons).
 */
export function floorAt(field: CollisionField, x: number, z: number): number {
  for (let y = -53; y < -30; y += 0.5) {
    if (
      rockDistance(field, x, y, z) < -0.2 &&
      rockDistance(field, x, y + 1, z) < -0.6 &&
      rockDistance(field, x, y + 2, z) < -0.6
    )
      return y;
  }
  return NaN;
}

interface Chart {
  readonly field: CollisionField;
  readonly kelp: Float32Array;
  readonly squares: Map<number, number[]>;
  /** per square: the floor (NaN: none), or -Infinity while it has not been looked at; and what it costs to cross */
  readonly floor: Float32Array;
  readonly cost: Float32Array;
}
const placeOf = (i: number) => (i % N) * CELL - HALF;
const depthOf = (i: number) => Math.floor(i / N) * CELL - HALF;
const squareOf = (x: number, z: number) => Math.round((x + HALF) / CELL) + N * Math.round((z + HALF) / CELL);

/** The floor under a square if a shark can swim over it (NaN if not). */
function floorOf(chart: Chart, i: number): number {
  if (!(i >= 0 && i < N * N)) return NaN;
  let f = chart.floor[i]!;
  if (f !== -Infinity) return f;
  const [x, z] = [placeOf(i), depthOf(i)];
  f = Math.hypot(x, z) < HALF ? floorAt(chart.field, x, z) : NaN;
  if (f === f && !openWater(chart.field, x, f + LIFT, z, ACROSS, UP)) f = NaN;
  chart.floor[i] = f;
  // a square with kelp in it is crossed only when there is no way round
  if (f === f) chart.cost[i] = kelpNear(chart.kelp, chart.squares, x, f + LIFT, z, 2.4) >= 0 ? 5 : 1;
  return f;
}

const NEIGHBOURS = [1, -1, N, -N, N + 1, N - 1, -N + 1, -N - 1];

/** The cheapest way from one square to another over the canyon floors (A*), as squares; null if there is none. */
function leg(chart: Chart, from: number, to: number): number[] | null {
  const best = new Float32Array(N * N).fill(Infinity);
  const came = new Int32Array(N * N).fill(-1);
  // a heap of squares by what the way through them will cost at least
  const heap: number[] = [];
  const rank: number[] = [];
  const push = (node: number, value: number) => {
    let i = heap.length;
    heap.push(node);
    rank.push(value);
    for (let up = (i - 1) >> 1; i > 0 && rank[up]! > value; i = up, up = (i - 1) >> 1) {
      [heap[i], rank[i]] = [heap[up]!, rank[up]!];
      [heap[up], rank[up]] = [node, value];
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const [node, value] = [heap.pop()!, rank.pop()!];
    const n = heap.length;
    if (n) {
      let i = 0;
      for (;;) {
        let least = i * 2 + 1;
        if (least >= n) break;
        if (least + 1 < n && rank[least + 1]! < rank[least]!) least++;
        if (rank[least]! >= value) break;
        [heap[i], rank[i]] = [heap[least]!, rank[least]!];
        i = least;
      }
      [heap[i], rank[i]] = [node, value];
    }
    return top;
  };
  const [tx, tz] = [placeOf(to), depthOf(to)];
  best[from] = 0;
  push(from, 0);
  while (heap.length) {
    const at = pop();
    if (at === to) {
      const squares = [to];
      for (let i = to; i !== from;) squares.push((i = came[i]!));
      return squares.reverse();
    }
    const floor = floorOf(chart, at);
    for (const step of NEIGHBOURS) {
      const next = at + step;
      // (the edge of the chart is beyond the edge of the search: no wrapping from one side to the other)
      const there = floorOf(chart, next);
      // (a ledge is swum over; the wall of a canyon is not climbed)
      if (there !== there || Math.abs(there - floor) > 4.5) continue;
      // nearer the rock costs a little more: the middle of a canyon is the better way
      let cost = chart.cost[next]!;
      for (const beside of NEIGHBOURS)
        if (floorOf(chart, next + beside * 2) !== floorOf(chart, next + beside * 2)) cost += 0.12;
      const reached = best[at]! + Math.hypot(placeOf(next) - placeOf(at), depthOf(next) - depthOf(at)) * cost;
      if (reached >= best[next]!) continue;
      best[next] = reached;
      came[next] = at;
      push(next, reached + Math.hypot(placeOf(next) - tx, depthOf(next) - tz));
    }
  }
  return null;
}

/**
 * The square nearest a place, within a dozen metres of it, that a shark can swim over and on from: one with
 * water on most sides of it (-1: none). (A lone square of water among rocks is no place to set out from.)
 */
function near(chart: Chart, x: number, z: number): number {
  let [found, least] = [-1, 12];
  for (let dz = -12; dz <= 12; dz += CELL) {
    for (let dx = -12; dx <= 12; dx += CELL) {
      const d = Math.hypot(dx, dz);
      const i = squareOf(x + dx, z + dz);
      if (d >= least || floorOf(chart, i) !== floorOf(chart, i)) continue;
      if (NEIGHBOURS.filter((step) => floorOf(chart, i + step) === floorOf(chart, i + step)).length > 4)
        [found, least] = [i, d];
    }
  }
  return found;
}

/**
 * The circuit through this world, by the places given (the ring, unless a test has others), keeping off the
 * kelp (x, foot y, z, height per column); or null if there is no way round, and the sharks stay away.
 */
export function chartPatrol(
  field: CollisionField,
  kelp: Float32Array,
  ring = RING,
  /** told what stood in the way, if there is no way round */
  why: (what: string) => void = () => 0,
): Patrol | null {
  const chart: Chart = {
    field,
    kelp,
    squares: kelpSquares(kelp),
    floor: new Float32Array(N * N).fill(-Infinity),
    cost: new Float32Array(N * N),
  };
  const stops = ring.map(([x, z]) => near(chart, x, z));
  if (stops.some((stop) => stop < 0)) {
    why('no floor to swim over near place ' + stops.findIndex((stop) => stop < 0));
    return null;
  }
  // ---- from each place to the next, and round again
  const line: number[][] = [];
  for (let k = 0; k < stops.length; k++) {
    const squares = leg(chart, stops[k]!, stops[(k + 1) % stops.length]!);
    if (!squares) {
      why('no way on from place ' + k);
      return null;
    }
    for (const i of squares.slice(0, -1)) line.push([placeOf(i), chart.floor[i]! + LIFT, depthOf(i)]);
  }
  // ---- the same way in steps of about a metre
  const fine: number[][] = [];
  line.forEach((p, i) => {
    const q = line[(i + 1) % line.length]!;
    const steps = Math.max(1, Math.round(Math.hypot(q[0]! - p[0]!, q[2]! - p[2]!)));
    for (let k = 0; k < steps; k++) fine.push(p.map((v, c) => v + ((q[c]! - v) * k) / steps));
  });
  const count = fine.length;
  const clear = (x: number, y: number, z: number) =>
    openWater(field, x, y, z, ACROSS, UP) && kelpNear(kelp, chart.squares, x, y, z, STALK) < 0;
  /** A point with no room is moved to the nearest place beside it that has some (false: there is none). */
  const mend = (p: number[], i: number, room: (x: number, y: number, z: number) => boolean, points: number[][]) => {
    if (room(p[0]!, p[1]!, p[2]!)) return true;
    const [a, b] = [points[(i + points.length - 1) % points.length]!, points[(i + 1) % points.length]!];
    const l = Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) || 1;
    const [sx, sz] = [-(b[2]! - a[2]!) / l, (b[0]! - a[0]!) / l];
    for (let out = 0.3; out <= 2.7; out += 0.3) {
      for (const side of [1, -1]) {
        const [x, z] = [p[0]! + sx * out * side, p[2]! + sz * out * side];
        if (room(x, p[1]!, z)) return (([p[0], p[2]] = [x, z]), true);
      }
    }
    return false;
  };
  // ---- smoothed: each point towards the middle of its neighbours, unless that takes it into rock or kelp; and
  // towards the end, any that the search left standing in kelp is moved out of it
  for (let pass = 0; pass < 44; pass++) {
    for (let i = 0; i < count; i++) {
      const [a, p, b] = [fine[(i + count - 1) % count]!, fine[i]!, fine[(i + 1) % count]!];
      const [x, z] = [(a[0]! + 2 * p[0]! + b[0]!) / 4, (a[2]! + 2 * p[2]! + b[2]!) / 4];
      let y = (a[1]! + 2 * p[1]! + b[1]!) / 4;
      const floor = floorAt(field, x, z);
      if (floor === floor) y = Math.max(y, floor + LEAST);
      if (clear(x, y, z)) [p[0], p[1], p[2]] = [x, y, z];
      else if (pass === 36) mend(p, i, clear, fine);
    }
  }
  // ---- and once more in steps of exactly a metre, with the room there is to either side of each
  let round = 0;
  const lengths = fine.map((p, i) => {
    const q = fine[(i + 1) % count]!;
    const stretch = Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!);
    round += stretch;
    return stretch;
  });
  const length = Math.round(round);
  const points: number[][] = [];
  let [i, gone] = [0, 0];
  for (let m = 0; m < length; m++) {
    const at = (m * round) / length;
    while (i < count - 1 && gone + lengths[i]! < at) gone += lengths[i++]!;
    const [p, q] = [fine[i]!, fine[(i + 1) % count]!];
    const f = Math.min(1, (at - gone) / (lengths[i]! || 1));
    points.push(p.map((v, c) => v + (q[c]! - v) * f));
  }
  // (a point between two that are clear is clear too, but for a corner cut: with a little less room it will do)
  const roomy = (x: number, y: number, z: number) =>
    openWater(field, x, y, z, 0.5, 0.4) && kelpNear(kelp, chart.squares, x, y, z, 0.6) < 0;
  const way = new Float32Array((length + 1) * 4);
  for (let m = 0; m < length; m++) {
    const p = points[m]!;
    if (!mend(p, m, roomy, points)) {
      why(`no room at ${p[0]!.toFixed(1)}, ${p[1]!.toFixed(1)}, ${p[2]!.toFixed(1)} (${m} m round)`);
      return null;
    }
    const [x, y, z] = p as [number, number, number];
    // to either side, square to the way it runs: out to where the rock is within a shark's girth, or a stalk
    const [a, b] = [points[(m + length - 1) % length]!, points[(m + 1) % length]!];
    const l = Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) || 1;
    const [sx, sz] = [-(b[2]! - a[2]!) / l, (b[0]! - a[0]!) / l];
    let room = 0;
    for (; room < STRAY; room += 0.25) {
      const out = room + 0.25;
      const blocked = [-1, 1].some(
        (side) =>
          rockDistance(field, x + sx * out * side, y, z + sz * out * side) > -0.6 ||
          rockDistance(field, x + sx * out * side, y - 0.5, z + sz * out * side) > -0.4 ||
          kelpNear(kelp, chart.squares, x + sx * out * side, y, z + sz * out * side, 0.95) >= 0,
      );
      if (blocked) break;
    }
    way.set([x, y, z, room], m * 4);
  }
  way.copyWithin(length * 4, 0, 4);
  return { way, length };
}

/**
 * A point `metres` round the circuit (any number: it goes round and round): fills `out` with the place and
 * `heading` with the way it runs there, and returns the room to either side.
 */
export function patrolAt(patrol: Patrol, metres: number, out: number[], heading: number[]): number {
  const { way, length } = patrol;
  const at = ((metres % length) + length) % length;
  const m = Math.floor(at);
  const f = at - m;
  const i = m * 4;
  for (let k = 0; k < 3; k++) out[k] = way[i + k]! + (way[i + 4 + k]! - way[i + k]!) * f;
  // (the heading taken over a few metres, so that it turns as an animal does)
  const [a, b] = [((m + length - 2) % length) * 4, ((m + 3) % length) * 4];
  const [hx, hy, hz] = [way[b]! - way[a]!, way[b + 1]! - way[a + 1]!, way[b + 2]! - way[a + 2]!];
  const l = Math.hypot(hx, hy, hz) || 1;
  [heading[0], heading[1], heading[2]] = [hx / l, hy / l, hz / l];
  return way[i + 3]! + (way[i + 7]! - way[i + 3]!) * f;
}
