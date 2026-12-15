import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCamera, lookAt } from '../../src/camera/camera';
import { LOOP_RISE, LOOP_SQUASH, loopPoint } from '../../src/life/turtle';
import {
  MANTA_RISE,
  MANTA_SQUASH,
  SCHOOL_RISE,
  SCHOOL_SQUASH,
  SCHOOL_STRING,
  mantaAt,
  schoolAt,
  schoolsOf,
  turtleAt,
} from '../../src/life/whereabouts';
import { loadBook, saveBook } from '../../src/log/book';
import { createSpotter, HOLD, inView, SEEN, SIGHTS, type Waters } from '../../src/log/sights';

const number = (n: number) => String(n).replace(/^0\./, '.');

describe('where the animals are', () => {
  const creatures = readFileSync('src/shaders/creatures.wgsl', 'utf8');
  it('is worked out with the numbers the shaders have', () => {
    // the manta's loop, and the school's (shaders/creatures.wgsl)
    expect(creatures).toContain(
      `${number(MANTA_RISE)} * sin(2. * angle + v.motion.w), R * ${number(MANTA_SQUASH)} * sin(angle)`,
    );
    expect(creatures).toContain(
      `${number(SCHOOL_RISE)} * sin(3. * angle + phase), R * ${number(SCHOOL_SQUASH)} * sin(angle)`,
    );
    expect(creatures).toContain(`v.motion.w * 6.3 + (h.x - .5) * (${SCHOOL_STRING}. / R)`);
    expect(creatures).toContain('let phase = v.motion.w * 17.;');
    expect(creatures).toContain('let angle = t * v.motion.y + v.motion.x;');
  });

  it('a turtle is where its own file puts it, a manta on its loop, a school strung out along its ellipse', () => {
    const turtle = [10, -30, 5, 6, 0.4, 0.09, 1, 0.7];
    const here = turtleAt(turtle, 0, 12, LOOP_RISE, LOOP_SQUASH, []);
    expect(here).toEqual(loopPoint(turtle, 12 * 0.09 + 0.4));
    const manta = [1, -28, 3.5, 14, 3.012, 0.085, 3.6, 0.1];
    const m = mantaAt(manta, 0, 0, []);
    expect(Math.hypot(m[0]! - 1, (m[2]! - 3.5) / MANTA_SQUASH)).toBeCloseTo(14, 9);
    expect(Math.abs(m[1]! + 28)).toBeLessThanOrEqual(MANTA_RISE);
    const school = [-2, -36, -10, 15, 1.9 / 15, 0.945] as const;
    const [head, tail] = [schoolAt(school, 3, 0.5, []), schoolAt(school, 3, -0.5, [])];
    // head and tail are 26 / R radians apart round the ellipse
    const angle = (p: number[]) => Math.atan2((p[2]! + 10) / SCHOOL_SQUASH, p[0]! + 2);
    expect((((angle(head) - angle(tail)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toBeCloseTo(26 / 15, 6);
  });

  it('finds the schools among the fish: those that share a path and a phase', () => {
    const fish = [
      ...[1, 2, 3, 15, 0.1, 0.12, 0.3, 0.9],
      ...[1, 2, 3, 15, 0.7, 0.12, 0.3, 0.9],
      ...[8, 2, 3, 22, 0.2, -0.08, 0.3, 0.4],
      ...[8, 2, 3, 22, 0.5, -0.08, 0.3, 0.4],
      ...[8, 2, 3, 22, 0.9, -0.08, 0.3, 0.4],
    ];
    expect(schoolsOf(fish)).toEqual([
      [1, 2, 3, 15, 0.12, 0.9],
      [8, 2, 3, 22, -0.08, 0.4],
    ]);
    expect(schoolsOf([])).toEqual([]);
  });
});

describe('what there is to find', () => {
  const waters = (x: number, y: number, z: number, over: Partial<Waters> = {}): Waters => {
    const camera = createCamera();
    lookAt(camera, x, y, z, x, y, z - 10);
    const base = { time: 0, field: null, turtles: null, mantas: null, jellies: null, schools: [], whale: null };
    const [sharks, nurses] = [null, null];
    return { camera, ...base, sharks, nurses, sparks: 0, lights: 1, reach: 1, ...over };
  };

  it('is eighteen sights, each with a name, a line, a hint and a way of being seen', () => {
    expect(SIGHTS).toHaveLength(18);
    expect(new Set(SIGHTS.map((sight) => sight.id)).size).toBe(18);
    expect(Object.keys(SEEN).sort()).toEqual(SIGHTS.map((sight) => sight.id).sort());
    for (const sight of SIGHTS) {
      for (const text of [sight.name, sight.line, sight.hint]) expect(text.length, sight.id).toBeGreaterThan(1);
      // (a card is no place for a paragraph)
      expect(sight.line.length, sight.id).toBeLessThan(100);
      expect(sight.hint.length, sight.id).toBeLessThan(100);
    }
  });

  it('nothing is seen from open water a long way from everything', () => {
    const far = waters(120, -20, 120);
    for (const sight of SIGHTS) expect(SEEN[sight.id]!(far), sight.id).toBe(false);
  });

  it('a place is found by being there, and only once it has been for half a second', () => {
    const spot = createSpotter();
    const none = () => false;
    const there = waters(-4, -33, -6); // eight metres from the whale's tail
    expect(spot(there, 0.2, none)).toEqual([]);
    expect(spot(there, 0.2, none)).toEqual([]);
    expect(spot(there, 0.2, none).map((sight) => sight.id)).toEqual(['tail']);
    // one that is in the book already is not looked for
    expect(spot(there, 1, (id) => id === 'tail')).toEqual([]);
    // and a visit too short to count is forgotten again
    const passing = createSpotter();
    expect(passing(there, HOLD * 0.8, none)).toEqual([]);
    expect(passing(waters(120, -20, 120), 2, none)).toEqual([]);
    expect(passing(there, HOLD * 0.8, none)).toEqual([]);
  });

  it('a sight taken out of the book again has to be seen again: it does not come back from elsewhere', () => {
    const spot = createSpotter();
    const none = () => false;
    const [there, elsewhere] = [waters(-4, -33, -6), waters(120, -20, 120)];
    expect(spot(there, 0.3, none)).toEqual([]);
    expect(spot(there, 0.3, none).map((sight) => sight.id)).toEqual(['tail']);
    // the book is emptied (the logbook's own button does that), and the swimmer is somewhere else by then
    expect(spot(elsewhere, 0.1, none)).toEqual([]);
    expect(spot(elsewhere, 0.1, none)).toEqual([]);
    // back there, it takes its half second as it did the first time
    expect(spot(there, 0.3, none)).toEqual([]);
    expect(spot(there, 0.3, none).map((sight) => sight.id)).toEqual(['tail']);
  });

  it('the sharks are seen by looking at them from near by: not behind one, nor from far off', () => {
    // (the swimmer here looks north, along -z)
    const at = (nurses: number[] | null, sharks: number[][] | null = null) => waters(0, -40, 0, { nurses, sharks });
    expect(SEEN.nurse!(at([0, -42, -5, 0]))).toBe(true);
    expect(SEEN.nurse!(at([0, -42, 5, 0]))).toBe(false);
    expect(SEEN.nurse!(at([0, -42, -14, 0]))).toBe(false);
    expect(SEEN.nurse!(at(null))).toBe(false);
    expect(
      SEEN.reef!(
        at(null, [
          [40, -40, 0],
          [0, -41, -8],
        ]),
      ),
    ).toBe(true);
    expect(
      SEEN.reef!(
        at(null, [
          [40, -40, 0],
          [0, -41, 8],
        ]),
      ),
    ).toBe(false);
    // a photograph takes them in from further off
    expect(SEEN.nurse!({ ...at([0, -42, -14, 0]), reach: 2 })).toBe(true);
  });

  it('the tunnels are found inside them, the grotto well inside it, the surface just under it', () => {
    expect(SEEN.window!(waters(19, -21, -15))).toBe(true);
    expect(SEEN.window!(waters(19, -21, -30))).toBe(false);
    expect(SEEN.window!(waters(23, -21, -15))).toBe(false);
    expect(SEEN.passage!(waters(9, -35.5, 122))).toBe(true);
    expect(SEEN.grotto!(waters(6, -38, 84))).toBe(true);
    expect(SEEN.grotto!(waters(3, -41.5, 62))).toBe(false); // the sixth viewpoint, which looks in from outside
    expect(SEEN.surface!(waters(0, -2, 0))).toBe(true);
    expect(SEEN.surface!(waters(0, -6, 0))).toBe(false);
  });

  it('an animal is found by looking at it from near by, not by having it behind or far off', () => {
    const turtle = [0, -30, -40, 6, 0, 0, 1, 0]; // standing still, at x = 6
    const at = turtleAt(turtle, 0, 0, LOOP_RISE, LOOP_SQUASH, []);
    const see = (x: number, y: number, z: number, tx: number, ty: number, tz: number, over: Partial<Waters> = {}) => {
      const w = waters(0, 0, 0, { turtles: turtle, ...over });
      lookAt(w.camera, x, y, z, tx, ty, tz);
      return SEEN.turtle!(w);
    };
    expect(see(at[0]! + 5, at[1]!, at[2]!, at[0]!, at[1]!, at[2]!)).toBe(true);
    expect(see(at[0]! + 5, at[1]!, at[2]!, at[0]! + 20, at[1]!, at[2]!)).toBe(false); // looking the other way
    expect(see(at[0]! + 14, at[1]!, at[2]!, at[0]!, at[1]!, at[2]!)).toBe(false); // too far
    // framed for a photograph it is seen from further off
    expect(see(at[0]! + 14, at[1]!, at[2]!, at[0]!, at[1]!, at[2]!, { reach: 1.8 })).toBe(true);
    // and right beside the swimmer it need not be ahead
    const beside = waters(at[0]! + 1.5, at[1]!, at[2]!, { turtles: turtle });
    expect(inView(beside, at[0]!, at[1]!, at[2]!, 9)).toBe(true);
  });

  it('a school is found by swimming into it; the glow and the three lights each in their own way', () => {
    const school = [-2, -36, -10, 15, 0, 0] as const;
    const middle = schoolAt(school, 0, 0, []);
    expect(SEEN.school!(waters(middle[0]! + 2, middle[1]!, middle[2]!, { schools: [school] }))).toBe(true);
    expect(SEEN.school!(waters(middle[0]! + 12, middle[1]! + 9, middle[2]!, { schools: [school] }))).toBe(false);
    expect(SEEN.glow!(waters(0, -20, 0, { sparks: 149 }))).toBe(false);
    expect(SEEN.glow!(waters(0, -20, 0, { sparks: 150 }))).toBe(true);
    expect(SEEN.lights!(waters(0, -20, 0, { lights: 2 }))).toBe(false);
    expect(SEEN.lights!(waters(0, -20, 0, { lights: 3 }))).toBe(true);
  });
});

describe('the logbook as it is kept', () => {
  const kept = new Map<string, string>();
  let room = Infinity;
  beforeEach(() => {
    kept.clear();
    room = Infinity;
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem(key: string, value: string) {
        if (value.length > room) throw new Error('no room');
        kept.set(key, value);
      },
    };
  });

  it('comes back as it was put away', () => {
    const book = loadBook();
    expect(book).toEqual({ found: {}, lights: [] });
    book.found.tail = { at: 5, light: 'dusk', depth: 31.5, picture: 'data:image/jpeg;base64,AAAA' };
    book.lights.push('dusk');
    saveBook(book);
    expect(loadBook()).toEqual(book);
  });

  it('is kept without its pictures where there is no room for them, and starts empty from what cannot be read', () => {
    const book = loadBook();
    book.found.wreck = { at: 7, light: 'moon', depth: 20, picture: 'data:' + 'A'.repeat(5000) };
    room = 500;
    saveBook(book);
    expect(loadBook().found.wreck).toEqual({ at: 7, light: 'moon', depth: 20 });
    kept.set('hollowtide-log', '{not json');
    expect(loadBook()).toEqual({ found: {}, lights: [] });
    kept.set('hollowtide-log', JSON.stringify({ found: { tail: 'yes', wreck: { at: 'never' } }, lights: 'all' }));
    expect(loadBook()).toEqual({ found: {}, lights: [] });
  });
});
