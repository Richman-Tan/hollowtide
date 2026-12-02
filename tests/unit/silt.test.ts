import { describe, expect, it } from 'vitest';
import { createCamera, lookAt } from '../../src/camera/camera';
import { createSilt, groundUnder, PUFFS, raise, SILT_LIFE, stirSeabed } from '../../src/life/silt';
import sprites from '../../src/shaders/sprites.wgsl';
import { brickAt, rowOf, seabed, topOf } from './seabed';

// a level floor a little under forty metres down, and a cliff standing on it where x is large
const FLOOR = rowOf(-40);
const world = seabed((x, y) => y <= FLOOR || x >= 70);
// (the made-up rock begins part of a voxel under the top of its bricks: the ground is where the search finds it)
const ground = groundUnder(world, 0, topOf(FLOOR) + 1, 0, 2)!;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
let seed = 7;

describe('silt', () => {
  it('lies on ground that faces up, within reach: not on a wall, not in open water', () => {
    expect(Math.abs(ground - topOf(FLOOR))).toBeLessThan(0.45);
    expect(groundUnder(world, 0, ground + 1.2, 0, 1.5)).toBeCloseTo(ground, 1);
    expect(groundUnder(world, 0, ground + 4, 0, 1.5)).toBeNull();
    // beside the cliff, half a metre out from its face and well above the floor: rock within reach, but it is a wall
    const face = brickAt(70) - 2 * 0.75;
    expect(groundUnder(world, face - 0.3, ground + 6, 0, 0.2)).toBeNull();
    // and outside the part of the world the field knows, nothing
    expect(groundUnder(world, 400, ground + 1, 0, 1.5)).toBeNull();
  });

  it('comes up where the water is driven at it, the more the nearer, each puff starting on the ground', () => {
    const count = (height: number) => {
      const silt = createSilt();
      for (let t = 0; t < 1; t += 1 / 60)
        raise(silt, 0, world, t, 1 / 60, 100, 0, ground + height, 0, 1.5, 0.4, 0, 0, random);
      return silt;
    };
    const near = count(0.3);
    const far = count(1.1);
    expect(near.total).toBeGreaterThan(40);
    expect(far.total).toBeGreaterThan(0);
    expect(far.total).toBeLessThan(near.total / 3);
    expect(count(2).total).toBe(0);
    for (let i = 0; i < near.total; i++) {
      const [x, y, z, , vx, vy, vz, own] = near.data.slice(i * 8, i * 8 + 8);
      expect(Math.hypot(x!, z!)).toBeLessThan(0.41);
      expect(Math.abs(y! - ground)).toBeLessThan(0.5);
      expect(vy!).toBeGreaterThan(0); // thrown up, and outwards
      expect(Math.hypot(vx!, vz!)).toBeGreaterThan(0.1);
      expect(own!).toBeLessThan(1);
    }
    expect(sprites).toContain(`const SILT_LIFE = ${SILT_LIFE};`);
  });

  it('a swimmer raises it kicking along the bottom, and none high in the water', () => {
    const swim = (height: number, kick: number, speed: number) => {
      const silt = createSilt();
      const camera = createCamera();
      for (let t = 0; t < 2; t += 1 / 60) {
        lookAt(camera, 0, ground + height, speed * t, 0, ground + height, speed * t + 5);
        stirSeabed(silt, world, camera, t, 1 / 60, kick, 0, 0, speed, random);
      }
      return silt.total;
    };
    expect(swim(0.8, 1, 2)).toBeGreaterThan(40);
    expect(swim(0.8, 0, 0)).toBe(0); // hanging still over it raises nothing
    expect(swim(6, 1, 2)).toBe(0);
    // the ring holds the newest: the oldest make way
    const silt = createSilt();
    raise(silt, 0, world, 0, 1, PUFFS * 2, 0, ground + 0.2, 0, 1.5, 0.4, 0, 0, random);
    expect(silt.total).toBeGreaterThan(PUFFS);
    expect(silt.fresh).toBe(PUFFS);
  });
});
