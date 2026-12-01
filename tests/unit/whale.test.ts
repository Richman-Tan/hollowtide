import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY_VERTEX_BYTES } from '../../src/body/sculpt';
import { createCamera, lookAt } from '../../src/camera/camera';
import {
  buildWhale,
  chartPassage,
  EVERY,
  FIRST_AFTER,
  HALL,
  inTheWay,
  keepOut,
  MOUTH,
  WHALE_EYE,
  WHALE_FLOATS,
  WHALE_SHOULDER,
  WHALE_SIZE,
  WHALE_SPEED,
  WHALE_STOCK,
  whaleAt,
} from '../../src/life/whale';
import { ALL_ROCK, COLLISION_BRICKS, COLLISION_OFFSET, type CollisionField } from '../../src/world/collision';
import { NY, ORIGIN_X, VOXEL } from '../../src/world/grid';

/** A world that is water everywhere but where `rock` says (by brick: four voxels each way). */
function field(rock: (x: number, y: number, z: number) => boolean = () => false): CollisionField {
  const index = new Uint16Array(COLLISION_BRICKS * (NY / 4) * COLLISION_BRICKS);
  for (let z = 0; z < COLLISION_BRICKS; z++)
    for (let y = 0; y < NY / 4; y++)
      for (let x = 0; x < COLLISION_BRICKS; x++)
        if (rock(x, y, z)) index[x + COLLISION_BRICKS * (y + (NY / 4) * z)] = ALL_ROCK;
  return { index, bricks: new Int8Array(0) };
}
const wgsl = (v: readonly number[]) =>
  `vec3f(${v
    .map((n) =>
      String(n)
        .replace(/^(-?)0\./, '$1.')
        .replace(/^(-?\d+)$/, '$1.'),
    )
    .join(', ')})`;
const mesh = buildWhale();
const NO_KELP = new Float32Array(0);
/** where the middle of a brick is, along x or z, in metres */
const at = (brick: number) => (brick * 4 + 2 + COLLISION_OFFSET) * VOXEL + ORIGIN_X;

describe('the whale', () => {
  it("is one shape of a whale's size, the same on both sides, with fins and flukes the shader can move", () => {
    const count = mesh.vertices.length / BODY_VERTEX_BYTES;
    expect(count).toBeGreaterThan(8000);
    expect(count).toBeLessThan(40000);
    const view = new DataView(mesh.vertices.buffer, mesh.vertices.byteOffset);
    const [min, max] = [
      [9, 9, 9],
      [-9, -9, -9],
    ];
    const limbs = [0, 0, 0];
    let sum = 0;
    let back = 0;
    for (let i = 0; i < count; i++) {
      // (her back, amidships: the body itself, and not only what is joined on to it)
      if (Math.abs(view.getFloat32(i * BODY_VERTEX_BYTES + 8, true) - 1) < 0.5)
        back = Math.max(back, view.getFloat32(i * BODY_VERTEX_BYTES + 4, true));
      for (let k = 0; k < 3; k++) {
        const v = view.getFloat32(i * BODY_VERTEX_BYTES + k * 4, true);
        min[k] = Math.min(min[k]!, v);
        max[k] = Math.max(max[k]!, v);
        if (k === 0) sum += v;
      }
      limbs[view.getUint8(i * BODY_VERTEX_BYTES + 16)]!++;
    }
    // thirteen metres long, eight across the fins, and nothing cut off by the box she was sculpted in
    expect(back).toBeGreaterThan(1.4);
    expect(back).toBeLessThan(1.8);
    expect(max[2]! - min[2]!).toBeGreaterThan(12);
    expect(max[2]! - min[2]!).toBeLessThan(13.3);
    expect(max[0]! - min[0]!).toBeGreaterThan(7.6);
    expect(max[0]!).toBeLessThan(4.45);
    expect(min[1]!).toBeGreaterThan(-2.7);
    expect(Math.abs(sum / count)).toBeLessThan(0.02);
    expect(limbs[1]).toBeGreaterThan(500); // the long fins
    expect(limbs[2]).toBeGreaterThan(200); // the flukes
    expect(limbs[0]).toBeGreaterThan(limbs[1]! + limbs[2]!);
    expect(mesh.indices.length % 3).toBe(0);
  });

  it('is moved by a shader that has the numbers she was sculpted with', () => {
    const shader = readFileSync('src/shaders/whale.wgsl', 'utf8');
    expect(shader).toContain(`const SHOULDER = ${wgsl(WHALE_SHOULDER)};`);
    expect(shader).toContain(`const STOCK = ${wgsl(WHALE_STOCK)};`);
    expect(shader).toContain(`const EYE = ${wgsl(WHALE_EYE)};`);
    expect(shader).toContain(
      `const MOUTH = array<f32, 5>(${MOUTH.map((n) => String(n).replace(/^0\./, '.')).join(', ')});`,
    );
  });

  it('has a way in under the surface, down round the hall and out again, a metre at a time and never a sharp turn', () => {
    const open = chartPassage(field(), NO_KELP)!;
    // 125 m in, three times round a circle of ten metres going down and up, 125 m out
    expect(open.length).toBeGreaterThan(430);
    expect(open.length).toBeLessThan(460);
    expect(open.way.length).toBe((open.length + 1) * 3);
    expect(open.hall[0]).toBeGreaterThan(120);
    expect(open.hall[1] - open.hall[0]).toBeGreaterThan(185);
    let lowest = 0;
    for (let i = 3; i < open.way.length - 3; i += 3) {
      const a = [
        open.way[i]! - open.way[i - 3]!,
        open.way[i + 1]! - open.way[i - 2]!,
        open.way[i + 2]! - open.way[i - 1]!,
      ];
      const b = [
        open.way[i + 3]! - open.way[i]!,
        open.way[i + 4]! - open.way[i + 1]!,
        open.way[i + 5]! - open.way[i + 2]!,
      ];
      expect(Math.hypot(...a)).toBeGreaterThan(0.9);
      expect(Math.hypot(...a)).toBeLessThan(1.1);
      expect((a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!) / (Math.hypot(...a) * Math.hypot(...b))).toBeGreaterThan(
        0.99,
      );
      lowest = Math.min(lowest, open.way[i + 1]!);
      // never further from the middle of the hall than her circle, while she is in it
      const m = i / 3;
      if (m > open.hall[0] && m < open.hall[1])
        expect(Math.hypot(open.way[i]! - HALL[0], open.way[i + 2]! - HALL[1])).toBeLessThan(10.6);
    }
    expect(lowest).toBeCloseTo(-30, 0);
    // she comes and goes just under the surface, from beyond what the water lets anyone see
    expect(open.way[1]).toBeCloseTo(-2.7, 5);
    expect(open.way[open.way.length - 2]).toBeCloseTo(-2.7, 5);
    expect(Math.hypot(open.way[0]! - HALL[0], open.way[2]! - HALL[1])).toBeGreaterThan(120);
  });

  it('takes the heading with no rock in it and the least kelp, and stays away where the hall is not hers', () => {
    const east = chartPassage(field(), NO_KELP)!; // nothing anywhere: the first heading tried
    expect(east.way[3]! - east.way[0]!).toBeCloseTo(1, 3);
    // kelp to the surface across that way in: she comes in on another heading
    const kelp: number[] = [];
    for (let z = 0; z < 50; z += 2) kelp.push(-60, -44, z, 44);
    const round = chartPassage(field(), new Float32Array(kelp))!;
    expect(inTheWay(field(), new Float32Array(kelp), round)).toEqual([]);
    expect(inTheWay(field(), new Float32Array(kelp), east).length).toBeGreaterThan(2);
    expect(Math.abs(round.way[3]! - round.way[0]! - 1)).toBeGreaterThan(0.01);
    // kelp standing in the hall itself, or a rock in the middle of it: there is no room to circle, and she does not come
    const inHall = new Float32Array([HALL[0] + 9, -44, HALL[1], 30]);
    expect(chartPassage(field(), inHall)).toBeNull();
    const pillar = field((x, _y, z) => Math.abs(at(x) - HALL[0]) < 14 && Math.abs(at(z) - HALL[1]) < 14);
    expect(chartPassage(pillar, NO_KELP)).toBeNull();
    // rock standing to the surface all round the hall but for a gap: she finds the gap, or does not come
    const walled = field(
      (x, _y, z) => Math.hypot(at(x) - HALL[0], at(z) - HALL[1]) > 40 && Math.abs(at(z) - HALL[1]) > 20,
    );
    const through = chartPassage(walled, NO_KELP);
    if (through) expect(inTheWay(walled, NO_KELP, through)).toEqual([]);
  });

  it('sets out half a minute after the first dive, goes at her pace, and comes back the other way the next time', () => {
    const passage = chartPassage(field(), NO_KELP)!;
    const camera = createCamera();
    lookAt(camera, 0, -42, 90, 0, -42, 0);
    const out = new Float32Array(WHALE_FLOATS * 2);
    expect(whaleAt(passage, FIRST_AFTER - 1, 0, camera, out)).toBeNull();
    const start = whaleAt(passage, FIRST_AFTER, 0, camera, out)!;
    expect(Math.hypot(start[0]! - HALL[0], start[2]! - HALL[1])).toBeGreaterThan(120);
    const later = whaleAt(passage, FIRST_AFTER + 20, 20, camera, new Float32Array(WHALE_FLOATS * 2))!;
    // (to within the surge of a stroke)
    expect(
      Math.abs(Math.hypot(later[0]! - start[0]!, later[1]! - start[1]!, later[2]! - start[2]!) - 20 * WHALE_SPEED),
    ).toBeLessThan(1);
    expect(later[3]).toBeGreaterThan(0.9); // heading east
    const crossing = passage.length / WHALE_SPEED;
    expect(whaleAt(passage, FIRST_AFTER + crossing + 1, 0, camera, out)).toBeNull();
    expect(crossing).toBeLessThan(EVERY - 120); // and is gone a good while before she comes again
    const back = whaleAt(passage, FIRST_AFTER + EVERY + 20, 0, camera, out)!;
    expect(back[0]).toBeGreaterThan(60);
    expect(back[3]).toBeLessThan(-0.9); // heading west
    // At the bottom of her circling she is rolling right over; the calf is to her side and behind her long fin,
    // smaller, heading the same way, and never inside her.
    const middle = whaleAt(passage, FIRST_AFTER + crossing / 2, 7, camera, out)!;
    expect(middle[1]).toBeLessThan(-27);
    expect(Math.abs(out[7]!)).toBeGreaterThan(2);
    expect(out[3]).toBeCloseTo(WHALE_SIZE, 6);
    for (let t = 0; t < 60; t += 1.7) {
      const her = whaleAt(passage, FIRST_AFTER + crossing / 2 - 30 + t, t, camera, out)!;
      const calf = [...out.slice(WHALE_FLOATS, WHALE_FLOATS + 8)];
      const [ox, oy, oz] = [calf[0]! - her[0]!, calf[1]! - her[1]!, calf[2]! - her[2]!];
      const behind = ox * her[3]! + oy * her[4]! + oz * her[5]!;
      const beside = Math.hypot(ox - her[3]! * behind, oz - her[5]! * behind);
      expect(beside).toBeGreaterThan(2.4);
      expect(behind).toBeLessThan(-1.5);
      expect(Math.hypot(ox, oy, oz)).toBeLessThan(7);
      expect(calf[3]).toBeLessThan(0.5);
      expect([calf[4], calf[5], calf[6]]).toEqual([out[4], out[5], out[6]]);
    }
    // she strokes harder climbing than gliding down, and wanders off her line only where there is room
    const down = whaleAt(passage, FIRST_AFTER + (passage.hall[0] + 40) / WHALE_SPEED, 0, camera, out)!;
    const effortDown = out[9]!;
    whaleAt(passage, FIRST_AFTER + (passage.hall[1] - 40) / WHALE_SPEED, 0, camera, out);
    expect(out[9]).toBeGreaterThan(effortDown + 0.2);
    expect(down[4]).toBeLessThan(-0.1);
    const onHerWay = (t: number) => whaleAt(passage, FIRST_AFTER + 20, t, camera, out)!;
    expect(onHerWay(3)[1]).toBeCloseTo(onHerWay(11)[1]!, 6);
  });

  it('leans a little towards a swimmer who is near, and cannot be swum through', () => {
    const passage = chartPassage(field(), NO_KELP)!;
    const out = new Float32Array(WHALE_FLOATS * 2);
    const camera = createCamera();
    lookAt(camera, 0, -60, 90, 0, -60, 0);
    const since = FIRST_AFTER + 20; // on her way in, on a straight course
    const her = whaleAt(passage, since, 0, camera, out)!;
    expect(out[7]).toBeCloseTo(0, 5); // nobody near, and no turn: level
    // her right side (she heads east here: her right is to the south, +z)
    for (const [side, sign] of [
      [6, 1],
      [-6, -1],
    ] as const) {
      lookAt(camera, her[0]!, her[1]!, her[2]! + side, her[0]!, her[1]!, her[2]!);
      whaleAt(passage, since, 0, camera, out);
      expect(Math.sign(out[7]!)).toBe(sign);
      expect(Math.abs(out[7]!)).toBeLessThanOrEqual(0.4);
    }
    // inside her: put outside, the nearest way; beside her: left alone
    lookAt(camera, her[0]! + 1, her[1]! + 0.5, her[2]! + 0.3, her[0]! + 9, her[1]!, her[2]!);
    expect(keepOut(camera, her)).toBe(true);
    const spine = (k: number) => [her[0]! + her[3]! * k, her[1]! + her[4]! * k, her[2]! + her[5]! * k];
    const k = (camera.x - her[0]!) * her[3]! + (camera.y - her[1]!) * her[4]! + (camera.z - her[2]!) * her[5]!;
    const [sx, sy, sz] = spine(k);
    expect(Math.hypot(camera.x - sx!, camera.y - sy!, camera.z - sz!)).toBeCloseTo(2.5, 1);
    expect(camera.y).toBeGreaterThan(her[1]!); // out the side they were nearest: upwards
    lookAt(camera, her[0]!, her[1]! + 3, her[2]!, her[0]!, her[1]!, her[2]!);
    expect(keepOut(camera, her)).toBe(false);
  });
});
