// Where the animals are. Nothing is simulated: where each one is, is a closed-form function of time, worked out
// in its vertex shader. The page has to know too (to tell when one is in view, and where its fins stir the
// water), so the same lines stand here once more, and a test holds every number equal to the shader's.

/** How a manta's loop is squashed along z, and how far it rises and falls, twice a lap (shaders/creatures.wgsl). */
export const MANTA_SQUASH = 0.75;
export const MANTA_RISE = 2.5;
/** A school's ellipse, its rise and fall three times a lap, and how far round it the school is strung out. */
export const SCHOOL_SQUASH = 0.6;
export const SCHOOL_RISE = 2.2;
export const SCHOOL_STRING = 26;

/** Where a manta is (eight floats from `i`: the middle of its loop and the radius, phase, speed, size, phase). */
export function mantaAt(mantas: ArrayLike<number>, i: number, time: number, out: number[]): number[] {
  const R = mantas[i + 3]!;
  const angle = time * mantas[i + 5]! + mantas[i + 4]!;
  out[0] = mantas[i]! + R * Math.cos(angle);
  out[1] = mantas[i + 1]! + MANTA_RISE * Math.sin(2 * angle + mantas[i + 7]!);
  out[2] = mantas[i + 2]! + R * MANTA_SQUASH * Math.sin(angle);
  return out;
}

/** Where a turtle is (eight floats from `i`, as life/turtle.ts places them; `rise` and `squash` are that file's). */
export function turtleAt(
  turtles: ArrayLike<number>,
  i: number,
  time: number,
  rise: number,
  squash: number,
  out: number[],
): number[] {
  const R = turtles[i + 3]!;
  const angle = time * turtles[i + 5]! + turtles[i + 4]!;
  out[0] = turtles[i]! + R * Math.cos(angle);
  out[1] = turtles[i + 1]! + rise * Math.sin(2 * angle + turtles[i + 7]!);
  out[2] = turtles[i + 2]! + R * squash * Math.sin(angle);
  return out;
}

/** A school of fish: the middle of its ellipse and the radius, radians a second, its phase. */
export type School = readonly [x: number, y: number, z: number, radius: number, speed: number, phase: number];

/** The schools among the fish (eight floats each: fish of one school stand together, and share all but a seed). */
export function schoolsOf(fish: ArrayLike<number>): School[] {
  const schools: School[] = [];
  for (let i = 0; i < fish.length; i += 8) {
    const last = schools[schools.length - 1];
    if (last && last[0] === fish[i] && last[2] === fish[i + 2] && last[3] === fish[i + 3] && last[5] === fish[i + 7])
      continue;
    schools.push([fish[i]!, fish[i + 1]!, fish[i + 2]!, fish[i + 3]!, fish[i + 5]!, fish[i + 7]!]);
  }
  return schools;
}

/**
 * A point of a school: `along` runs from -0.5 at its tail to 0.5 at its head (the fish are strung out along the
 * ellipse, each a little ahead of the middle or behind it).
 */
export function schoolAt(school: School, time: number, along: number, out: number[]): number[] {
  const [x, y, z, R, speed, phase] = school;
  const angle = time * speed + phase * 6.3 + along * (SCHOOL_STRING / R);
  out[0] = x + R * Math.cos(angle);
  out[1] = y + SCHOOL_RISE * Math.sin(3 * angle + phase * 17);
  out[2] = z + R * SCHOOL_SQUASH * Math.sin(angle);
  return out;
}
