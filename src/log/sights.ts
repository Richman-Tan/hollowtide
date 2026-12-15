// What there is to find: eighteen sights, and how the page tells that one has been seen.
//
// A place is found by going there: within a few metres of it, which none of the six viewpoints is. An animal by
// seeing it: near, in the middle of the view, with no rock in the way, for half a second. A wonder each in its
// own way.
import type { Camera } from '../camera/camera';
import { LOOP_RISE, LOOP_SQUASH } from '../life/turtle';
import { mantaAt, schoolAt, turtleAt, type School } from '../life/whereabouts';
import { rockDistance, type CollisionField } from '../world/collision';
import { GROTTO_CENTER } from '../world/layout';

export interface Sight {
  /** what it is kept under */
  readonly id: string;
  readonly name: string;
  /** said when it is found, and under its picture afterwards */
  readonly line: string;
  /** what the book says of it until then */
  readonly hint: string;
}

export const SIGHTS: readonly Sight[] = [
  {
    id: 'tail',
    name: "The whale's tail",
    line: 'Stone, and as tall as a house. It stands in the kelp as if the rest had only just gone down.',
    hint: 'It is the first thing you see when your eyes open. Swim up to it.',
  },
  {
    id: 'wreck',
    name: 'The wreck',
    line: 'A ship lying against the rock with her ribs open. The fish have the run of her.',
    hint: "The tour goes through a ship's ribs. So can you.",
  },
  {
    id: 'window',
    name: 'The window',
    line: 'A hole clean through the pillar, wide enough to swim.',
    hint: 'One pillar in the main canyon has daylight showing through it.',
  },
  {
    id: 'arch',
    name: 'The great arch',
    line: 'A ring of rock standing on the canyon floor, wide enough for a whale.',
    hint: 'Something stands on the canyon floor like a gate. Go through.',
  },
  {
    id: 'kelp',
    name: 'The kelp forest',
    line: 'Stalks as tall as the water is deep, and the light coming down between them in bars.',
    hint: 'Past the gate the kelp closes in overhead.',
  },
  {
    id: 'sponges',
    name: 'The sponge garden',
    line: 'Barrels, vases and fans, in colours no one comes down here to see.',
    hint: 'Over the wall there is another canyon, and it is in flower.',
  },
  {
    id: 'grotto',
    name: 'The grotto',
    line: 'The water goes violet as you swim in, and the ground is in flower.',
    hint: 'Somewhere the water changes colour.',
  },
  {
    id: 'passage',
    name: 'The passage',
    line: 'A way through at the back of the grotto, and at the end of it only blue.',
    hint: 'The grotto has a back door.',
  },
  {
    id: 'turtle',
    name: 'A green turtle',
    line: 'One of three. They row round the open water and take no notice of anyone.',
    hint: 'Three of them row slow loops in open water. One is never far from where you wake.',
  },
  {
    id: 'manta',
    name: 'A manta ray',
    line: 'It does not swim so much as fly.',
    hint: 'Look up. Something is flying.',
  },
  {
    id: 'jellies',
    name: 'Jellyfish',
    line: 'They beat like slow hearts. By night they are their own lamps.',
    hint: 'They drift in companies, along the way the tour goes.',
  },
  {
    id: 'school',
    name: 'A school of fish',
    line: 'Swim into them: they open, and close again behind you.',
    hint: 'A thousand fish with one mind. Swim into the middle of them.',
  },
  {
    id: 'whale',
    name: 'The whale',
    line: 'A humpback and her calf, passing through. You hear her before you see her.',
    hint: 'Now and then a voice comes nearer. Wait in the main canyon, and look up.',
  },
  {
    id: 'reef',
    name: 'Reef sharks',
    line: 'Blacktips, going round the canyons along the bottom. They give you room, and expect the same.',
    hint: 'Three grey shapes go round the canyon floors. Keep low in the main canyon, and wait.',
  },
  {
    id: 'nurse',
    name: 'Nurse sharks',
    line: 'Four of them asleep in a heap on the sand, as they are all day. Come close and one of them stirs.',
    hint: 'Something sleeps on the sand where the rock gives shelter. Look low, along the foot of the walls.',
  },
  {
    id: 'surface',
    name: 'The underside of the sea',
    line: 'The ceiling of this place, never still.',
    hint: 'Up.',
  },
  {
    id: 'glow',
    name: 'The glow',
    line: 'By moonlight the water lights up where it is stirred. It shows best with the lamp off.',
    hint: 'Choose moonlight, and move your hands.',
  },
  {
    id: 'lights',
    name: 'The three lights',
    line: 'Noon, dusk and moonlight: the same place three times over.',
    hint: 'Dive at noon, at dusk and by moonlight.',
  },
];

/** What the page knows of the water at the moment it looks for sights. */
export interface Waters {
  camera: Camera;
  /** scene time, seconds: where the animals are follows from it */
  time: number;
  /** what the swimmer collides with, once it has arrived: the same field says what is in the way of a look */
  field: CollisionField | null;
  /** eight floats each (life/turtle.ts, and the world's mantas and jellyfish) */
  turtles: ArrayLike<number> | null;
  mantas: ArrayLike<number> | null;
  jellies: ArrayLike<number> | null;
  schools: readonly School[];
  /** where the whale is, if she is passing */
  whale: readonly number[] | null;
  /** where each reef shark is (x, y, z first), if there are any */
  sharks: readonly (readonly number[])[] | null;
  /** where the nurse sharks lie (x, y, z first), if they have a place */
  nurses: readonly number[] | null;
  /** sparks the swimmer has stirred up by moonlight in this dive */
  sparks: number;
  /** how many of the three lights have been dived in */
  lights: number;
  /** 1, or more for a photograph: an animal framed for a picture is seen from that much further off */
  reach: number;
}

/** Seconds a sight has to be seen for (they need not be in one piece: a glance away takes them back slowly). */
export const HOLD = 0.5;
/** Within the middle of the view: the cosine of the angle from straight ahead (some 34 degrees). */
const AHEAD = 0.83;

/** Is there open water all the way from the eye to a point (or to within a metre and a half of it)? */
export function clearTo(field: CollisionField | null, camera: Camera, x: number, y: number, z: number): boolean {
  if (!field) return true;
  const [dx, dy, dz] = [x - camera.x, y - camera.y, z - camera.z];
  const length = Math.hypot(dx, dy, dz);
  for (let t = 0.6; t < length - 1.5;) {
    const k = t / length;
    const rock = rockDistance(field, camera.x + dx * k, camera.y + dy * k, camera.z + dz * k);
    if (rock > -0.1) return false;
    t += Math.max(0.5, -rock * 0.8); // as far as the water is known to be open
  }
  return true;
}

/** Is a point near, ahead and unhidden? (Closer than two metres and a half it need not be ahead.) */
export function inView(waters: Waters, x: number, y: number, z: number, near: number): boolean {
  const { camera } = waters;
  const [dx, dy, dz] = [x - camera.x, y - camera.y, z - camera.z];
  const d = Math.hypot(dx, dy, dz);
  if (d > near) return false;
  if (d > 2.5 && (dx * camera.fx + dy * camera.fy + dz * camera.fz) / d < AHEAD) return false;
  return clearTo(waters.field, camera, x, y, z);
}

const within = ({ camera }: Waters, x: number, y: number, z: number, r: number) =>
  Math.hypot(camera.x - x, camera.y - y, camera.z - z) < r;
/** Within `r` of the straight line from a to b (both x, y, z)? */
function along({ camera }: Waters, a: readonly number[], b: readonly number[], r: number): boolean {
  const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const [px, py, pz] = [camera.x - a[0]!, camera.y - a[1]!, camera.z - a[2]!];
  const k = Math.max(0, Math.min(1, (px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz)));
  return Math.hypot(px - ux * k, py - uy * k, pz - uz * k) < r;
}
const point: number[] = [];
/** Is any of the animals in an array of eight floats each in view, each placed by `at`? */
function any(
  waters: Waters,
  animals: ArrayLike<number> | null,
  near: number,
  at: (animals: ArrayLike<number>, i: number) => number[],
): boolean {
  for (let i = 0; animals && i < animals.length; i += 8) {
    const p = at(animals, i);
    if (inView(waters, p[0]!, p[1]!, p[2]!, near * waters.reach)) return true;
  }
  return false;
}

/** How each sight is seen, by its id. (The places are the layout's: world/layout.ts.) */
export const SEEN: Readonly<Record<string, (waters: Waters) => boolean>> = {
  tail: (w) => within(w, -9, -32, -10, 10),
  wreck: (w) => along(w, [58.6, -22, -8], [58.6, -22, 27], 9),
  window: (w) => along(w, [19, -21, -23], [19, -21, -7], 2.2),
  // (the ring stands across the canyon: its opening is some eighteen metres wide and ten high, about this point)
  arch: (w) => within(w, 0, -38, -33, 5),
  kelp: (w) => within(w, 6, -26, -90, 13),
  sponges: (w) => within(w, -60, -32, 8, 10),
  grotto: (w) => Math.hypot(w.camera.x - GROTTO_CENTER[0], w.camera.z - GROTTO_CENTER[1]) < 13,
  passage: (w) => along(w, [9, -37, 110], [9, -34, 136], 3.5),
  turtle: (w) => any(w, w.turtles, 9, (all, i) => turtleAt(all, i, w.time, LOOP_RISE, LOOP_SQUASH, point)),
  manta: (w) => any(w, w.mantas, 14, (all, i) => mantaAt(all, i, w.time, point)),
  jellies: (w) => any(w, w.jellies, 4.5, (all, i) => [all[i]!, all[i + 1]!, all[i + 2]!]),
  // (in the middle of a school there is no looking at it: being there is enough)
  school: (w) =>
    w.schools.some((school) => {
      for (let k = -4; k <= 4; k++) {
        const p = schoolAt(school, w.time, k / 9, point);
        if (within(w, p[0]!, p[1]!, p[2]!, 4.5)) return true;
      }
      return false;
    }),
  whale: (w) => !!w.whale && inView(w, w.whale[0]!, w.whale[1]!, w.whale[2]!, 34 * w.reach),
  reef: (w) => !!w.sharks && w.sharks.some((p) => inView(w, p[0]!, p[1]!, p[2]!, 11 * w.reach)),
  nurse: (w) => !!w.nurses && inView(w, w.nurses[0]!, w.nurses[1]! + 0.3, w.nurses[2]!, 8 * w.reach),
  surface: (w) => w.camera.y > -2.6,
  glow: (w) => w.sparks >= 150,
  lights: (w) => w.lights > 2,
};

/**
 * Keeps count of how long each sight has been seen. `look` is called a few times a second with what the water
 * is like and the seconds since the last call, and returns the sights that have now been seen for long enough
 * (each once: `skip` says which need not be looked for).
 */
export function createSpotter(): (waters: Waters, dt: number, skip: (id: string) => boolean) => Sight[] {
  const seen = new Map<string, number>();
  return (waters, dt, skip) => {
    const found: Sight[] = [];
    for (const sight of SIGHTS) {
      if (skip(sight.id)) continue;
      const before = seen.get(sight.id) ?? 0;
      const now = SEEN[sight.id]!(waters) ? before + dt : Math.max(0, before - dt * 0.5);
      // (found, it is forgotten: if the book is emptied, it has to be seen again to be in it again)
      seen.set(sight.id, now >= HOLD ? 0 : now);
      if (now >= HOLD) found.push(sight);
    }
    return found;
  };
}
