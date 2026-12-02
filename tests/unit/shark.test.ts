import { describe, expect, it } from 'vitest';
import { BODY_VERTEX_BYTES } from '../../src/body/sculpt';
import { createCamera, lookAt } from '../../src/camera/camera';
import { chartPatrol, floorAt, patrolAt, STRAY, type Patrol } from '../../src/life/patrol';
import {
  buildShark,
  createShoal,
  gone,
  NOTICE,
  SHARK_EYE,
  SHARK_FLOATS,
  SHARK_GILLS,
  SHARK_LENGTH,
  SHARK_NOSE,
  SHARK_SPEED,
  SHARK_STOCK,
  SHARKS,
  sharksAt,
} from '../../src/life/shark';
import { kelpNear, kelpSquares } from '../../src/life/turtle';
import shader from '../../src/shaders/shark.wgsl';
import { openWater } from '../../src/world/jellies';
import { brickOf, rowOf, seabed } from './seabed';

// A level floor forty-four metres down with a block of rock standing on the middle of it, and four places
// round the block; and the same with a wall right across, which no shark gets round.
const FLOOR = rowOf(-44);
const block = (x: number, z: number) => Math.abs(x - brickOf(0)) < 3 && Math.abs(z - brickOf(0)) < 3;
const world = seabed((x, y, z) => y <= FLOOR || (block(x, z) && y < FLOOR + 6));
const walled = seabed((x, y, z) => y <= FLOOR || z === brickOf(0));
const SQUARE: [number, number][] = [
  [24, 24],
  [24, -24],
  [-24, -24],
  [-24, 24],
];
// three stalks of kelp standing right where the straight way from the first place to the second runs
const floor = floorAt(world, 24, 0);
const kelp = new Float32Array([24, floor, 6, 20, 24.4, floor, -2, 20, 23.7, floor, -9, 20]);
const wgsl = (v: readonly number[]) =>
  v
    .map((n) =>
      String(n)
        .replace(/^(-?)0\./, '$1.')
        .replace(/^(-?\d+)$/, '$1.'),
    )
    .join(', ');

describe('the reef sharks', () => {
  it('are one shape a little over a metre and a half long, the same on both sides, with fins whose tips the shader can find', () => {
    const mesh = buildShark();
    const count = mesh.vertices.length / BODY_VERTEX_BYTES;
    expect(count).toBeGreaterThan(4000);
    expect(count).toBeLessThan(40000);
    const view = new DataView(mesh.vertices.buffer, mesh.vertices.byteOffset);
    let [front, back, sum, highest, tips, tail] = [-9, 9, 0, 0, 0, 0];
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [0, 4, 8].map((o) => view.getFloat32(i * BODY_VERTEX_BYTES + o, true)) as [
        number,
        number,
        number,
      ];
      [front, back, sum] = [Math.max(front, z), Math.min(back, z), sum + x];
      const [limb, along, share] = [16, 17, 18].map((o) => view.getUint8(i * BODY_VERTEX_BYTES + o)) as [
        number,
        number,
        number,
      ];
      // the top of the first dorsal fin is the highest thing on it, and far out along a fin
      if (y > highest && limb === 1) [highest, tips] = [y, along];
      if (limb === 2 && share > 200) tail++;
      if (limb === 0) expect(along).toBe(0);
    }
    expect(front).toBeCloseTo(SHARK_NOSE, 1);
    expect(front - back).toBeGreaterThan(SHARK_LENGTH - 0.08);
    expect(front - back).toBeLessThan(SHARK_LENGTH + 0.04);
    expect(Math.abs(sum / count)).toBeLessThan(0.002);
    expect(highest).toBeGreaterThan(0.3);
    expect(tips).toBeGreaterThan(215);
    expect(tail).toBeGreaterThan(100);
    // the shader has the same numbers
    expect(shader).toContain(`const LENGTH = ${SHARK_LENGTH};`);
    expect(shader).toContain(`const NOSE = ${wgsl([SHARK_NOSE])};`);
    expect(shader).toContain(`const STOCK = vec3f(${wgsl(SHARK_STOCK)});`);
    expect(shader).toContain(`const EYE = vec3f(${wgsl(SHARK_EYE)});`);
    expect(shader).toContain(`const GILLS = vec2f(${wgsl(SHARK_GILLS)});`);
  });

  const circuit = chartPatrol(world, kelp, SQUARE)!;

  it('have a circuit: a closed way by the places given, a metre to a step, off the rock, the floor and the kelp', () => {
    expect(circuit).not.toBeNull();
    const { way, length } = circuit;
    // (round a square of forty-eight metres, with its corners cut)
    expect(length).toBeGreaterThan(140);
    expect(length).toBeLessThan(200);
    expect([...way.slice(length * 4)]).toEqual([...way.slice(0, 4)]);
    const squares = kelpSquares(kelp);
    let wide = 0;
    for (let m = 0; m < length; m++) {
      const [x, y, z, room, nx, ny, nz] = way.slice(m * 4, m * 4 + 7);
      expect(Math.hypot(nx! - x!, ny! - y!, nz! - z!)).toBeGreaterThan(0.8);
      expect(Math.hypot(nx! - x!, ny! - y!, nz! - z!)).toBeLessThan(1.2);
      expect(openWater(world, x!, y!, z!, 0.5, 0.4)).toBe(true);
      expect(kelpNear(kelp, squares, x!, y!, z!, 0.6)).toBe(-1);
      expect(y! - floor).toBeGreaterThan(1.2);
      expect(y! - floor).toBeLessThan(3);
      expect(room).toBeGreaterThanOrEqual(0);
      expect(room).toBeLessThanOrEqual(STRAY);
      if (room === STRAY) wide++;
    }
    // most of it is open water, with all the room a shark takes
    expect(wide).toBeGreaterThan(length * 0.7);
    // it goes round the block, not through it: by every one of the four places, within a few metres
    for (const [px, pz] of SQUARE) {
      let nearest = 99;
      for (let m = 0; m < length; m++) nearest = Math.min(nearest, Math.hypot(way[m * 4]! - px, way[m * 4 + 2]! - pz));
      expect(nearest).toBeLessThan(9);
    }
  });

  it('have none where there is no way round, and say what stood in the way', () => {
    const said: string[] = [];
    expect(chartPatrol(walled, kelp, SQUARE, (what) => said.push(what))).toBeNull();
    expect(said.join()).toMatch(/no way on from place/);
    // nor where a place given is in the rock
    expect(
      chartPatrol(
        seabed(() => true),
        kelp,
        SQUARE,
        (what) => said.push(what),
      ),
    ).toBeNull();
    expect(said.join()).toMatch(/no floor to swim over near place 0/);
  });

  it('a place on the circuit is found for any number of metres, round and round, with the way it runs there', () => {
    const [a, b, h] = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const room = patrolAt(circuit, 12.5, a, h);
    expect(Math.hypot(h[0]!, h[1]!, h[2]!)).toBeCloseTo(1, 6);
    expect(room).toBeGreaterThanOrEqual(0);
    patrolAt(circuit, 12.5 + circuit.length * 3, b, h);
    for (let k = 0; k < 3; k++) expect(b[k]!).toBeCloseTo(a[k]!, 3);
    patrolAt(circuit, 12.5 - circuit.length, b, h);
    for (let k = 0; k < 3; k++) expect(b[k]!).toBeCloseTo(a[k]!, 3);
    // and it does not jump where the last metre meets the first
    patrolAt(circuit, circuit.length - 0.01, a, h);
    patrolAt(circuit, 0.01, b, h);
    expect(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!)).toBeLessThan(0.05);
  });

  const far = () => {
    const camera = createCamera();
    lookAt(camera, 0, -5, 120, 0, -5, 130);
    return camera;
  };
  const lap = (patrol: Patrol) => patrol.length / SHARK_SPEED;

  it('go round it for good: always forward, two together and one half a lap away, now and then one in a burst', () => {
    const [was, now] = [
      [0, 0],
      [0, 0],
    ];
    for (let i = 0; i < SHARKS; i++) {
      let fastest = 0;
      for (let t = 0; t < 400; t += 0.1) {
        gone(i, t, circuit.length, was);
        gone(i, t + 0.1, circuit.length, now);
        // what it says of its speed is how fast it is going
        expect((now[0]! - was[0]!) / 0.1).toBeGreaterThan(SHARK_SPEED * 0.7);
        expect(Math.abs((now[0]! - was[0]!) / 0.1 - (was[1]! + now[1]!) / 2)).toBeLessThan(0.25);
        fastest = Math.max(fastest, was[1]!);
      }
      expect(fastest).toBeGreaterThan(SHARK_SPEED * 2);
      expect(fastest).toBeLessThan(SHARK_SPEED * 4);
    }
    for (let t = 0; t < 400; t += 1.7) {
      const [first, second, third] = [0, 1, 2].map((i) => gone(i, t, circuit.length, [])[0]!) as [
        number,
        number,
        number,
      ];
      expect(first - second).toBeGreaterThan(1.3);
      expect(first - second).toBeLessThan(6.7);
      // (but for the metres a burst puts between them for a while)
      expect(Math.abs(third - first - circuit.length / 2)).toBeLessThan(7.5);
    }
  });

  it('are in the water of their circuit at every moment of a lap, heading somewhere, never in one another', () => {
    const out = new Float32Array(SHARKS * SHARK_FLOATS);
    const shoal = createShoal();
    const camera = far();
    const [centre, heading] = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    let closest = 99;
    for (let t = 0; t < lap(circuit) * 1.2; t += 0.25) {
      sharksAt(circuit, t, 0.25, camera, shoal, out);
      for (let i = 0; i < SHARKS; i++) {
        const [x, y, z, size, hx, hy, hz, roll, beat, turn, effort] = out.slice(
          i * SHARK_FLOATS,
          i * SHARK_FLOATS + 11,
        );
        for (const v of [x, y, z, roll, beat, turn, effort]) expect(Number.isFinite(v)).toBe(true);
        expect(Math.hypot(hx!, hy!, hz!)).toBeCloseTo(1, 4);
        expect(size).toBeGreaterThan(0.9);
        expect(Math.abs(turn!)).toBeLessThanOrEqual(1);
        expect(effort).toBeGreaterThanOrEqual(0.8);
        // no rock where it is, and it is no further from the middle of the way than a shark strays
        expect(openWater(world, x!, y!, z!, 0.2, 0.2)).toBe(true);
        const metres = gone(i, t, circuit.length, [])[0]!;
        patrolAt(circuit, metres, centre, heading);
        expect(Math.hypot(x! - centre[0]!, z! - centre[2]!)).toBeLessThan(STRAY + 0.01);
        expect(Math.abs(y! - centre[1]!)).toBeLessThan(0.75);
        expect(shoal.where[i]![0]).toBeCloseTo(x!, 3);
        expect(shoal.where[i]![2]).toBeCloseTo(z!, 3);
        for (let j = 0; j < i; j++) {
          const other = out.slice(j * SHARK_FLOATS, j * SHARK_FLOATS + 3);
          closest = Math.min(closest, Math.hypot(x! - other[0]!, y! - other[1]!, z! - other[2]!));
        }
      }
      // far from the swimmer nothing is remembered
      expect(shoal.hurried).toEqual([0, 0, 0]);
    }
    expect(closest).toBeGreaterThan(0.9);
  });

  it('take notice of a swimmer in their way: they pass further off than they would have, and faster', () => {
    const pass = (noticing: boolean) => {
      const out = new Float32Array(SHARKS * SHARK_FLOATS);
      const shoal = createShoal();
      const camera = createCamera();
      // the swimmer waits where the first shark will be in twelve seconds, on the middle of its lane
      const there = [0, 0, 0];
      patrolAt(circuit, gone(0, 12, circuit.length, [])[0]!, there, [0, 0, 0]);
      lookAt(camera, there[0]! + 0.5, there[1]! - 0.2, there[2]!, there[0]!, there[1]!, there[2]! + 5);
      let nearest = 99;
      for (let t = 0; t < 24; t += 1 / 30) {
        sharksAt(circuit, t, noticing ? 1 / 30 : 0, camera, shoal, out);
        nearest = Math.min(nearest, Math.hypot(out[0]! - camera.x, out[1]! - camera.y, out[2]! - camera.z));
      }
      return { nearest, hurried: shoal.hurried[0]! };
    };
    const [calm, wary] = [pass(false), pass(true)];
    expect(calm.nearest).toBeLessThan(1.2);
    expect(calm.hurried).toBe(0);
    expect(wary.nearest).toBeGreaterThan(calm.nearest + 0.5);
    expect(wary.hurried).toBeGreaterThan(1);
    expect(NOTICE).toBeGreaterThan(4);
  });
});
