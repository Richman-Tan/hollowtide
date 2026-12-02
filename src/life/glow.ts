// The glow: by moonlight the water lights up where it is stirred. Sparks are let go off the hands on the pull
// of a stroke, off the fins, in the scooter's wash, and off whatever else moves the water near by. Each is a
// closed-form drift and dying away from where and when it began (shaders/sprites.wgsl: sparkVertex), so this
// only decides when and where one starts, and the page only ever sends the new ones to the GPU.
import type { Camera } from '../camera/camera';
import { BODY_TAN } from '../body/breath';
import { LOOP_RISE, LOOP_SQUASH } from './turtle';
import { mantaAt, schoolAt, turtleAt, type School } from './whereabouts';

/** How many sparks there can be at once: the oldest make way. */
export const SPARKS = 4096;
const FLOATS = 8;
/** Seconds the longest-lived spark shines (the shader's LIFE). */
export const SPARK_LIFE = 2.6;
/** Sparks a second: off one hand at the height of a pull, and while it sculls; off the fins; in the scooter's wash. */
const PULL = 190;
const SCULL = 10;
const KICK = 70;
const WASH = 300;
/** Sparks for every metre the swimmer goes, in the water ahead of them; and the most of those a second. */
const WAKE = 34;
const WAKE_MOST = 560;

export interface Glow {
  /**
   * Eight floats a spark: where it began (x, y, z) and when (scene time); the way the water there was going
   * (x, y, z, metres a second) and a number of its own, 0..1.
   */
  readonly data: Float32Array;
  /** the place the next spark goes */
  next: number;
  /** how many have been let go since they were last sent to the GPU (see `sent`) */
  fresh: number;
  /** scene time of the latest spark: a while after it there is nothing left to draw */
  latest: number;
  /** how many the swimmer's own hands have let go (the logbook wants to know) */
  byHand: number;
  /** how many have been let go in all */
  total: number;
  /** parts of a spark owed from one frame to the next, a number for each thing that stirs */
  readonly owed: number[];
}

/** A ring in which every place holds a spark that burnt out long ago. (The silt's ring is one too: life/silt.ts.) */
export function createGlow(places = SPARKS): Glow {
  const data = new Float32Array(places * FLOATS);
  for (let i = 3; i < data.length; i += FLOATS) data[i] = -1e9;
  return { data, next: 0, fresh: places, latest: -1e9, byHand: 0, total: 0, owed: [] };
}

/** Lets one spark go at a place, the water there moving a given way. */
export function spark(
  glow: Glow,
  time: number,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  random: () => number,
): void {
  const { data } = glow;
  const i = glow.next * FLOATS;
  data[i] = x;
  data[i + 1] = y;
  data[i + 2] = z;
  data[i + 3] = time;
  data[i + 4] = vx;
  data[i + 5] = vy;
  data[i + 6] = vz;
  data[i + 7] = random();
  const places = data.length / FLOATS;
  glow.next = (glow.next + 1) % places;
  glow.total++;
  glow.fresh = Math.min(places, glow.fresh + 1);
  glow.latest = time;
}

/**
 * Sparks round a point: `rate` a second, scattered `spread` metres about it, drifting some `swirl` metres a
 * second any way plus the way the thing that stirs is going. `source` is the stirrer's own number, under which
 * the part of a spark it is owed is kept from frame to frame.
 */
export function stir(
  glow: Glow,
  source: number,
  time: number,
  dt: number,
  rate: number,
  x: number,
  y: number,
  z: number,
  spread: number,
  swirl: number,
  random: () => number,
  vx = 0,
  vy = 0,
  vz = 0,
): number {
  let owed = (glow.owed[source] ?? 0) + rate * dt;
  let made = 0;
  for (; owed >= 1; owed--, made++) {
    const r = () => random() * 2 - 1;
    spark(
      glow,
      time,
      x + r() * spread,
      y + r() * spread,
      z + r() * spread,
      vx + r() * swirl,
      vy + r() * swirl,
      vz + r() * swirl,
      random,
    );
  }
  glow.owed[source] = owed;
  return made;
}

/** A point given in the swimmer's own frame (right, up, ahead of the eye), in the world. */
export const from = (camera: Camera, right: number, up: number, ahead: number, out: number[]) => {
  out[0] = camera.x + camera.rx * right + camera.ux * up + camera.fx * ahead;
  out[1] = camera.y + camera.uy * up + camera.fy * ahead;
  out[2] = camera.z + camera.rz * right + camera.uz * up + camera.fz * ahead;
  return out;
};
const at: number[] = [];
const way: number[] = [];
const TAU = Math.PI * 2;

/**
 * What the swimmer stirs. `hands` are the wrists in view space with the way the fingers point (none in the
 * classic glide, which has no body), `pull` and `scull` 0..1 (as body/breath.ts has them for the bubbles the
 * hands churn up); `kick` 0..1 is how hard the legs work; `wash` 0..1 the scooter's throttle; `speed` how fast
 * the swimmer is going, metres a second; `tanHalf` the world's lens.
 */
export function stirSwimmer(
  glow: Glow,
  camera: Camera,
  time: number,
  dt: number,
  hands: readonly { wrist: readonly number[]; fingers: readonly number[] }[],
  pull: number,
  scull: number,
  kick: number,
  wash: number,
  speed: number,
  tanHalf: number,
  random: () => number,
): void {
  if (dt <= 0) return;
  const lens = tanHalf / BODY_TAN;
  hands.forEach(({ wrist, fingers }, i) => {
    // Somewhere along the hand, as the bubbles are (the body is drawn through a longer lens than the world), a
    // little nearer the eye than the hand, so that the glove does not hide them; and thrown outwards from the
    // middle of the view, the way the hand pushes the water.
    const along = (0.02 + 0.16 * random()) / (Math.hypot(fingers[0]!, fingers[1]!, fingers[2]!) || 1);
    const [right, up] = [(wrist[0]! + fingers[0]! * along) * lens, (wrist[1]! + fingers[1]! * along) * lens];
    from(camera, right, up, -(wrist[2]! + fingers[2]! * along) - 0.07, at);
    const out = 0.4 / (Math.hypot(right, up) || 1);
    from(camera, right * out, up * out, 0, way);
    glow.byHand += stir(
      glow,
      i,
      time,
      dt,
      PULL * pull + SCULL * scull,
      at[0]!,
      at[1]!,
      at[2]!,
      0.08,
      0.2,
      random,
      way[0]! - camera.x,
      way[1]! - camera.y,
      way[2]! - camera.z,
    );
  });
  // the fins, behind and below the eye
  from(camera, 0, -0.35, -1.5, at);
  stir(glow, 2, time, dt, KICK * kick, at[0]!, at[1]!, at[2]!, 0.3, 0.3, random);
  // The scooter's wash: out of the ring round its propeller, under the hands, back past the swimmer and outwards.
  let owed = (glow.owed[3] ?? 0) + WASH * wash * dt;
  for (; owed >= 1; owed--) {
    const a = random() * TAU;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    from(camera, c * 0.26, -0.3 + s * 0.26, 0.62, at);
    from(camera, c * 0.7, s * 0.7, -2.2 * wash, way);
    spark(glow, time, at[0]!, at[1]!, at[2]!, way[0]! - camera.x, way[1]! - camera.y, way[2]! - camera.z, random);
  }
  glow.owed[3] = owed;
  // And the water the swimmer goes through: it lights up round the way they are going, the faster the more.
  // (Ahead of the eye, where it can be seen: a swimmer pushes the water before them.)
  owed = (glow.owed[4] ?? 0) + Math.min(WAKE * speed, WAKE_MOST) * dt;
  for (; owed >= 1; owed--) {
    const a = random() * TAU;
    const r = 0.45 + 1.7 * random();
    from(camera, Math.cos(a) * r, Math.sin(a) * r, 0.7 + (2.4 + speed * 0.14) * random(), at);
    const drift = () => (random() - 0.5) * 0.24;
    spark(glow, time, at[0]!, at[1]!, at[2]!, drift(), drift(), drift(), random);
  }
  glow.owed[4] = owed;
}

/** Animals stir the water too, where the swimmer is near enough to see it: within this many metres. */
const IN_SIGHT = 45;
/** Sparks a second off a turtle, a manta, and the stretch of a school that is nearest. */
const TURTLE = 24;
const MANTA = 60;
const SCHOOL = 110;

/**
 * What the animals stir: the turtles' flippers, the mantas' wings, the fish. (Eight floats an animal, as the
 * world has them; `source` numbers from 8 on are theirs.)
 */
export function stirLife(
  glow: Glow,
  camera: Camera,
  time: number,
  dt: number,
  turtles: ArrayLike<number> | null,
  mantas: ArrayLike<number> | null,
  schools: readonly School[],
  random: () => number,
): void {
  if (dt <= 0) return;
  let source = 8;
  const near = (p: number[]) => Math.hypot(p[0]! - camera.x, p[1]! - camera.y, p[2]! - camera.z) < IN_SIGHT;
  for (let i = 0; turtles && i < turtles.length; i += 8, source++) {
    const p = turtleAt(turtles, i, time, LOOP_RISE, LOOP_SQUASH, at);
    if (near(p)) stir(glow, source, time, dt, TURTLE, p[0]!, p[1]!, p[2]!, 0.5 * turtles[i + 6]!, 0.12, random);
  }
  for (let i = 0; mantas && i < mantas.length; i += 8, source++) {
    const p = mantaAt(mantas, i, time, at);
    if (near(p)) stir(glow, source, time, dt, MANTA, p[0]!, p[1]!, p[2]!, 0.42 * mantas[i + 6]!, 0.2, random);
  }
  for (const school of schools) {
    // somewhere along the school, another place each frame
    const p = schoolAt(school, time, random() - 0.5, at);
    if (near(p)) stir(glow, source, time, dt, SCHOOL, p[0]!, p[1]!, p[2]!, 2.2, 0.35, random);
    source++;
  }
}

/** And the reef sharks (life/shark.ts: where each is, and how it heads): the tail of each that is near enough to see. */
export function stirSharks(
  glow: Glow,
  camera: Camera,
  time: number,
  dt: number,
  where: readonly (readonly number[])[],
  random: () => number,
): void {
  where.forEach(([x, y, z, tx, ty, tz], i) => {
    if (Math.hypot(x! - camera.x, y! - camera.y, z! - camera.z) < IN_SIGHT)
      stir(glow, 40 + i, time, dt, 34, x! - tx! * 0.55, y! - ty! * 0.55, z! - tz! * 0.55, 0.2, 0.18, random);
  });
}

/**
 * And the whale, when she is passing: her flukes, six metres behind where she is, and the water all along her.
 * `her` is where she is and how she heads (life/whale.ts).
 */
export function stirWhale(glow: Glow, time: number, dt: number, her: readonly number[], random: () => number): void {
  const [x, y, z, tx, ty, tz] = her as [number, number, number, number, number, number];
  stir(glow, 6, time, dt, 170, x - tx * 6, y - ty * 6, z - tz * 6, 2.2, 0.5, random);
  stir(glow, 7, time, dt, 130, x + tx, y - 0.8, z + tz, 3.6, 0.3, random);
}
