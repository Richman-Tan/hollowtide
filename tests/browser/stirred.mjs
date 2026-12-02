// The sea answering what moves through it, which the original's does not: plants lean out of the way of a thing
// that stirs the water and stand as they stood without it, a school of fish opens for it, and silt comes up
// under a swimmer who kicks along the bottom and nowhere else. With the original's tuning nothing answers.
import path from 'node:path';
import { check, finish, launch, need, root, serve } from './lib.mjs';

const page = path.join(root, 'dist/index.harness.html');
need(page, 'run `npm run build:harness`');

const host = await serve(page);
for (const tuning of ['tuned', 'faithful']) {
  const chrome = await launch();
  const p = chrome.page;
  try {
    const { error } = await chrome.open(host.origin + '/?level=1', { tuning });
    check(!error, `${tuning}: starts${error ? ': ' + error : ''}`);
    await p.waitForFunction(() => window.__hollowtide.harness.collision, null, { timeout: 60_000 });
    await p.waitForFunction(() => document.body.className.startsWith('home'), null, { timeout: 60_000 });
    await p.waitForTimeout(1200);
    await p.keyboard.press('KeyW');
    await p.waitForFunction(() => document.body.className.startsWith('playing'), null, { timeout: 30_000 });
    await p.waitForTimeout(3200);

    // ---- silt: a swim along the bottom of the hall, then one in open water
    const start = await p.evaluate(() => {
      const h = window.__hollowtide.harness;
      const eye = h.camera();
      for (let y = -38; y > -52; y -= 0.1)
        if (h.rockAt(eye.x, y, eye.z + 4) > 0) return { x: eye.x, floor: y, z: eye.z + 4 };
      return null;
    });
    check(!!start, `${tuning}: there is a floor under the place the swimmer wakes`);
    const swim = async (y) => {
      await p.evaluate(
        ([x, y, z]) => window.__hollowtide.harness.go(x, y, z, x, y - 0.2, z + 10),
        [start.x, y, start.z],
      );
      await p.waitForTimeout(300);
      const before = (await p.evaluate(() => window.__hollowtide.silt())).all;
      await p.keyboard.down('KeyW');
      await p.waitForTimeout(1400);
      await p.keyboard.up('KeyW');
      const now = await p.evaluate(() => window.__hollowtide.silt());
      return { raised: now.all - before, drawn: now.drawn };
    };
    const low = await swim(start.floor + 1);
    const high = await swim(start.floor + 9);
    if (tuning === 'tuned') {
      check(low.raised > 25 && low.drawn, `tuned: kicking along the bottom raises silt (${low.raised} puffs in 1.4 s)`);
      check(high.raised === 0, `and nine metres above it none (${high.raised})`);
    } else check(low.raised === 0 && !low.drawn, 'faithful: no silt comes up');

    // ---- plants and fish, the loop held: one picture with a thing in the kelp nearest by, and one without
    await p.evaluate(() => (window.__hollowtide.paused = true));
    const seen = await p.evaluate(async () => {
      const h = window.__hollowtide;
      const decode = async (url) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      };
      const differing = (a, b) => {
        let n = 0;
        for (let i = 0; i < a.length; i += 4)
          if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
        return n / (a.length / 4);
      };
      const picture = async (pose, thing) => {
        h.stirs().fill(0);
        if (thing) h.stirs().set(thing, 12);
        return decode(h.harness.capture(pose, h.moment).png);
      };
      // the tallest kelp within thirty metres, from seven metres off
      const kelp = h.kelp();
      const eye = h.harness.camera();
      let best = -1;
      for (let i = 0; i < kelp.length; i += 4)
        if (Math.hypot(kelp[i] - eye.x, kelp[i + 2] - eye.z) < 30 && (best < 0 || kelp[i + 3] > kelp[best + 3]))
          best = i;
      if (best < 0) return null;
      const [x, y, z] = [kelp[best], kelp[best + 1] + 3, kelp[best + 2]];
      const pose = [x - 1, y, z + 7.5, x, y, z];
      const bare = await picture(pose, null);
      const stirred = await picture(pose, [x + 0.5, y - 0.4, z, 4]);
      const again = await picture(pose, null);
      // and the first school of fish, from beside it, with a thing in the middle of it
      const school = h.life().school;
      const beside = [school[0] + 9, school[1] + 1, school[2], school[0], school[1], school[2]];
      const shoal = await picture(beside, null);
      const parted = await picture(beside, [school[0], school[1], school[2], 3]);
      return {
        plants: differing(bare, stirred),
        same: differing(bare, again),
        fish: differing(shoal, parted),
        errors: h.harness.gpuErrors(),
      };
    });
    check(!!seen, `${tuning}: there is kelp near the place the swimmer wakes`);
    if (!seen) continue;
    check(seen.same === 0, `${tuning}: the same moment drawn twice is the same picture`);
    if (tuning === 'tuned') {
      check(
        seen.plants > 0.004,
        `tuned: kelp leans out of the way of what stirs the water (${(seen.plants * 100).toFixed(1)} % of the picture moved)`,
      );
      check(seen.fish > 0.0004, `and a school opens for it (${(seen.fish * 100).toFixed(2)} % of the picture)`);
    } else {
      check(seen.plants === 0 && seen.fish === 0, 'faithful: neither plants nor fish take any notice, to the pixel');
    }
    check(
      seen.errors.length === 0 && chrome.errors.length === 0,
      `${tuning}: nothing went wrong (${[...seen.errors, ...chrome.errors].join('; ')})`,
    );
  } finally {
    await chrome.close();
  }
}
host.close();
finish();
