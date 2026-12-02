// A humpback whale and her calf. Not in the original. She is sculpted the way the turtle is (a distance
// function meshed with surface nets), thirteen metres from the snout to the notch of the flukes: model space
// has x to her right, y up, z the way she swims. Each vertex is told whether a long fin or the flukes move it,
// and how much; shaders/whale.wgsl bends the rest of her along the spine by where it is.
//
// She is not always here. Every few minutes she crosses the main canyon, over the stone tail, along a route
// that is authored below and checked against the rock and the kelp when the page starts.
import { melt, sculpt, smoothstep } from '../body/sculpt';
import type { Camera } from '../camera/camera';
import { rockDistance, type CollisionField } from '../world/collision';
import { openWater } from '../world/jellies';
import { ellipsoid, inKelp, kelpSquares, type TurtleMesh } from './turtle';

/** Where a long fin leaves the body (x mirrored for the left one), and how long it is: the shader turns it there. */
export const WHALE_SHOULDER = [1.25, -0.95, 2.3] as const;
export const WHALE_FIN = 4.4;
/** Where the flukes leave the tail stock. */
export const WHALE_STOCK = [0, 0.02, -5.45] as const;
/** An eye (x mirrored for the other): just behind the corner of the mouth, and above it. */
export const WHALE_EYE = [1.36, -0.5, 3.2] as const;
/**
 * The line of her mouth along her side: from the tip of the snout it runs back almost level, and before the
 * eye turns steeply down. Its height at a place along her (the shader draws it with the same line).
 */
export const MOUTH = [6.1, 2.7, 0.06, 0.72, 2.6] as const;
const mouthAt = (z: number) => -MOUTH[2] - MOUTH[3] * Math.max(0, Math.min(1, (MOUTH[0] - z) / MOUTH[1])) ** MOUTH[4];

/**
 * Her girth along her length: z, then how far she reaches above her middle line, how far below it, and to each
 * side. A humpback's head is flat on top and deep underneath, where the throat is; her tail stock is taller
 * than it is wide.
 */
const GIRTH = [
  [6.2, 0.03, 0.03, 0.03],
  [5.9, 0.2, 0.42, 0.6],
  [5.2, 0.4, 0.86, 1.02],
  [4.3, 0.6, 1.24, 1.3],
  [3.3, 0.94, 1.5, 1.45],
  [2.2, 1.28, 1.6, 1.54],
  [1, 1.44, 1.58, 1.55],
  [-0.6, 1.38, 1.38, 1.38],
  [-2.2, 1.1, 1.02, 1],
  [-3.6, 0.78, 0.64, 0.6],
  [-4.7, 0.48, 0.4, 0.3],
  [-5.5, 0.3, 0.26, 0.17],
  [-5.9, 0.03, 0.03, 0.03],
] as const;

/**
 * A table of girths (z from the snout back, then the reach above the middle line, below it, and to each side)
 * read at a place along the animal: fills `out` with those three. The sharks are sculpted from such a table too.
 */
export function girthAt(table: readonly (readonly number[])[], z: number, out: number[]): number[] {
  let i = 1;
  while (i < table.length - 1 && z < table[i]![0]!) i++;
  const [a, b] = [table[i - 1]!, table[i]!];
  const t = smoothstep(a[0]!, b[0]!, z);
  for (let k = 1; k <= 3; k++) out[k] = a[k]! + (b[k]! - a[k]!) * t;
  return out;
}
const girth: number[] = [];

/** The body: a section that swells and tapers along z, rounder below than above. (To first order: exact on the surface.) */
function trunk(x: number, y: number, z: number): number {
  girthAt(GIRTH, z, girth);
  const at = (k: 1 | 2 | 3) => girth[k]!;
  // along the top of the tail stock a row of knuckles
  const knuckles = 1 + 0.08 * Math.max(0, Math.sin((z + 2.9) * 6.3)) * smoothstep(-2.8, -3.1, z);
  const h = y > 0 ? at(1) * knuckles : at(2);
  // The upper jaw is narrower than the lower, which shows as a ledge along the line of the mouth.
  const head = smoothstep(3.3, 3.8, z);
  const w = at(3) * (1 - 0.11 * head * smoothstep(-0.04, 0.1, y - mouthAt(z)));
  const d = (Math.hypot(x / w, y / h) - 1) * Math.min(w, h);
  // (past her snout or her stock she ends: from there the distance is to the end)
  const beyond = Math.max(z - GIRTH[0]![0], GIRTH[GIRTH.length - 1]![0] - z, 0);
  return beyond ? Math.hypot(Math.max(d, 0), beyond) : d;
}

/**
 * A fin: a flat ellipsoid from a to b, `chord` across where it is widest and narrowing to the tip, `thick`
 * through, lying in the plane that `flat` is square to (as nearly as its length allows). With `knobs`, its
 * leading edge is scalloped the way a humpback's long fin is.
 */
export function fin(
  x: number,
  y: number,
  z: number,
  a: readonly number[],
  b: readonly number[],
  flat: readonly number[],
  chord: number,
  thick: number,
  knobs = 0,
): number {
  const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const length = Math.hypot(ux, uy, uz);
  const u = [ux / length, uy / length, uz / length];
  const d = flat[0]! * u[0]! + flat[1]! * u[1]! + flat[2]! * u[2]!;
  let n = [flat[0]! - u[0]! * d, flat[1]! - u[1]! * d, flat[2]! - u[2]! * d];
  const nl = Math.hypot(n[0]!, n[1]!, n[2]!);
  n = [n[0]! / nl, n[1]! / nl, n[2]! / nl];
  const v = [n[1]! * u[2]! - n[2]! * u[1]!, n[2]! * u[0]! - n[0]! * u[2]!, n[0]! * u[1]! - n[1]! * u[0]!];
  const [px, py, pz] = [x - (a[0]! + b[0]!) / 2, y - (a[1]! + b[1]!) / 2, z - (a[2]! + b[2]!) / 2];
  const along = px * u[0]! + py * u[1]! + pz * u[2]!;
  const across = px * v[0]! + py * v[1]! + pz * v[2]!;
  let wide = 1 - 0.5 * smoothstep(-0.2, 0.5, along / length);
  // (the leading edge is the one towards her head: z grows that way)
  if (knobs && across * v[2]! > 0) wide *= 1 + knobs * Math.sin(along * 9.5);
  return ellipsoid(
    along,
    px * n[0]! + py * n[1]! + pz * n[2]!,
    across / wide,
    [0, 0, 0],
    [length / 2 + 0.1, thick, chord],
  );
}

// A long fin is not straight: out and down from the shoulder to a bend, then the long blade swept back from it.
const FIN_BEND = [2.3, -1.55, 1.8] as const;
const FIN_TIP = [3.95, -2.2, -0.85] as const;
const pectoral = (ax: number, y: number, z: number) =>
  melt(
    fin(ax, y, z, WHALE_SHOULDER, FIN_BEND, [0.4, 0.9, 0.1], 0.5, 0.16),
    fin(ax, y, z, [2.05, -1.42, 2], FIN_TIP, [0.36, 0.93, 0], 0.6, 0.11, 0.13),
    0.22,
  );
/** The flukes: broad where they leave the stock, swept back to a point, with the notch between them. */
const fluke = (ax: number, y: number, z: number) =>
  fin(ax, y, z, [0.08, 0.02, -5.5], [2.35, 0.02, -6.85], [0, 1, 0], 0.86, 0.1);
/** The small hooked fin on her back, on the hump humpbacks are named for. */
const dorsal = (x: number, y: number, z: number) =>
  melt(
    ellipsoid(x, y, z + (y - 1) * 1.25, [0, 1.3, -2.3], [0.1, 0.25, 0.5]),
    ellipsoid(x, y, z, [0, 0.98, -1.9], [0.38, 0.3, 1.3]),
    0.2,
  );
/** The mound her blowholes are in. */
const blowholes = (x: number, y: number, z: number) => ellipsoid(x, y, z, [0, 0.7, 3.75], [0.3, 0.16, 0.5]);

export function buildWhale(): TurtleMesh {
  const mesh = sculpt({
    distance(x, y, z) {
      const ax = Math.abs(x);
      let d = melt(trunk(x, y, z), blowholes(x, y, z), 0.18);
      d = melt(d, dorsal(x, y, z), 0.25);
      d = melt(d, pectoral(ax, y, z), 0.28);
      return melt(d, fluke(ax, y, z), 0.3);
    },
    describe(x, y, z, out) {
      const ax = Math.abs(x);
      const body = Math.min(trunk(x, y, z), blowholes(x, y, z), dorsal(x, y, z));
      const [long, tail] = [pectoral(ax, y, z), fluke(ax, y, z)];
      out[0] = out[1] = out[2] = out[3] = 0;
      if (long < body && long < tail) {
        out[0] = 1;
        // nothing at the root, all of it a third of the way out
        const from = Math.hypot(ax - WHALE_SHOULDER[0], y - WHALE_SHOULDER[1], z - WHALE_SHOULDER[2]);
        out[2] = smoothstep(0.3, WHALE_FIN * 0.35, from);
      } else if (tail < body) {
        out[0] = 2;
        out[2] = smoothstep(WHALE_STOCK[2] + 0.1, WHALE_STOCK[2] - 0.5, z);
      }
    },
    min: [-4.5, -2.75, -7.3],
    max: [4.5, 1.95, 6.5],
    voxel: 0.08,
  });
  return { vertices: new Uint8Array(mesh.vertices), indices: mesh.indices };
}

// ---------------------------------------------------------------- where she goes

/** Floats an animal as the shader has it: place and size; heading and roll; tail beat, effort, fin beat, a seed. */
export const WHALE_FLOATS = 12;
/** Seconds after the first dive that she first sets out, and from one coming to the next. */
export const FIRST_AFTER = 30;
export const EVERY = 330;
/** Metres a second. */
export const WHALE_SPEED = 3;
/** Radians a second: her tail's beat (a stroke every 3.8 s), and her long fins' sculling. */
const BEAT = 1.65;
const FINS = 0.95;
/** The stretch of her circling, metres, over which she rolls right over, at the bottom of it. */
const ROLL = 45;
/** Her size (1: thirteen metres, as sculpted), and her calf's. */
export const WHALE_SIZE = 1.1;
const CALF = 0.46;

// This world is closed in: outside its canyons the rock stands to within a few metres of the surface, and where
// it does not, kelp does. The one space with room for her is the open hall of the main canyon, south of the
// stone tail, where the swimmer wakes. So she comes in over the rim just under the surface, where from down in
// the hall she cannot be seen coming, winds down into the hall, round and round, and up again, and leaves over
// the far rim the way she was heading.
/** The middle of the hall (x, z), the radius of her circle in it, and how many times she goes round. */
export const HALL = [3, 28] as const;
const CIRCLE = 10;
const TURNS = 3;
/** How deep she travels over the rock, and how deep her circling takes her. */
const CRUISE = -2.7;
const DEEP = -30;
/** How far out she comes from, and goes to: beyond what the water lets anyone see. */
const FROM = 125;
/** Headings tried for her way in and out, and how many crowns of kelp she will brush past under the surface. */
const HEADINGS = 24;
const KELP_BRUSHED = 8;

export interface Passage {
  /** points along the way, a metre apart: x, y, z each */
  readonly way: Float32Array;
  /** how many metres it is */
  readonly length: number;
  /** the metres of it that are her circling in the hall: from, to */
  readonly hall: readonly [number, number];
}

/**
 * Her way on one heading (radians, 0 along x): straight in under the surface to the edge of her circle, round
 * it, down and up again, and straight on. `side` is 1 or -1: which way round she goes. As points a metre apart.
 */
function walk(heading: number, side = 1): Passage {
  const [dx, dz] = [Math.cos(heading), Math.sin(heading)];
  // the side of the line the hall lies to, and where the line touches her circle
  const [nx, nz] = [-dz * side, dx * side];
  const [ex, ez] = [HALL[0] - nx * CIRCLE, HALL[1] - nz * CIRCLE];
  const line: number[][] = [];
  for (let m = -FROM; m < 0; m += 0.5) line.push([ex + dx * m, CRUISE, ez + dz * m]);
  const hallFrom = line.length;
  const round = TURNS * Math.PI * 2;
  for (let a = 0; a <= round; a += 0.01) {
    const depth = CRUISE + ((DEEP - CRUISE) * (1 - Math.cos((a / round) * Math.PI * 2))) / 2;
    line.push([
      HALL[0] - nx * CIRCLE * Math.cos(a) + dx * CIRCLE * Math.sin(a),
      depth,
      HALL[1] - nz * CIRCLE * Math.cos(a) + dz * CIRCLE * Math.sin(a),
    ]);
  }
  const hallTo = line.length;
  for (let m = 0.5; m <= FROM; m += 0.5) line.push([ex + dx * m, CRUISE, ez + dz * m]);
  // the same line in steps of exactly a metre
  const way: number[] = [...line[0]!];
  const hall = [0, 0];
  let since = 0; // metres from the last point to the start of the stretch in hand
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const stretch = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    let at = 1 - since;
    for (; at <= stretch; at++) {
      const k = at / stretch;
      way.push(a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k, a[2]! + (b[2]! - a[2]!) * k);
    }
    since = stretch - (at - 1);
    if (i === hallFrom) hall[0] = way.length / 3;
    if (i === hallTo) hall[1] = way.length / 3;
  }
  return { way: new Float32Array(way), length: way.length / 3 - 1, hall: [hall[0]!, hall[1]!] };
}

/**
 * What is in the way of a passage: every second metre of it at which there is not room for her. In the hall
 * that is rock within four and a half metres to a side or a little over two above or below; over the rock,
 * where she all but touches it, rock where her belly would be; and anywhere, kelp (x, foot y, z, height per
 * column) within five metres. Each as x, y, z, and 1 for rock, 2 for kelp. Empty for a passage she can take.
 * (Beyond the middle of the world the collision field says nothing, and there is nothing there but water.)
 */
export function inTheWay(
  field: CollisionField,
  kelp: Float32Array,
  passage: Passage,
  squares = kelpSquares(kelp),
): number[][] {
  const found: number[][] = [];
  for (let m = 0; m <= passage.length; m += 2) {
    const [x, y, z] = [passage.way[m * 3]!, passage.way[m * 3 + 1]!, passage.way[m * 3 + 2]!];
    if (Math.abs(x) > 146 || Math.abs(z) > 146) continue;
    const down = m >= passage.hall[0] && m <= passage.hall[1] && y < CRUISE - 4;
    const room = down
      ? openWater(field, x, y, z, 4.5, 2.3)
      : [-4, 0, 4].every((a) => [-4, 0, 4].every((b) => rockDistance(field, x + a, y - 1.4, z + b) < -0.2));
    if (!room) found.push([x, y, z, 1]);
    else if (inKelp(kelp, squares, x, y, z, 5)) found.push([x, y, z, 2]);
  }
  return found;
}

/** Her way on a heading: for looking at what is in it. */
export const routeAt = (heading: number, side = 1): Passage => walk(heading, side);

/** How many ways in there are to try: each heading, going round either way. */
const WAYS = HEADINGS * 2;
/** The best way found so far, and how much kelp it brushes. */
interface Choice {
  passage: Passage | null;
  least: number;
}
/** Tries one more way in: it is the best so far if it has no rock, no kelp where she circles, and less kelp than any before. */
function consider(
  field: CollisionField,
  kelp: Float32Array,
  squares: Map<number, number[]>,
  i: number,
  choice: Choice,
): void {
  const passage = walk(((i >> 1) * Math.PI * 2) / HEADINGS, i & 1 ? -1 : 1);
  const found = inTheWay(field, kelp, passage, squares);
  if (found.some((each) => each[3] === 1 || each[1]! < CRUISE - 4) || found.length >= choice.least) return;
  choice.passage = passage;
  choice.least = found.length;
}

/**
 * Her passage through this world. Of the headings she could come in on, going round either way, the one with
 * no rock anywhere in it, no kelp where she circles, and the fewest crowns of kelp to brush past under the
 * surface (the kelp here grows right up to it, and there is no way in that has none); or no passage at all, if
 * even that one is thick with it, and she stays away.
 */
export function chartPassage(field: CollisionField, kelp: Float32Array): Passage | null {
  const choice: Choice = { passage: null, least: KELP_BRUSHED + 1 };
  const squares = kelpSquares(kelp);
  for (let i = 0; i < WAYS; i++) consider(field, kelp, squares, i, choice);
  return choice.passage;
}

/**
 * The same, one way at a time with a `pause` after each: trying them all at once is some tens of milliseconds
 * on the main thread, which the page does not have to spare while it is starting.
 */
export async function chartPassageGently(
  field: CollisionField,
  kelp: Float32Array,
  pause: () => Promise<unknown>,
): Promise<Passage | null> {
  const choice: Choice = { passage: null, least: KELP_BRUSHED + 1 };
  const squares = kelpSquares(kelp);
  for (let i = 0; i < WAYS; i++) {
    await pause();
    consider(field, kelp, squares, i, choice);
  }
  return choice.passage;
}

/** A point `metres` along a passage, and the way it heads there. */
function along(passage: Passage, metres: number, out: number[], heading: number[]): void {
  const { way } = passage;
  const at = Math.max(0, Math.min(passage.length - 1e-3, metres));
  const i = Math.floor(at) * 3;
  const f = at - Math.floor(at);
  for (let k = 0; k < 3; k++) out[k] = way[i + k]! + (way[i + 3 + k]! - way[i + k]!) * f;
  // (the heading taken over a few metres, so that it turns as slowly as she does)
  const [a, b] = [Math.max(0, Math.floor(at) - 2) * 3, Math.min(passage.length, Math.floor(at) + 3) * 3];
  const [hx, hy, hz] = [way[b]! - way[a]!, way[b + 1]! - way[a + 1]!, way[b + 2]! - way[a + 2]!];
  const l = Math.hypot(hx, hy, hz) || 1;
  [heading[0], heading[1], heading[2]] = [hx / l, hy / l, hz / l];
}

const place = [0, 0, 0];
const heading = [0, 0, 1];
const ahead = [0, 0, 0];
const turned = [0, 0, 1];

/**
 * Where she and her calf are, `since` seconds after the first dive, at scene time `time`: fills `out` (twice
 * WHALE_FLOATS) for the shader and returns where she is and how she heads (x, y, z, then her heading), or null
 * when she is not here. Near the swimmer she rolls a little their way.
 */
export function whaleAt(
  passage: Passage,
  since: number,
  time: number,
  camera: Camera,
  out: Float32Array,
): number[] | null {
  const turn = Math.floor((since - FIRST_AFTER) / EVERY);
  const into = since - FIRST_AFTER - turn * EVERY;
  // (she surges with each stroke of her tail, down and up)
  let metres = into * WHALE_SPEED + 0.3 * Math.sin(2 * time * BEAT);
  if (turn < 0 || into * WHALE_SPEED > passage.length) return null;
  const back = turn % 2 === 1; // every second time the other way
  if (back) metres = passage.length - metres;
  along(passage, metres, place, heading);
  const way = back ? -1 : 1;
  const [tx, ty, tz] = [heading[0]! * way, heading[1]! * way, heading[2]! * way];
  // her right side: square to her heading, level
  const sl = Math.hypot(tx, tz) || 1;
  const [sx, sz] = [-tz / sl, tx / sl];
  const [dx, dy, dz] = [camera.x - place[0]!, camera.y - place[1]!, camera.z - place[2]!];
  const d = Math.hypot(dx, dy, dz);
  // She does not run on rails. Down in the hall, where there is room, she wanders a little off her line and
  // rises and sinks about it (under the surface, on her way in and out, she keeps to it: the rock is close).
  const room = smoothstep(-5, -11, place[1]!);
  const drift = room * (0.7 * Math.sin(time * 0.21 + 1) + 0.3 * Math.sin(time * 0.53));
  place[0] += sx * drift;
  place[1] += room * 0.5 * Math.sin(time * 0.17 + 2);
  place[2] += sz * drift;
  // she leans into a turn, and near the swimmer a little their way as well
  along(passage, metres + way * 4, ahead, turned);
  const bank = (heading[0]! * turned[2]! - heading[2]! * turned[0]!) * way * 0.55;
  const towards = ((dx * sx + dz * sz) / (d || 1)) * Math.max(0, 1 - d / 16) * 0.3;
  // And once, at the bottom of her circling, she rolls right over, slowly, her long fins sweeping round, as
  // humpbacks do; the calf does it after her.
  const middle = (passage.hall[0] + passage.hall[1]) / 2;
  const over = (at: number) => Math.PI * 2 * smoothstep(middle - ROLL / 2, middle + ROLL / 2, at);
  const roll = Math.max(-0.4, Math.min(0.4, bank + towards)) + over(metres);
  // climbing takes harder strokes than gliding down
  const effort = Math.max(0.75, Math.min(1.2, 0.95 + 1.1 * ty));
  out.set([place[0]!, place[1]!, place[2]!, WHALE_SIZE, tx, ty, tz, roll, time * BEAT, effort, time * FINS, 0]);
  // The calf keeps to her right side, behind her long fin: now level with her back, now under her belly, falling
  // behind and catching up, its tail going half as fast again as hers.
  const cx = 3.2 + 0.7 * Math.sin(time * 0.31);
  const cy = -0.8 + 1.4 * Math.sin(time * 0.23 + 1);
  const cz = -3.4 + 1.2 * Math.sin(time * 0.19);
  out.set(
    [
      place[0]! + sx * cx + tx * cz,
      place[1]! + cy + ty * cz,
      place[2]! + sz * cx + tz * cz,
      CALF,
      tx,
      ty,
      tz,
      bank * 1.2 + over(metres - way * 8),
      time * BEAT * 1.55 + 1,
      effort * 1.1,
      time * FINS * 1.6,
      1,
    ],
    WHALE_FLOATS,
  );
  return [place[0]!, place[1]!, place[2]!, tx, ty, tz];
}

/** How near her spine a swimmer can come, metres. */
const BERTH = 2.5;

/**
 * She cannot be swum through: a swimmer nearer her spine than her girth allows is put back outside it. `her` is
 * what whaleAt returns. Says whether the swimmer was moved.
 */
export function keepOut(camera: Camera, her: readonly number[]): boolean {
  const [px, py, pz] = [camera.x - her[0]!, camera.y - her[1]!, camera.z - her[2]!];
  // the nearest point of her spine, from her stock to her snout
  const k = Math.max(-5, Math.min(5.5, px * her[3]! + py * her[4]! + pz * her[5]!));
  const [ox, oy, oz] = [px - her[3]! * k, py - her[4]! * k, pz - her[5]! * k];
  const d = Math.hypot(ox, oy, oz);
  // (slimmer towards the tail)
  const berth = BERTH * (k < 0 ? 1 + k * 0.13 : 1);
  if (d >= berth) return false;
  const push = berth / (d || 1);
  camera.x = her[0]! + her[3]! * k + (d ? ox * push : berth);
  camera.y = her[1]! + her[4]! * k + oy * push;
  camera.z = her[2]! + her[5]! * k + oz * push;
  return true;
}
