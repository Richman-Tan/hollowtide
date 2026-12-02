// Silt. Where the water is driven at the seabed it comes up in a cloud: under the fins on a kick, under the hands
// on a pull, in the scooter's wash, behind a swimmer who skims the bottom. Not in the original. Each puff is a
// closed-form rise, spreading and settling from where and when it began (shaders/sprites.wgsl: siltVertex), kept
// in a ring as the glow's sparks are (life/glow.ts), so the page only decides where one starts.
import type { Camera } from '../camera/camera';
import { rockDistance, type CollisionField } from '../world/collision';
import { createGlow, from, spark, type Glow } from './glow';

/** How many puffs there can be at once: the oldest make way. */
export const PUFFS = 1024;
/** Seconds the longest-lived puff hangs in the water (the shader's SILT_LIFE). */
export const SILT_LIFE = 5.5;
/** Puffs a second with the seabed right under: off the fins, the hands, in the scooter's wash, and for each metre a second of skimming. */
const KICK = 120;
const PULL = 70;
const WASH = 260;
const SKIM = 22;

export const createSilt = (): Glow => createGlow(PUFFS);

/**
 * The seabed under a point: how high it lies (y), if there is ground within `reach` metres below that faces up
 * (silt lies on what is level, not on a wall); null if not.
 */
export function groundUnder(field: CollisionField, x: number, y: number, z: number, reach: number): number | null {
  let down = 0;
  let last = 0; // the furthest down that was still water
  // (the field says how far the rock is, up to a metre: each step can be that long)
  for (let i = 0; i < 16; i++) {
    const water = -rockDistance(field, x, y - down, z);
    if (water < 0.04) {
      // a step that ended inside the rock is halved back to where the rock begins
      for (let k = 0; k < 6 && water < -0.04; k++) {
        const middle = (last + down) / 2;
        if (rockDistance(field, x, y - middle, z) < 0) last = middle;
        else down = middle;
      }
      const [e, at] = [0.3, y - down];
      const up = rockDistance(field, x, at - e, z) - rockDistance(field, x, at + e, z);
      const across = Math.hypot(
        rockDistance(field, x + e, at, z) - rockDistance(field, x - e, at, z),
        rockDistance(field, x, at, z + e) - rockDistance(field, x, at, z - e),
      );
      return up > 0 && up > across * 1.1 ? at : null;
    }
    // (outside the field, where the distance is no number, this is where it ends too)
    if (!(down < reach)) break;
    last = down;
    down = Math.min(reach, down + Math.max(water, 0.06));
  }
  return null;
}

const TAU = Math.PI * 2;

/**
 * Silt off the seabed under a point: `rate` puffs a second if the ground is right there, falling to none at
 * `reach` metres above it, scattered `spread` metres about and thrown outwards, up, and the way the water is
 * going (`vx`, `vz`). `source` is the stirrer's own number, as in the glow. Says how many were raised.
 */
export function raise(
  silt: Glow,
  source: number,
  field: CollisionField,
  time: number,
  dt: number,
  rate: number,
  x: number,
  y: number,
  z: number,
  reach: number,
  spread: number,
  vx: number,
  vz: number,
  random: () => number,
): number {
  if (rate <= 0 || dt <= 0) return 0;
  const ground = groundUnder(field, x, y, z, reach);
  if (ground === null) return 0;
  const near = 1 - (y - ground) / reach;
  let owed = (silt.owed[source] ?? 0) + rate * near * near * dt;
  let made = 0;
  for (; owed >= 1; owed--, made++) {
    const a = random() * TAU;
    const r = spread * Math.sqrt(random());
    const [c, s] = [Math.cos(a), Math.sin(a)];
    // (the ground is not level: each puff starts on it where it is)
    const there = groundUnder(field, x + c * r, ground + 0.6, z + s * r, 1.3) ?? ground;
    const out = 0.12 + 0.3 * random();
    spark(silt, time, x + c * r, there + 0.05, z + s * r, vx + c * out, 0.1 + 0.32 * random(), vz + s * out, random);
  }
  silt.owed[source] = owed;
  return made;
}

const at: number[] = [];

/**
 * What the swimmer raises. `kick` 0..1 is how hard the legs work, `pull` 0..1 the hands at the height of a
 * stroke, `wash` 0..1 the scooter's throttle, `speed` how fast the swimmer is going, metres a second.
 */
export function stirSeabed(
  silt: Glow,
  field: CollisionField,
  camera: Camera,
  time: number,
  dt: number,
  kick: number,
  pull: number,
  wash: number,
  speed: number,
  random: () => number,
): void {
  // the water goes back from a swimmer: the puffs are thrown the way they came
  const [bx, bz] = [-camera.fx, -camera.fz];
  from(camera, 0, -0.35, -1.5, at); // the fins, behind and below the eye
  raise(silt, 0, field, time, dt, KICK * kick, at[0]!, at[1]!, at[2]!, 1.5, 0.45, bx * 0.5, bz * 0.5, random);
  from(camera, 0, -0.35, 0.55, at); // the hands
  raise(silt, 1, field, time, dt, PULL * pull, at[0]!, at[1]!, at[2]!, 1.1, 0.4, bx * 0.2, bz * 0.2, random);
  from(camera, 0, -0.4, -1.3, at); // the scooter's wash, which reaches further
  raise(silt, 2, field, time, dt, WASH * wash, at[0]!, at[1]!, at[2]!, 2.3, 0.6, bx * 1.3, bz * 1.3, random);
  from(camera, 0, -0.3, -0.6, at); // and the body itself, going along the bottom
  raise(silt, 3, field, time, dt, SKIM * Math.min(speed, 5), at[0]!, at[1]!, at[2]!, 0.95, 0.4, 0, 0, random);
}
