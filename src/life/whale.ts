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
export const WHALE_SHOULDER = [1.2, -0.8, 2.3] as const;
export const WHALE_FIN = 4.4;
/** Where the flukes leave the tail stock. */
export const WHALE_STOCK = [0, 0.05, -5.25] as const;
/** An eye (x mirrored for the other). */
export const WHALE_EYE = [1.13, -0.42, 4.25] as const;

/** Her girth along her length: z, then half her height and half her width there. */
const GIRTH = [
  [6.15, 0.03, 0.03],
  [5.8, 0.46, 0.7],
  [4.9, 0.88, 1.14],
  [3.4, 1.36, 1.5],
  [1.6, 1.6, 1.62],
  [0, 1.52, 1.48],
  [-1.6, 1.2, 1.1],
  [-3.1, 0.8, 0.64],
  [-4.3, 0.47, 0.33],
  [-5.3, 0.3, 0.2],
  [-5.8, 0.03, 0.03],
] as const;

/** The body: an oval section that swells and tapers along z. (To first order: exact on the surface.) */
function trunk(x: number, y: number, z: number): number {
  let i = 1;
  while (i < GIRTH.length - 1 && z < GIRTH[i]![0]) i++;
  const [a, b] = [GIRTH[i - 1]!, GIRTH[i]!];
  const t = smoothstep(a[0], b[0], z);
  const [h, w] = [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // the throat hangs a little under the head
  const cy = -0.14 * smoothstep(0.5, 4, z) * smoothstep(6.1, 5, z);
  const d = (Math.hypot(x / w, (y - cy) / h) - 1) * Math.min(w, h);
  // (past her snout or her stock she ends: from there the distance is to the end)
  const beyond = Math.max(z - GIRTH[0]![0], GIRTH[GIRTH.length - 1]![0] - z, 0);
  return beyond ? Math.hypot(Math.max(d, 0), beyond) : d;
}

/**
 * A fin: a flat ellipsoid from a to b, `chord` across at its root and narrowing to the tip, `thick` through,
 * lying in the plane that `flat` is square to (as nearly as its length allows).
 */
function fin(
  x: number,
  y: number,
  z: number,
  a: readonly number[],
  b: readonly number[],
  flat: readonly number[],
  chord: number,
  thick: number,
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
  const taper = 1 - 0.5 * smoothstep(-0.2, 0.5, along / length);
  return ellipsoid(
    along,
    px * n[0]! + py * n[1]! + pz * n[2]!,
    (px * v[0]! + py * v[1]! + pz * v[2]!) / taper,
    [0, 0, 0],
    [length / 2 + 0.1, thick, chord],
  );
}

const FIN_TIP = [4.25, -1.95, -0.9] as const;
const pectoral = (ax: number, y: number, z: number) =>
  fin(ax, y, z, WHALE_SHOULDER, FIN_TIP, [0.34, 0.94, 0], 0.56, 0.12);
const fluke = (ax: number, y: number, z: number) =>
  fin(ax, y, z, [0.1, 0.05, -5.3], [2.3, 0.05, -6.5], [0, 1, 0], 0.74, 0.11);
/** The small fin on her back, swept back, on the hump humpbacks are named for. */
const dorsal = (x: number, y: number, z: number) =>
  melt(
    ellipsoid(x, y, z + (y - 1) * 1.1, [0, 1.2, -2.35], [0.11, 0.27, 0.62]),
    ellipsoid(x, y, z, [0, 0.95, -1.9], [0.42, 0.32, 1.4]),
    0.2,
  );
/** The lower jaw, deeper and wider than the flat head above it. */
const jaw = (x: number, y: number, z: number) => ellipsoid(x, y, z, [0, -0.5, 4.1], [1.06, 0.74, 1.95]);

export function buildWhale(): TurtleMesh {
  const mesh = sculpt({
    distance(x, y, z) {
      const ax = Math.abs(x);
      let d = melt(trunk(x, y, z), jaw(x, y, z), 0.4);
      d = melt(d, dorsal(x, y, z), 0.25);
      d = melt(d, pectoral(ax, y, z), 0.3);
      return melt(d, fluke(ax, y, z), 0.25);
    },
    describe(x, y, z, out) {
      const ax = Math.abs(x);
      const body = Math.min(trunk(x, y, z), jaw(x, y, z), dorsal(x, y, z));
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
    min: [-4.75, -2.5, -7.0],
    max: [4.75, 2.1, 6.5],
    voxel: 0.09,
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
/** The calf's size beside hers. */
const CALF = 0.42;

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
export function inTheWay(field: CollisionField, kelp: Float32Array, passage: Passage): number[][] {
  const squares = kelpSquares(kelp);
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
function consider(field: CollisionField, kelp: Float32Array, i: number, choice: Choice): void {
  const passage = walk(((i >> 1) * Math.PI * 2) / HEADINGS, i & 1 ? -1 : 1);
  const found = inTheWay(field, kelp, passage);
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
  for (let i = 0; i < WAYS; i++) consider(field, kelp, i, choice);
  return choice.passage;
}

/**
 * The same, a few ways at a time with a `pause` between: trying them all at once is some tens of milliseconds
 * on the main thread, which the page does not have to spare while it is starting.
 */
export async function chartPassageGently(
  field: CollisionField,
  kelp: Float32Array,
  pause: () => Promise<unknown>,
): Promise<Passage | null> {
  const choice: Choice = { passage: null, least: KELP_BRUSHED + 1 };
  for (let i = 0; i < WAYS; i++) {
    consider(field, kelp, i, choice);
    if (i % 3 === 2) await pause();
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
  let metres = into * WHALE_SPEED;
  if (turn < 0 || metres > passage.length) return null;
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
  // she leans into a turn, and near the swimmer a little their way as well
  along(passage, metres + way * 4, ahead, turned);
  const bank = (heading[0]! * turned[2]! - heading[2]! * turned[0]!) * way * 0.55;
  const towards = ((dx * sx + dz * sz) / (d || 1)) * Math.max(0, 1 - d / 16) * 0.3;
  const roll = Math.max(-0.4, Math.min(0.4, bank + towards));
  out.set([place[0]!, place[1]!, place[2]!, 1, tx, ty, tz, roll, time * 1.15, 1, time * 0.5, 0]);
  // the calf keeps under her right fin, a little behind, never quite still there
  const [cx, cy, cz] = [2.7 + 0.4 * Math.sin(time * 0.31), -1.7 + 0.3 * Math.sin(time * 0.43), -2.4];
  out.set(
    [
      place[0]! + sx * cx + tx * cz,
      place[1]! + cy + ty * cz,
      place[2]! + sz * cx + tz * cz,
      CALF,
      tx,
      ty,
      tz,
      0,
      time * 1.9 + 1,
      1.15,
      time * 0.8,
      1,
    ],
    WHALE_FLOATS,
  );
  return [place[0]!, place[1]!, place[2]!, tx, ty, tz];
}

/** How near her spine a swimmer can come, metres. */
const BERTH = 2.3;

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
