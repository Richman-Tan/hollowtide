// What stirs the water: the few things that move enough of it for plants to lean away from them and fish to
// make way (shaders/leaf.wgsl, shaders/creatures.wgsl). The swimmer, the swimmer's own wake, the whale, the
// sharks. Each is a place and a reach in metres; a reach of 0 is nothing there. And one place where something
// lies on the seabed (the nurse sharks' bed): what grows within it is pressed flat.
import type { Camera } from '../camera/camera';
import { struct } from '../gpu/struct';

/** How many there can be. The first three are the swimmer's (plants answer them, fish have their own line). */
export const STIRS = 8;
export const OWN_STIRS = 3;

export const Stir = struct('Stir', { things: 'array<vec4f, 8>', bed: 'vec4f' });

export const createStirData = (): Float32Array => new Float32Array(Stir.size / 4);

/** Puts a thing in place `i`: where it is and how far it moves the water (0: it is not there). */
export function setStir(data: Float32Array, i: number, x: number, y: number, z: number, reach: number): void {
  data.set([x, y, z, reach], i * 4);
}

/** Where something lies on the seabed, and how far from its middle nothing stands up (0: nowhere). */
export function setBed(data: Float32Array, x: number, y: number, z: number, reach: number): void {
  data.set([x, y, z, reach], STIRS * 4);
}

/** How far the swimmer's chest and fins move the water, and how far behind the eye they are, in seconds of swimming. */
const CHEST = 1.15;
const BEHIND = [0.4, 0.95] as const;
/** How long a wake is remembered, seconds. */
const KEPT = 1.4;

export interface Wake {
  /** where the swimmer was: time, x, y, z, the newest last */
  readonly was: number[];
}
export const createWake = (): Wake => ({ was: [] });

/**
 * The swimmer's three places: the chest, just ahead of the eye, and where they were a moment ago and a moment
 * before that. The body trails behind the eye, so the first of those is where the legs are now; and what was
 * pushed aside is still on its way back when the last has gone by: that one pulls a little where the others
 * push (its reach is negative), which is the plants springing back past where they stood. A jump (a viewpoint,
 * the tour's start) forgets the wake.
 */
export function swimmerStirs(data: Float32Array, wake: Wake, camera: Camera, time: number, strength = 1): void {
  const { was } = wake;
  const n = was.length;
  if (
    n &&
    (time < was[n - 4]! || Math.hypot(camera.x - was[n - 3]!, camera.y - was[n - 2]!, camera.z - was[n - 1]!) > 4)
  )
    was.length = 0;
  if (!was.length || time > was[was.length - 4]!) was.push(time, camera.x, camera.y, camera.z);
  while (was.length > 8 && was[4]! < time - KEPT) was.splice(0, 4);
  setStir(
    data,
    0,
    camera.x + camera.fx * 0.25,
    camera.y + camera.fy * 0.25 - 0.15,
    camera.z + camera.fz * 0.25,
    CHEST * strength,
  );
  BEHIND.forEach((ago, k) => {
    const at = time - ago;
    // between the two remembered moments either side of then
    let i = was.length - 4;
    while (i > 0 && was[i]! > at) i -= 4;
    const j = Math.min(i + 4, was.length - 4);
    const f = j > i ? Math.max(0, Math.min(1, (at - was[i]!) / (was[j]! - was[i]!))) : 0;
    const mix = (c: number) => was[i + c]! + (was[j + c]! - was[i + c]!) * f;
    setStir(data, 1 + k, mix(1), mix(2) - 0.3, mix(3), (k ? -0.9 : 1.05) * strength);
  });
}
