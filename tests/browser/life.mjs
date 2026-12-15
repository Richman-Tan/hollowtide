// What lives here that the original does not have: jellyfish, turtles, and now and then a whale. That they are
// there in the shipped tuning and not in the faithful one, that the whale has a way through this world and is
// drawn where the page thinks she is, that jellyfish only ever add light to the picture, that a turtle is where
// its loop says it is, and that drawing them all costs next to nothing.
import path from 'node:path';
import { check, finish, launch, need, root, serve } from './lib.mjs';

const page = path.join(root, 'dist/index.harness.html');
need(page, 'run `npm run build:harness`');

const host = await serve(page);
for (const tuning of ['tuned', 'faithful']) {
  const chrome = await launch();
  try {
    const { error } = await chrome.open(host.origin + '/', { pause: true, tuning });
    check(!error, `${tuning}: starts${error ? ': ' + error : ''}`);
    // they are placed when the collision field arrives, a moment after the first frame
    await chrome.page.waitForFunction(() => window.__hollowtide.harness.collision, null, { timeout: 30_000 });
    const count = await chrome.page.evaluate(() => window.__hollowtide.harness.jellies().length / 8);
    if (tuning === 'faithful') {
      const turtles = await chrome.page.evaluate(() => window.__hollowtide.harness.turtles().length / 8);
      check(count === 0 && turtles === 0, 'faithful: no jellyfish and no turtles (the original has none)');
      const passage = await chrome.page.evaluate(() => window.__hollowtide.passage());
      check(passage === 0, 'faithful: and no whale');
      const sharks = await chrome.page.evaluate(() => window.__hollowtide.sharks());
      const pile = await chrome.page.evaluate(() => window.__hollowtide.nurses());
      const bed = await chrome.page.evaluate(() => [...window.__hollowtide.stirs().slice(32, 36)]);
      check(sharks === null, 'faithful: and no sharks');
      check(pile === null && bed.every((v) => v === 0), 'faithful: none asleep on the sand either, and no bed made');
      continue;
    }
    check(count > 60, `tuned: ${count} jellyfish in the water`);

    // ---- the whale: a way for her through this world, with no rock in it, no kelp where she circles, and little
    // of it where she comes and goes under the surface
    const way = await chrome.page.evaluate(() => {
      const h = window.__hollowtide;
      const found = h.inTheWay() ?? [];
      return {
        length: h.passage(),
        rock: found.filter((each) => each[3] === 1).length,
        deep: found.filter((each) => each[1] < -7).length,
        kelp: found.length,
      };
    });
    check(way.length > 400, `tuned: the whale has a way through, ${way.length} m of it`);
    check(
      way.rock === 0 && way.deep === 0 && way.kelp <= 8,
      `no rock in it, no kelp where she circles, and ${way.kelp * 2} m past kelp under the surface, far from the hall`,
    );
    // at forty moments of a passage she is somewhere, heading somewhere, and down in the hall never near the rock
    const along = await chrome.page.evaluate((seconds) => {
      const h = window.__hollowtide;
      let [nearest, lowest, bad, there] = [-99, 0, 0, 0];
      for (let i = 0; i < 40; i++) {
        const her = h.whale(1 + (i / 39) * (seconds - 2));
        if (!her || her.some((v) => !Number.isFinite(v)) || Math.abs(Math.hypot(her[3], her[4], her[5]) - 1) > 1e-3) {
          bad++;
          continue;
        }
        there++;
        lowest = Math.min(lowest, her[1]);
        if (her[1] > -8) continue;
        // her length along her heading, and her girth to each side, above and below
        for (const k of [-5, 0, 5]) {
          const [x, y, z] = [her[0] + her[3] * k, her[1] + her[4] * k, her[2] + her[5] * k];
          for (const [dx, dy, dz] of [
            [0, 0, 0],
            [3, 0, 0],
            [-3, 0, 0],
            [0, 0, 3],
            [0, 0, -3],
            [0, 2, 0],
            [0, -2, 0],
          ])
            nearest = Math.max(nearest, h.harness.rockAt(x + dx, y + dy, z + dz));
        }
      }
      return { nearest, lowest, bad, there, before: h.whale(-5), after: h.whale(seconds + 5) };
    }, way.length / 3);
    check(
      along.bad === 0 && along.there === 40 && along.before === null && along.after === null,
      `she is there for the ${(way.length / 3).toFixed(0)} seconds of a passage, and not before or after`,
    );
    check(
      along.nearest < -0.5 && along.lowest < -28,
      `down in the hall (as deep as ${along.lowest.toFixed(0)} m) she keeps ${(-along.nearest).toFixed(1)} m and more of water round her`,
    );
    // she is drawn where the page says she is, and nowhere when she is not here
    const drawn = await chrome.page.evaluate(async () => {
      const h = window.__hollowtide;
      const pixels = async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(png)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const side = Math.floor(bitmap.height / 3);
        return context.getImageData((bitmap.width - side) >> 1, side, side, side).data;
      };
      const changed = [];
      for (const into of [50, 62, 73, 88]) {
        const her = h.whale(into);
        // from fifteen metres off her side, level with her
        const pose = [her[0] - her[5] * 15, her[1], her[2] + her[3] * 15, her[0], her[1], her[2]];
        const withHer = await pixels(h.harness.capture(pose, h.moment).png);
        h.harness.skipDraws('whale');
        const without = await pixels(h.harness.capture(pose, h.moment).png);
        h.harness.skipDraws();
        let n = 0;
        for (let i = 0; i < withHer.length; i += 4)
          if (Math.abs(withHer[i] - without[i]) + Math.abs(withHer[i + 1] - without[i + 1]) > 10) n++;
        changed.push(n / (withHer.length / 4));
      }
      h.whale(-5);
      const pose = [3, -30, 44, 3, -28, 28];
      const gone = h.harness.capture(pose, h.moment).png;
      h.harness.skipDraws('whale');
      const same = gone === h.harness.capture(pose, h.moment).png;
      h.harness.skipDraws();
      return { changed, same };
    });
    check(
      drawn.changed.every((share) => share > 0.25),
      `from fifteen metres off her side she fills the middle of the picture, at four moments (${drawn.changed.map((share) => (share * 100).toFixed(0) + ' %').join(', ')})`,
    );
    check(drawn.same, 'and when she is not here the picture is the same to the bit with her left out');

    // ---- the reef sharks: a circuit of the canyons, and at forty moments of a lap each of the three in open
    // water from snout to tail, clear of every stalk of kelp
    const round = await chrome.page.evaluate(() => {
      const h = window.__hollowtide;
      const way = h.patrol();
      if (!way) return null;
      const length = way.length / 4 - 1;
      const kelp = h.kelp();
      let [rock, stalk, bad, deepest, shallowest] = [-99, 99, 0, 0, -99];
      const lap = length / 1.35;
      for (let k = 0; k < 40; k++) {
        for (const s of h.sharks(3 + (k / 40) * lap)) {
          if (s.some((v) => !Number.isFinite(v)) || Math.abs(Math.hypot(s[3], s[4], s[5]) - 1) > 1e-3) bad++;
          [deepest, shallowest] = [Math.min(deepest, s[1]), Math.max(shallowest, s[1])];
          for (const along of [-0.9, 0, 0.9]) {
            const [x, y, z] = [s[0] + s[3] * along, s[1] + s[4] * along, s[2] + s[5] * along];
            rock = Math.max(rock, h.harness.rockAt(x, y, z));
            for (let i = 0; i < kelp.length; i += 4)
              if (y > kelp[i + 1] - 0.5 && y < kelp[i + 1] + kelp[i + 3])
                stalk = Math.min(stalk, Math.hypot(kelp[i] - x, kelp[i + 2] - z));
          }
        }
      }
      return { length, rock, stalk, bad, deepest, shallowest };
    });
    check(
      !!round && round.length > 250,
      `tuned: the reef sharks have a circuit of the canyons, ${round?.length} m round`,
    );
    check(
      !!round && round.bad === 0 && round.rock < -0.3 && round.stalk > 0.25,
      `at forty moments of a lap the three keep ${(-round?.rock).toFixed(2)} m and more of water round them, and ${round?.stalk.toFixed(2)} m from any stalk of kelp`,
    );
    check(
      !!round && round.deepest > -48 && round.shallowest < -34,
      `they keep to the canyon floors (between ${round?.deepest.toFixed(0)} and ${round?.shallowest.toFixed(0)} m)`,
    );
    // each is drawn where the page says it is
    const sharks = await chrome.page.evaluate(async () => {
      const h = window.__hollowtide;
      const pixels = async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(png)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const side = Math.floor(bitmap.height / 3);
        return context.getImageData((bitmap.width - side) >> 1, side, side, side).data;
      };
      const changed = [];
      for (const [which, at] of [
        [0, 20],
        [1, 75],
        [2, 140],
      ]) {
        const s = h.sharks(at)[which];
        // from two metres above it: nothing but water is in between
        const pose = [s[0] + 0.05, s[1] + 2, s[2], s[0], s[1], s[2]];
        const withIt = await pixels(h.harness.capture(pose, at).png);
        h.harness.skipDraws('sharks');
        const without = await pixels(h.harness.capture(pose, at).png);
        h.harness.skipDraws();
        let n = 0;
        for (let i = 0; i < withIt.length; i += 4)
          if (Math.abs(withIt[i] - without[i]) + Math.abs(withIt[i + 1] - without[i + 1]) > 10) n++;
        changed.push(n / (withIt.length / 4));
      }
      return changed;
    });
    check(
      sharks.every((share) => share > 0.05),
      `from two metres above, each is in the middle of the picture (${sharks.map((share) => (share * 100).toFixed(0) + ' %').join(', ')} of it)`,
    );

    // ---- the nurse sharks: a place for the four of them on the sand, in water and not floating over it, off
    // the reef sharks' way and clear of the kelp; drawn there; and stirred when they are told to be
    const pile = await chrome.page.evaluate(async () => {
      const h = window.__hollowtide;
      const rest = h.nurses(null, 0);
      if (!rest) return null;
      const [x, y, z, facing, shelter] = rest.at;
      const [way, kelp] = [h.patrol() ?? [], h.kelp()];
      let [buried, floating, off, stalk] = [-99, -99, 99, 99];
      for (let k = 0; k < 3; k++) {
        const [px, py, pz, size, points] = rest.lie.slice(k * 8, k * 8 + 5);
        // along its spine, half its length: its middle is in water there, and the sand is right under its belly
        for (const along of [-0.4, 0, 0.4]) {
          const [sx, sz] = [px + Math.cos(points) * along * size, pz + Math.sin(points) * along * size];
          buried = Math.max(buried, h.harness.rockAt(sx, py, sz));
          floating = Math.max(floating, -h.harness.rockAt(sx, py - 0.5, sz));
        }
      }
      for (let i = 0; i < way.length; i += 4) off = Math.min(off, Math.hypot(way[i] - x, way[i + 2] - z));
      for (let i = 0; i < kelp.length; i += 4) stalk = Math.min(stalk, Math.hypot(kelp[i] - x, kelp[i + 2] - z));
      const pixels = async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(png)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const side = Math.floor(bitmap.height / 3);
        return context.getImageData((bitmap.width - side) >> 1, side, side, side).data;
      };
      // from four metres above the middle of the pile
      const pose = [x + Math.cos(facing) * 0.1, y + 4, z + Math.sin(facing) * 0.1, x, y, z];
      const withThem = await pixels(h.harness.capture(pose, h.moment).png);
      h.harness.skipDraws('nurses');
      const without = await pixels(h.harness.capture(pose, h.moment).png);
      h.harness.skipDraws();
      let n = 0;
      for (let i = 0; i < withThem.length; i += 4)
        if (Math.abs(withThem[i] - without[i]) + Math.abs(withThem[i + 1] - without[i + 1]) > 10) n++;
      const top = 3 * 12;
      const asleep = h.nurses(null, 0).drawn;
      const awake = h.nurses(null, 1).drawn;
      h.nurses(null, 0);
      return {
        at: rest.at,
        shelter,
        buried,
        floating,
        off,
        stalk,
        share: n / (withThem.length / 4),
        lift: awake[top + 1] - asleep[top + 1],
        effort: [asleep[top + 10], awake[top + 10]],
        bed: [...h.stirs().slice(32, 36)],
        start: Math.hypot(x - 10, z - 7),
      };
    });
    check(
      !!pile && pile.shelter >= 3 && pile.at[1] < -30,
      `tuned: the nurse sharks have a place on the floor (${pile?.at
        .slice(0, 3)
        .map((v) => v.toFixed(1))
        .join(
          ', ',
        )}), ${pile?.start.toFixed(0)} m from where the swimmer wakes, with rock on ${pile?.shelter} sides of eight`,
    );
    check(
      !!pile && pile.buried < -0.02 && pile.floating < 0.02,
      `the three on the sand lie on it along their length: in water (${(-pile?.buried).toFixed(2)} m of it at the least) with the sand under their bellies`,
    );
    check(
      !!pile && pile.off >= 4 && pile.stalk >= 3.5,
      `they are ${pile?.off.toFixed(1)} m off the reef sharks' way and ${pile?.stalk.toFixed(1)} m from the nearest kelp`,
    );
    check(
      !!pile && pile.share > 0.08,
      `from four metres above they are in the middle of the picture (${((pile?.share ?? 0) * 100).toFixed(0)} % of it)`,
    );
    check(
      !!pile && pile.lift > 0.08 && pile.effort[1] > pile.effort[0] * 3,
      `stirred, the one on top lifts itself ${pile?.lift.toFixed(2)} m and works its tail ${(pile?.effort[1] / pile?.effort[0]).toFixed(0)} times as hard`,
    );
    check(
      !!pile && pile.bed[3] > 1 && pile.bed.slice(0, 3).every((v, i) => Math.abs(v - pile.at[i]) < 1e-3),
      `and the shaders are told of their bed, ${pile?.bed[3]} m about its middle`,
    );

    // ---- looking at the biggest of them, from each of four sides: drawn, and only ever adding light
    const seen = await chrome.page.evaluate(async () => {
      const h = window.__hollowtide.harness;
      const j = h.jellies();
      let big = 0;
      for (let i = 0; i < j.length; i += 8) if (j[i + 3] > j[big + 3]) big = i;
      const [x, y, z, r] = j.slice(big, big + 4);
      const decode = async (url) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      };
      const out = [];
      for (let side = 0; side < 4; side++) {
        const a = (side * Math.PI) / 2 + 0.5;
        const pose = [x + Math.cos(a) * r * 7, y - r * 0.5, z + Math.sin(a) * r * 7, x, y - r * 1.2, z];
        const withThem = await decode(h.capture(pose, 3 + side * 0.4).png);
        h.skipDraws('jellies');
        const without = await decode(h.capture(pose, 3 + side * 0.4).png);
        h.skipDraws();
        let brighter = 0;
        let darker = 0;
        for (let i = 0; i < withThem.length; i += 4) {
          const d = [0, 1, 2].map((c) => withThem[i + c] - without[i + c]);
          if (Math.min(...d) < -1) darker++;
          else if (Math.max(...d) > 2) brighter++;
        }
        out.push({ brighter: brighter / (withThem.length / 4), darker });
      }
      return { radius: r, sides: out, errors: h.gpuErrors() };
    });
    const most = Math.max(...seen.sides.map((s) => s.brighter));
    check(
      most > 0.004,
      `the biggest (${seen.radius.toFixed(2)} m across the bell's radius) lights up to ${(most * 100).toFixed(1)} % of the picture from 7 radii away`,
    );
    const darker = seen.sides.reduce((n, s) => n + s.darker, 0);
    check(darker === 0, `they only add light: ${darker} pixels darker with them than without, over four views`);
    check(seen.errors.length === 0, `no shader or validation errors${seen.errors.length ? ': ' + seen.errors[0] : ''}`);

    // ---- turtles: each on its loop; looked at from two metres off, there it is
    const turtles = await chrome.page.evaluate(async () => {
      const h = window.__hollowtide.harness;
      const t = h.turtles();
      const decode = async (url) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const seen = [];
      for (let i = 0; i < t.length; i += 8) {
        const [cx, cy, cz, R, phase, speed, size, second] = t.slice(i, i + 8);
        // where the loop puts it at a given moment (life/turtle.ts: loopPoint)
        const time = 6;
        const a = time * speed + phase;
        const at = [cx + R * Math.cos(a), cy + 1.1 * Math.sin(2 * a + second), cz + R * 0.8 * Math.sin(a)];
        // from straight above, so that nothing but water is in between
        const pose = [at[0] + 0.05, at[1] + 2.4 * size, at[2], ...at];
        const withIt = await decode(h.capture(pose, time).png);
        h.skipDraws('turtles');
        const without = await decode(h.capture(pose, time).png);
        h.skipDraws();
        // how much of the picture it changes, and how much of the middle ninth of it
        let [all, middle] = [0, 0];
        const { width, height, data } = withIt;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const p = (y * width + x) * 4;
            if (Math.abs(data[p] - without.data[p]) + Math.abs(data[p + 1] - without.data[p + 1]) < 6) continue;
            all++;
            if (Math.abs(x / width - 0.5) < 1 / 6 && Math.abs(y / height - 0.5) < 1 / 6) middle++;
          }
        }
        seen.push({ all: all / (width * height), middle: middle / ((width * height) / 9) });
      }
      return { count: t.length / 8, seen, errors: h.gpuErrors() };
    });
    check(turtles.count >= 2 && turtles.count <= 3, `${turtles.count} turtles found a loop of open water`);
    for (const [i, { all, middle }] of turtles.seen.entries()) {
      check(
        // (were it anywhere else, the middle would not change at all; a shell seen from 2.4 m above fills about half of it)
        middle > 0.3 && all > 0.03 && all < 0.35,
        `turtle ${i + 1} is where its loop says: ${(middle * 100).toFixed(0)} % of the middle of the picture, ${(all * 100).toFixed(0)} % of all of it`,
      );
    }
    check(
      turtles.errors.length === 0,
      `no shader or validation errors${turtles.errors.length ? ': ' + turtles.errors[0] : ''}`,
    );

    // ---- what they cost: frames with them against frames without, in short turns side by side (see body.mjs)
    const cost = await chrome.page.evaluate(async () => {
      const h = window.__hollowtide.harness;
      const pose = h.viewpoints()[0];
      const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
      const turn = async (withThem) => {
        h.skipDraws(...(withThem ? [] : ['jellies', 'turtles']));
        return median((await h.frameCost([pose], 9, 1280 * 720)).totalMs.slice(3));
      };
      const differences = [];
      const frames = [];
      for (let round = 0; round < 24; round++) {
        const first = await turn(round % 2 === 1);
        const second = await turn(round % 2 === 0);
        const [without, withThem] = round % 2 ? [second, first] : [first, second];
        differences.push(withThem - without);
        frames.push(without);
      }
      h.skipDraws();
      return { extra: median(differences), frame: median(frames) };
    });
    check(
      cost.extra < Math.max(2, cost.frame * 0.12),
      `drawing jellyfish and turtles costs ${cost.extra.toFixed(2)} ms of a ${cost.frame.toFixed(1)} ms frame`,
    );
  } finally {
    await chrome.close();
  }
}
host.close();
finish();
