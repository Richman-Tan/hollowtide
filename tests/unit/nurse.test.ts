import { describe, expect, it } from 'vitest';
import { BODY_VERTEX_BYTES } from '../../src/body/sculpt';
import { createCamera, lookAt } from '../../src/camera/camera';
import {
  BED,
  CLEARED,
  createSleep,
  findRest,
  HAUNTS,
  keepOff,
  NURSES,
  nursesAt,
  standing,
  STIRRED_WITHIN,
} from '../../src/life/nurse';
import type { Patrol } from '../../src/life/patrol';
import { buildShark, SHARK_FLOATS } from '../../src/life/shark';
import { STIRS, Stir, createStirData, setBed } from '../../src/render/stir';
import sharkShader from '../../src/shaders/shark.wgsl';
import solidShader from '../../src/shaders/solid.wgsl';
import { rockDistance } from '../../src/world/collision';
import { brickAt, brickOf, rowOf, seabed } from './seabed';

// A level floor forty-four metres down with a wall of rock along its west side, a few metres west of x = 0; and
// the same floor with no wall at all.
const FLOOR = rowOf(-44);
const WALL = brickOf(0) - 2;
const walled = seabed((x, y) => y <= FLOOR || (x <= WALL && y < FLOOR + 10));
const open = seabed((_, y) => y <= FLOOR);
// (the wall's face, and a place two and a half metres out from it)
let face = brickAt(WALL);
while (rockDistance(walled, face, -40, 0) >= 0) face += 0.05;
const HAUNT: [number, number][] = [[face + 2.5, 0]];
const none = new Float32Array(0);
const everyone = (rest: { lie: Float32Array }) => [0, 1, 2, 3].map((k) => [...rest.lie.subarray(k * 8, k * 8 + 8)]);

describe('where the nurse sharks lie', () => {
  it('is on level sand at the foot of a wall, facing the open water', () => {
    const rest = findRest(walled, none, none, null, HAUNT)!;
    expect(rest).not.toBeNull();
    const [x, y, z, facing, shelter] = rest.at as [number, number, number, number, number];
    expect(Math.hypot(x - HAUNT[0]![0], z)).toBeLessThan(9);
    expect(x - face).toBeGreaterThan(1.5);
    expect(x - face).toBeLessThan(4.6);
    // on the floor: rock just under it, water just over
    expect(rockDistance(walled, x, y - 0.3, z)).toBeGreaterThan(0);
    expect(rockDistance(walled, x, y + 0.3, z)).toBeLessThan(0);
    expect(shelter).toBeGreaterThanOrEqual(3);
    expect(Math.cos(facing)).toBeGreaterThan(0.9); // (the wall is to the west of it)
  });

  it('has four of them in it, within the bed, in water, the last lying on the others', () => {
    const rest = findRest(walled, none, none, null, HAUNT)!;
    const [x, y, z] = rest.at as [number, number, number];
    const all = everyone(rest);
    expect(all).toHaveLength(NURSES);
    for (const [px, py, pz, size] of all as [number, number, number, number][]) {
      expect(Math.hypot(px - x, pz - z)).toBeLessThan(BED - 1);
      expect(size).toBeGreaterThan(1);
      expect(size).toBeLessThan(1.5);
      expect(rockDistance(walled, px, py, pz)).toBeLessThan(0);
    }
    // three with their bellies on the sand (a nurse shark is some 0.14 m from its middle to its belly, sculpted)
    for (const [, py, , size] of all.slice(0, 3) as [number, number, number, number][]) {
      expect(py - y).toBeGreaterThan(0.08 * size);
      expect(py - y).toBeLessThan(0.16 * size);
    }
    expect(all[3]![1]! - Math.max(...all.slice(0, 3).map((one) => one[1]!))).toBeGreaterThan(0.15);
    // and no two of the three in the same place
    for (let a = 0; a < 3; a++)
      for (let b = a + 1; b < 3; b++)
        expect(Math.hypot(all[a]![0]! - all[b]![0]!, all[a]![2]! - all[b]![2]!)).toBeGreaterThan(0.45);
  });

  it('is nowhere on an open floor, which gives no shelter', () => {
    expect(findRest(open, none, none, null, HAUNT)).toBeNull();
  });

  it('is not where kelp stands, nor where a rock too large to clear away does, nor on the reef sharks’ way', () => {
    const first = findRest(walled, none, none, null, HAUNT)!;
    const [x, y, z] = first.at as [number, number, number];
    // a stalk of kelp every three metres along the wall leaves no room
    const kelp: number[] = [];
    for (let kz = -30; kz <= 30; kz += 3) kelp.push(x, y, kz, 20);
    expect(findRest(walled, new Float32Array(kelp), none, null, HAUNT)).toBeNull();
    // a boulder where they lay sends them along the wall, clear of it
    const boulder = new Float32Array([x, y, z, 1.2]);
    const moved = findRest(walled, none, boulder, null, HAUNT)!;
    expect(Math.hypot(moved.at[0]! - x, moved.at[2]! - z)).toBeGreaterThanOrEqual(1.2 + BED);
    // (one floating far overhead is nothing to them)
    expect(findRest(walled, none, new Float32Array([x, y + 20, z, 1.2]), null, HAUNT)!.at).toEqual(first.at);
    // the sharks' circuit running along the foot of the wall leaves no room either
    const way: number[] = [];
    for (let m = -40; m <= 40; m++) way.push(x, y + 2, m, 1);
    const patrol: Patrol = { way: new Float32Array(way), length: 80 };
    expect(findRest(walled, none, none, patrol, HAUNT)).toBeNull();
  });

  it('is looked for at each haunt in turn', () => {
    expect(HAUNTS.length).toBeGreaterThan(2);
    const far: [number, number][] = [[60, 60], ...HAUNT];
    expect(findRest(walled, none, none, null, far)!.at).toEqual(findRest(walled, none, none, null, HAUNT)!.at);
  });
});

describe('what stands on the seabed', () => {
  it('is every rock, sponge and coral too large to be cleared away, and the wreck and the stone tail whatever their scale', () => {
    const one = (x: number, scale: number) => [x, -40, 0, scale, 0, 0, 0, 1, 1, 0, 0, 0];
    const cells = { start: new Uint32Array(0), lo: new Float32Array(0), hi: new Float32Array(0) };
    const set = (...all: number[][]) => ({ instances: new Float32Array(all.flat()), cells });
    const solids: [number, number][] = Array.from({ length: 12 }, () => [0, 0]);
    solids[0] = [0, 2]; // two boulders, a large and a small
    solids[10] = [2, 1]; // the tail
    solids[11] = [3, 1]; // the wreck
    const things = standing({
      solids: {
        instances: new Float32Array([one(1, 1.5), one(2, 0.3), one(3, 1), one(4, 1)].flat()),
        ranges: solids,
      },
      // (the seventh kind of chunk is pebbles)
      chunks: [set(one(5, 0.9), one(6, 0.2)), set(), set(), set(), set(), set(), set(one(7, 5))],
      props: [set(one(8, CLEARED)), set(one(9, CLEARED - 0.01))],
    });
    const found = Array.from({ length: things.length / 4 }, (_, i) => [things[i * 4], things[i * 4 + 3]]);
    expect(found).toEqual([
      [1, 1.5],
      [3, 4],
      [4, 11],
      [5, expect.closeTo(0.9, 5)],
      [8, expect.closeTo(CLEARED, 5)],
    ]);
  });
});

describe('the nurse sharks', () => {
  const rest = findRest(walled, none, none, null, HAUNT)!;
  const [x, y, z] = rest.at as [number, number, number];
  const far = createCamera();
  lookAt(far, x + 30, y + 3, z, x, y, z);
  const near = createCamera();
  lookAt(near, x + 2.6, y + 0.8, z, x, y, z);
  const drawn = (out: Float32Array, k: number) => [...out.subarray(k * SHARK_FLOATS, (k + 1) * SHARK_FLOATS)];

  it('are a shape of their own: broader and lower than a reef shark, as long', () => {
    const reach = (mesh: { vertices: Uint8Array }) => {
      const view = new DataView(mesh.vertices.buffer, mesh.vertices.byteOffset);
      const count = mesh.vertices.length / BODY_VERTEX_BYTES;
      let [wide, high, front, back] = [0, 0, -9, 9];
      for (let i = 0; i < count; i++) {
        const [vx, vy, vz] = [0, 4, 8].map((o) => view.getFloat32(i * BODY_VERTEX_BYTES + o, true)) as [
          number,
          number,
          number,
        ];
        // (the head, ahead of the fins)
        if (vz > 0.45) wide = Math.max(wide, Math.abs(vx));
        high = Math.max(high, vy);
        front = Math.max(front, vz);
        back = Math.min(back, vz);
      }
      return { wide, high, long: front - back, count };
    };
    const [nurse, reef] = [reach(buildShark(true)), reach(buildShark())];
    expect(nurse.count).toBeGreaterThan(4000);
    expect(nurse.count).toBeLessThan(40000);
    expect(nurse.wide).toBeGreaterThan(reef.wide * 1.15);
    expect(nurse.high).toBeLessThan(reef.high * 0.7);
    expect(Math.abs(nurse.long - reef.long)).toBeLessThan(0.12);
  });

  it('lie where they were put while no one is near, their tails barely moving', () => {
    const sleep = createSleep();
    const out = new Float32Array(NURSES * SHARK_FLOATS);
    for (let t = 0; t < 5; t += 0.1) nursesAt(rest, t, 0.1, far, sleep, out);
    expect(sleep.stirred).toBe(0);
    everyone(rest).forEach((lie, k) => {
      const [px, py, pz, size, hx, hy, hz, , , curl, effort, own] = drawn(out, k);
      expect([px, py, pz, size]).toEqual(lie.slice(0, 4));
      expect(Math.hypot(hx!, hz!)).toBeCloseTo(1, 5);
      expect(hy).toBe(0);
      expect(curl).toBeCloseTo(lie[5]!, 5);
      expect(effort).toBeLessThan(0.3);
      // (the shader knows a nurse shark by this)
      expect(own).toBeGreaterThanOrEqual(1);
      expect(own).toBeLessThan(2);
    });
  });

  it('stir when a swimmer comes close, the one on top most, and settle when the swimmer has gone', () => {
    const sleep = createSleep();
    const out = new Float32Array(NURSES * SHARK_FLOATS);
    let [rising, lifted] = [0, 0];
    for (let t = 0; t < 3; t += 1 / 60) {
      nursesAt(rest, t, 1 / 60, near, sleep, out);
      rising = Math.max(rising, sleep.rising);
      lifted = Math.max(lifted, drawn(out, 3)[1]! - rest.lie[3 * 8 + 1]!);
    }
    expect(sleep.stirred).toBeGreaterThan(0.6);
    expect(rising).toBeGreaterThan(0.2);
    // the one on top lifts itself and raises its head; the others only shift
    expect(lifted).toBeGreaterThan(0.08);
    expect(drawn(out, 3)[5]).toBeGreaterThan(0.05);
    expect(drawn(out, 3)[10]).toBeGreaterThan(drawn(out, 0)[10]! * 1.5);
    expect(Math.abs(drawn(out, 0)[1]! - rest.lie[1]!)).toBeLessThan(0.08);
    // a photograph holds them as they are
    const held = sleep.stirred;
    nursesAt(rest, 3, 0, far, sleep, out);
    expect(sleep.stirred).toBe(held);
    for (let t = 3; t < 20; t += 1 / 30) nursesAt(rest, t, 1 / 30, far, sleep, out);
    expect(sleep.stirred).toBeLessThan(0.02);
    expect(sleep.rising).toBe(0);
    expect(STIRRED_WITHIN).toBeGreaterThan(3);
  });

  it('cannot be swum through: a swimmer in the pile is put back beside it, and one beside it is left alone', () => {
    const inside = createCamera();
    lookAt(inside, x + 0.4, y + 0.3, z + 0.2, x, y, z);
    expect(keepOff(inside, rest)).toBe(true);
    expect(Math.hypot(inside.x - x, inside.z - z) + Math.abs(inside.y - y)).toBeGreaterThan(1);
    expect(inside.y).toBeGreaterThan(y);
    expect(keepOff(inside, rest)).toBe(false);
    const beside = createCamera();
    lookAt(beside, x + 2.6, y + 0.8, z, x, y, z);
    expect(keepOff(beside, rest)).toBe(false);
    expect([beside.x, beside.y, beside.z]).toEqual([x + 2.6, y + 0.8, z]);
    // (right in the middle of it there is still a way out: up)
    const middle = createCamera();
    lookAt(middle, x, y + 0.1, z, x + 1, y, z);
    expect(keepOff(middle, rest)).toBe(true);
    expect(middle.y - y).toBeGreaterThan(0.9);
  });

  it('have a bed the shaders are told of, and the same numbers there as here', () => {
    const data = createStirData();
    expect(data.length).toBe(Stir.size / 4);
    setBed(data, 1, 2, 3, BED);
    expect([...data.subarray(STIRS * 4, STIRS * 4 + 4)]).toEqual([1, 2, 3, BED]);
    expect(solidShader).toContain(`const CLEARED = ${String(CLEARED).replace(/^0/, '')};`);
    expect(sharkShader).toContain('let nurse = step(1., v.motion.w);');
  });
});
