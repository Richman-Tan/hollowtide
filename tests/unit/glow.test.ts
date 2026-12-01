import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCamera, lookAt } from '../../src/camera/camera';
import { createGlow, spark, SPARK_LIFE, SPARKS, stir, stirLife, stirSwimmer } from '../../src/life/glow';
import { mantaAt } from '../../src/life/whereabouts';

/** numbers in 0..1, the same every time */
const dice = () => {
  let seed = 12345;
  return () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
};

describe('the glow', () => {
  it('begins as a ring of sparks that all burnt out long ago, the whole of it still to be sent', () => {
    const glow = createGlow();
    expect(glow.data.length).toBe(SPARKS * 8);
    for (let i = 3; i < glow.data.length; i += 8) expect(glow.data[i]).toBeLessThan(-1e8);
    expect(glow.fresh).toBe(SPARKS);
    // and the shader gives a spark the life this file says it has
    expect(readFileSync('src/shaders/sprites.wgsl', 'utf8')).toContain(`const SPARK_LIFE = ${SPARK_LIFE};`);
  });

  it('a spark is put down where and when it was let go, and the oldest make way', () => {
    const glow = createGlow();
    glow.fresh = 0;
    const random = dice();
    spark(glow, 7.5, 1, 2, 3, 0.1, 0.2, 0.3, random);
    expect([...glow.data.slice(0, 7)].map((v) => +v.toFixed(3))).toEqual([1, 2, 3, 7.5, 0.1, 0.2, 0.3]);
    expect(glow.data[7]).toBeGreaterThanOrEqual(0);
    expect(glow.data[7]).toBeLessThan(1);
    expect([glow.next, glow.fresh, glow.latest]).toEqual([1, 1, 7.5]);
    for (let i = 0; i < SPARKS + 5; i++) spark(glow, 9, 0, 0, 0, 0, 0, 0, random);
    expect([glow.next, glow.fresh]).toEqual([6, SPARKS]); // round the ring once, and never more new than there are
    expect(glow.total).toBe(SPARKS + 6); // (the count of all that were ever let go does not go round with it)
    expect(glow.data[3]).toBe(9);
  });

  it('what is stirred comes at its rate, parts of a spark carried from frame to frame', () => {
    const glow = createGlow();
    const random = dice();
    let made = 0;
    for (let frame = 0; frame < 600; frame++)
      made += stir(glow, 0, frame / 60, 1 / 60, 25, 0, -20, 0, 0.3, 0.2, random);
    expect(made).toBe(250); // 25 a second for ten seconds, though no frame is owed half a spark
    // scattered about the place, and no further
    for (let i = 0; i < made; i++) {
      expect(Math.abs(glow.data[i * 8]!)).toBeLessThanOrEqual(0.3);
      expect(Math.abs(glow.data[i * 8 + 1]! + 20)).toBeLessThanOrEqual(0.3);
    }
    expect(stir(glow, 1, 0, 0, 1000, 0, 0, 0, 1, 1, random)).toBe(0); // no time, no sparks
  });

  it('the swimmer stirs it with the pull of a stroke, a little by sculling, with the fins and the scooter', () => {
    const camera = createCamera();
    lookAt(camera, 0, -20, 0, 0, -20, -10);
    const hands = [
      { wrist: [0.25, -0.2, -0.5], fingers: [0, 0, -0.18] },
      { wrist: [-0.25, -0.2, -0.5], fingers: [0, 0, -0.18] },
    ];
    const run = (pull: number, scull: number, kick: number, wash: number, speed = 0) => {
      const glow = createGlow();
      const random = dice();
      for (let frame = 0; frame < 60; frame++)
        stirSwimmer(glow, camera, frame / 60, 1 / 60, hands, pull, scull, kick, wash, speed, 0.6, random);
      return [glow.next, glow.byHand];
    };
    const [resting] = run(0, 0, 0, 0);
    const [pulling, byHand] = run(1, 0, 0, 0);
    const [sculling] = run(0, 1, 0, 0);
    const [kicking, byFin] = run(0, 0, 1, 0);
    const [riding] = run(0, 0, 0, 1);
    expect(resting).toBe(0);
    expect(pulling).toBeGreaterThan(300);
    expect(byHand).toBe(pulling); // the hands' own are counted: the logbook wants them
    expect(sculling).toBeGreaterThan(10);
    expect(sculling).toBeLessThan(pulling / 8);
    expect(kicking).toBeGreaterThan(40);
    expect(byFin).toBe(0);
    expect(riding).toBeGreaterThan(250);
    // going through the water lights it ahead, the faster the more, up to a limit; and a swimmer who is not
    // going anywhere, or has no body in view, lights none that way or with hands they have not got
    const [swimming, bySwimming] = run(0, 0, 0, 0, 7);
    const [racing] = run(0, 0, 0, 0, 26);
    expect(swimming).toBeGreaterThan(200);
    expect(swimming).toBeLessThan(260);
    expect(bySwimming).toBe(0);
    expect(racing).toBeGreaterThan(550); // 560 a second at the most
    expect(racing).toBeLessThanOrEqual(560);
    const gliding = createGlow();
    for (let frame = 0; frame < 60; frame++)
      stirSwimmer(gliding, camera, frame / 60, 1 / 60, [], 1, 1, 0, 0, 0, 0.6, dice());
    expect(gliding.next).toBe(0);
    // a hand's sparks begin ahead of the eye, about where the hand is seen, and go outwards from the middle
    const glow = createGlow();
    stirSwimmer(glow, camera, 0, 0.1, hands, 1, 0, 0, 0, 0, 0.6, dice());
    expect(glow.data[2]).toBeLessThan(-0.3);
    expect(glow.data[2]).toBeGreaterThan(-1.2);
    expect(Math.sign(glow.data[4]!)).toBe(Math.sign(glow.data[0]!)); // the right hand's to the right
  });

  it('animals stir it where the swimmer is near enough to see, and not out of sight', () => {
    const manta = [0, -20, 0, 10, 0, 0.08, 4, 0.3];
    const at = mantaAt(manta, 0, 5, []);
    const run = (x: number) => {
      const camera = createCamera();
      lookAt(camera, x, at[1]!, at[2]!, at[0]!, at[1]!, at[2]!);
      const glow = createGlow();
      const random = dice();
      for (let frame = 0; frame < 60; frame++) stirLife(glow, camera, 5, 1 / 60, null, manta, [], random);
      return glow;
    };
    const near = run(at[0]! + 12);
    expect(near.next).toBeGreaterThan(40);
    expect(Math.hypot(near.data[0]! - at[0]!, near.data[2]! - at[2]!)).toBeLessThan(4);
    expect(near.byHand).toBe(0);
    expect(run(at[0]! + 80).next).toBe(0);
  });
});
