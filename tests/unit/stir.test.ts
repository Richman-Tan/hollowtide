import { describe, expect, it } from 'vitest';
import { createCamera, lookAt } from '../../src/camera/camera';
import { struct } from '../../src/gpu/struct';
import { createStirData, createWake, OWN_STIRS, setStir, Stir, STIRS, swimmerStirs } from '../../src/render/stir';
import creatures from '../../src/shaders/creatures.wgsl';

describe('what stirs the water', () => {
  it('is eight places and reaches in a row and the bed after them, laid out as the shaders read them', () => {
    expect(Stir.size).toBe(STIRS * 16 + 16);
    expect(Stir.offset).toEqual({ things: 0, bed: STIRS * 16 });
    expect(Stir.wgsl).toContain(`things: array<vec4f, ${STIRS}>`);
    // (a row of vectors is laid out as one vector after another, and what follows it starts on a boundary)
    const mixed = struct('Mixed', { a: 'f32', row: 'array<vec4f, 3>', b: 'f32' });
    expect(mixed.offset).toEqual({ a: 0, row: 16, b: 64 });
    expect(mixed.size).toBe(80);
    const data = createStirData();
    setStir(data, 5, 1, 2, 3, 4);
    expect([...data.slice(20, 24)]).toEqual([1, 2, 3, 4]);
    expect(creatures).toContain(`const OWN_STIRS = ${OWN_STIRS}u; const STIRS = ${STIRS}u;`);
  });

  const swim = (seconds: number, speed: number, from = 0) => {
    const data = createStirData();
    const wake = createWake();
    const camera = createCamera();
    let most = 0;
    for (let t = 0; t <= seconds; t += 1 / 60) {
      lookAt(camera, 0, -20, from + speed * t, 0, -20, from + speed * t + 5);
      const before = [...data];
      swimmerStirs(data, wake, camera, t);
      if (t > 0) for (let i = 0; i < 12; i++) if (i % 4 !== 3) most = Math.max(most, Math.abs(data[i]! - before[i]!));
    }
    return { data, wake, camera, most };
  };

  it('the swimmer is three of them: the chest, and where they were a moment ago and a moment before', () => {
    const { data, most } = swim(3, 2);
    const z = 6; // where the eye is after three seconds at two metres a second
    expect(data[2]!).toBeCloseTo(z + 0.25, 1);
    // the body trails behind: 0.4 s and 0.95 s of swimming back, a little lower than the eye
    expect(data[6]!).toBeCloseTo(z - 0.8, 1);
    expect(data[10]!).toBeCloseTo(z - 1.9, 1);
    expect(data[5]!).toBeLessThan(-20.2);
    // the first two push, the last draws in (which is the plants springing back past where they stood)
    expect(data[3]!).toBeGreaterThan(1);
    expect(data[7]!).toBeGreaterThan(0.9);
    expect(data[11]!).toBeLessThan(-0.5);
    // and none of them ever moves faster than the swimmer does: nothing jumps
    expect(most).toBeLessThan((2 / 60) * 1.6);
  });

  it('a swimmer at rest has all three in one place, and a jump forgets the wake', () => {
    const still = swim(3, 0);
    expect(still.data[6]!).toBeCloseTo(0, 5);
    expect(still.data[10]!).toBeCloseTo(0, 5);
    const { data, wake, camera } = swim(2, 2);
    lookAt(camera, 60, -30, 60, 60, -30, 65);
    swimmerStirs(data, wake, camera, 2.02);
    expect(data[4]!).toBeCloseTo(60, 5);
    expect(data[8]!).toBeCloseTo(60, 5);
    expect(data[10]!).toBeCloseTo(60, 5);
    // with no swimmer in the water (the tour, the opening) they are there with no reach: nothing answers
    swimmerStirs(data, wake, camera, 2.04, 0);
    expect([data[3], data[7], data[11]].map(Math.abs)).toEqual([0, 0, 0]);
  });
});
