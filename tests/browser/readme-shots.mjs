// The pictures in the README.
//   npm run shots:readme              (builds the harness build, then writes docs/*.jpg and docs/icon.png)
//   npm run shots:readme -- --icon    (the icon alone)
//   npm run shots:readme -- --only=sharks,nurses    (those pictures alone)
// Each is one frame of the page itself at a fixed place and moment, drawn at twice the size and scaled down, so
// they can be made again whenever the look changes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, need, root, serve } from './lib.mjs';

const page = path.join(root, 'dist/index.harness.html');
need(page, 'run `npm run build:harness`');
const out = path.join(root, 'docs');
mkdirSync(out, { recursive: true });

/**
 * What to take in each light. `view` picks the place: a viewpoint by number, or something found in the world.
 * `body`: the swimmer's body as it is to be seen (see src/body/rig.ts), or none. `lamp`: switched on.
 */
const SHOTS = {
  noon: [
    { name: 'hero', view: { viewpoint: 1 }, time: 3, body: { swim: 1, phase: 0.08 } },
    { name: 'kelp', view: { viewpoint: 5 }, time: 3 },
    { name: 'wreck', view: { viewpoint: 2 }, time: 3 },
    { name: 'turtle', view: { turtle: 0 }, time: 6 },
    { name: 'scooter', view: { viewpoint: 4 }, time: 3, body: { equip: 1, throttle: 1, spin: 0.4, lean: 1 } },
    { name: 'legs', view: { down: 4 }, time: 3, body: { pitch: -1.31, kick: 1.6 } },
    { name: 'whale', view: { whale: 58 }, time: 3 },
    { name: 'sharks', view: { shark: 10 }, time: 10 },
    { name: 'nurses', view: { nurses: true }, time: 3 },
  ],
  dusk: [{ name: 'dusk', view: { viewpoint: 5 }, time: 3 }],
  moon: [
    { name: 'moon', view: { viewpoint: 1 }, time: 3 },
    { name: 'jellyfish', view: { jelly: true }, time: 3 },
    { name: 'lamp', view: { turtle: 0 }, time: 6, lamp: true },
  ],
};

/** `--only=` names the pictures to take; without it, all of them are taken. */
const only = process.argv
  .find((arg) => arg.startsWith('--only='))
  ?.slice(7)
  .split(',');
const wanted = (name) => !process.argv.includes('--icon') && (!only || only.includes(name));

// ---- the icon as a PNG, for where one is wanted (a phone's home screen, the README): the page's own icon,
// with square corners, since whatever shows it rounds them itself
if (!only) {
  const svg = readFileSync(path.join(root, 'src/page/icon.svg'), 'utf8').replace(/rx="14"/, 'rx="0"');
  const chrome = await launch();
  try {
    await chrome.page.setViewportSize({ width: 512, height: 512 });
    await chrome.page.setContent(
      `<body style="margin:0"><img width=512 height=512 src="data:image/svg+xml,${encodeURIComponent(svg)}"></body>`,
    );
    await chrome.page.waitForTimeout(200);
    await chrome.page.screenshot({ path: path.join(out, 'icon.png') });
    console.log('docs/icon.png');
  } finally {
    await chrome.close();
  }
}

// (`-- --icon` draws the icon alone)
const host = await serve(page);
for (const [mood, every] of Object.entries(SHOTS)) {
  const shots = every.filter((shot) => wanted(shot.name));
  if (!shots.length) continue;
  const chrome = await launch({ dpr: 2 });
  try {
    const { error } = await chrome.open(`${host.origin}/?mood=${mood}`, { pause: true, tuning: 'tuned' });
    if (error) throw new Error(error);
    await chrome.page.waitForFunction(
      () =>
        window.__hollowtide.harness.turtles().length > 0 &&
        window.__hollowtide.passage() &&
        window.__hollowtide.harness.collision,
      null,
      { timeout: 30_000 },
    );
    for (const shot of shots) {
      const jpeg = await chrome.page.evaluate(async ({ view, time, body, lamp }) => {
        const h = window.__hollowtide.harness;
        let pose;
        if (view.viewpoint) pose = h.viewpoints()[view.viewpoint - 1];
        else if (view.down) {
          // from two and a half metres above a viewpoint, looking ahead and 75 degrees down
          const [x, y, z] = h.viewpoints()[view.down - 1];
          pose = [x, y + 2.5, z, x + 0.155, y + 2.5 - 0.966, z + 0.207];
        } else if (view.turtle !== undefined) {
          // where its loop has the turtle at this moment (src/life/turtle.ts), from ahead and to one side
          const [cx, cy, cz, R, phase, speed, size, second] = h.turtles().slice(view.turtle * 8, view.turtle * 8 + 8);
          const at = (t) => {
            const a = t * speed + phase;
            return [cx + R * Math.cos(a), cy + 1.1 * Math.sin(2 * a + second), cz + R * 0.8 * Math.sin(a)];
          };
          const [p, q] = [at(time), at(time + 0.5)];
          const length = Math.hypot(q[0] - p[0], q[2] - p[2]);
          const ahead = [(q[0] - p[0]) / length, (q[2] - p[2]) / length];
          const d = 2.2 * size;
          pose = [
            p[0] + (ahead[0] * 0.8 + ahead[1] * 0.55) * d,
            p[1] + 0.25 * d,
            p[2] + (ahead[1] * 0.8 - ahead[0] * 0.55) * d,
            ...p,
          ];
        } else if (view.whale !== undefined) {
          // the whale, so many seconds into a passage: from fourteen metres off her left side, a little below her
          const [x, y, z, tx, , tz] = window.__hollowtide.whale(view.whale);
          pose = [x + tz * 14 + tx * 3, y - 2, z - tx * 14 + tz * 3, x, y, z];
        } else if (view.shark !== undefined) {
          // the reef sharks at that moment of their round: the first of the pair from ahead of it and to one side
          const [x, y, z, tx, , tz] = window.__hollowtide.sharks(view.shark)[0];
          pose = [x + tx * 1.5 - tz * 2.1, y + 0.3, z + tz * 1.5 + tx * 2.1, x - tx * 0.6, y, z - tz * 0.6];
        } else if (view.nurses) {
          // the nurse sharks asleep, from the open side of their bed and a little to the left
          const [x, y, z, facing] = window.__hollowtide.nurses(null, 0).at;
          const [fx, fz] = [Math.cos(facing), Math.sin(facing)];
          pose = [x + fx * 2.6 - fz * 2.2, y + 1.3, z + fz * 2.6 + fx * 2.2, x, y + 0.25, z];
        } else {
          // the biggest jellyfish, from five of its radii away
          const j = h.jellies();
          let big = 0;
          for (let i = 0; i < j.length; i += 8) if (j[i + 3] > j[big + 3]) big = i;
          const [x, y, z, r] = j.slice(big, big + 4);
          pose = [x + r * 4.5, y - r * 0.6, z + r * 3.6, x, y - r * 1.3, z];
        }
        h.lamp(lamp ? 1 : 0);
        h.poseBody(body ?? null);
        const png = h.capture(pose, time).png;
        h.poseBody(null);
        h.lamp(0);
        if (view.whale !== undefined) window.__hollowtide.whale(-500); // (and she is gone again)
        // scaled down to 1600 wide and saved as a JPEG
        const bitmap = await createImageBitmap(await (await fetch(png)).blob());
        const canvas = new OffscreenCanvas(1600, Math.round((1600 * bitmap.height) / bitmap.width));
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        });
      }, shot);
      const file = path.join(out, `${shot.name}.jpg`);
      const bytes = Buffer.from(jpeg.slice(jpeg.indexOf(',') + 1), 'base64');
      writeFileSync(file, bytes);
      console.log(`${path.relative(root, file)}  ${(bytes.length / 1024).toFixed(0)} KiB`);
    }
  } finally {
    await chrome.close();
  }
}

// ---- three pictures that need the page running: the glow (sparks are let go as things move), the nurse
// sharks stirring as a swimmer comes up to them, and the logbook
/** Dives in a light, does something, and saves the page as it then looks: 1600 pixels wide. */
async function live(name, mood, act) {
  const chrome = await launch({ dpr: 2, viewport: { width: 800, height: 450 } });
  try {
    await chrome.open(`${host.origin}/?mood=${mood}`, { tuning: 'tuned' });
    await chrome.page.waitForFunction(
      () =>
        document.body.className === 'home' && window.__hollowtide.harness.collision && window.__hollowtide.passage(),
      null,
      { timeout: 60_000 },
    );
    await chrome.page.waitForTimeout(1500);
    await chrome.page.keyboard.press('KeyW');
    await chrome.page.waitForFunction(() => document.body.className.startsWith('playing'), null, { timeout: 30_000 });
    await chrome.page.waitForTimeout(3200);
    await act(chrome.page);
    const file = path.join(out, `${name}.jpg`);
    await chrome.page.screenshot({ path: file, type: 'jpeg', quality: 86 });
    console.log(`${path.relative(root, file)}  ${(readFileSync(file).length / 1024).toFixed(0)} KiB`);
  } finally {
    await chrome.close();
  }
}
const go = (page, from, to) =>
  page.evaluate(([from, to]) => window.__hollowtide.harness.go(...from, ...to), [from, to]);
const HUD_OFF = '#lamp, #mute, #open-menu, #note, #found { display: none !important }';
if (wanted('roused')) {
  // swum up to from nine metres off, as anyone would: the one on top has its head up, and the silt is in the water
  await live('roused', 'noon', async (page) => {
    await page.addStyleTag({ content: HUD_OFF });
    const [x, y, z, facing] = (await page.evaluate(() => window.__hollowtide.nurses())).at;
    const [fx, fz] = [Math.cos(facing), Math.sin(facing)];
    await go(page, [x + fx * 9 - fz * 1.5, y + 1.4, z + fz * 9 + fx * 1.5], [x, y + 0.2, z]);
    await page.waitForTimeout(500);
    await page.keyboard.down('KeyW');
    await page
      .waitForFunction(
        ([x, y, z]) => {
          const eye = window.__hollowtide.harness.camera();
          return Math.hypot(eye.x - x, eye.y - y, eye.z - z) < 3.6;
        },
        [x, y, z],
        { timeout: 15_000 },
      )
      .catch(() => 0);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(1400);
  });
}
if (wanted('glow')) {
  // the whale by moonlight, from ahead of her and to one side, in the wake she lights
  await live('glow', 'moon', async (page) => {
    await page.addStyleTag({ content: HUD_OFF });
    await page.keyboard.press('KeyF'); // the lamp off: the glow shows best without it
    await page.evaluate(() => window.__hollowtide.whale(59));
    await page.waitForTimeout(500);
    const her = await page.evaluate(() => window.__hollowtide.whale());
    const [x, y, z, tx, , tz] = her;
    await go(page, [x + tz * 12 + tx * 14, y - 2, z - tx * 12 + tz * 14], [x + tx * 7, y, z + tz * 7]);
    await page.waitForTimeout(1500);
  });
}
if (wanted('logbook')) {
  // the logbook, with half a dozen sights in it
  await live('logbook', 'noon', async (page) => {
    for (const [from, to] of [
      [
        [-4, -33, -5],
        [-9, -31, -10],
      ],
      [
        [55, -24, 20],
        [58, -22, 8],
      ],
      [
        [19, -21, -15],
        [19, -21, -30],
      ],
      [
        [-60, -32, 8],
        [-60, -32, 0],
      ],
      [
        [6, -38, 84],
        [6, -38, 100],
      ],
      [
        [0, -38, -33],
        [-10, -38, -33],
      ],
    ]) {
      await go(page, from, to);
      await page.waitForTimeout(1100);
    }
    await page.keyboard.press('KeyJ');
    await page.waitForTimeout(1300);
  });
}
host.close();
