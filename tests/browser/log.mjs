// The logbook: that each sight is found by going to it (and by nothing else: not from a viewpoint, not on the
// tour), that an animal is where the page thinks it is, the card, the book, what a reload keeps, and what a
// photograph adds. Needs only the harness build.
import path from 'node:path';
import { check, finish, launch, need, root, serve } from './lib.mjs';

const page = path.join(root, 'dist/index.harness.html');
need(page, 'run `npm run build:harness`');

const host = await serve(page);
const chrome = await launch();
const wait = (ms) => chrome.page.waitForTimeout(ms);
const state = () => chrome.page.evaluate(() => document.body.className);
const inState = (name, timeout = 20_000) =>
  chrome.page.waitForFunction((name) => document.body.className.startsWith(name), name, { timeout });
const book = () => chrome.page.evaluate(() => JSON.parse(localStorage.getItem('hollowtide-log') ?? '{"found":{}}'));
const found = async () => Object.keys((await book()).found);
const text = (id) => chrome.page.evaluate((id) => document.getElementById(id).textContent, id);
const rockAt = (p) => chrome.page.evaluate((p) => window.__hollowtide.harness.rockAt(...p), p);
const go = (from, to) =>
  chrome.page.evaluate(([from, to]) => window.__hollowtide.harness.go(...from, ...to), [from, to]);
/** waits until a sight is in the book, or says that it never came */
const logged = (id, timeout = 6000) =>
  chrome.page
    .waitForFunction((id) => (localStorage.getItem('hollowtide-log') ?? '').includes(`"${id}":`), id, { timeout })
    .then(
      () => true,
      () => false,
    );
/** the first of some places that is in open water */
const open = async (...places) => {
  for (const place of places) if ((await rockAt(place)) < -0.6) return place;
  return null;
};
const dive = async () => {
  await inState('home', 60_000);
  await chrome.page.waitForFunction(() => window.__hollowtide.harness.collision, null, { timeout: 60_000 });
  await wait(1200);
  await chrome.page.keyboard.press('KeyW');
  await inState('playing');
  await wait(1500);
};
const [X, B] = [2, 1];
const pad = async (...pressed) => {
  const set = (pressed) =>
    chrome.page.evaluate((pressed) => {
      const buttons = Array.from({ length: 17 }, (_, i) => ({
        pressed: pressed.includes(i),
        value: +pressed.includes(i),
      }));
      navigator.getGamepads = () => [{ connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons }];
    }, pressed);
  await set(pressed);
  await wait(170);
  await set([]);
  await wait(170);
};

try {
  await chrome.open(host.origin + '/?level=2', { tuning: 'tuned' });
  // (what the first card of all says is noted when it comes, and every line that comes up at the bottom)
  await chrome.page.evaluate(() => {
    window.__lines = [];
    new MutationObserver(() => window.__lines.push(document.getElementById('note').textContent)).observe(
      document.getElementById('note'),
      { childList: true },
    );
    new MutationObserver(() => (window.__firstCard ??= document.getElementById('found-count').textContent)).observe(
      document.getElementById('found-count'),
      { childList: true },
    );
  });

  await dive();

  // ---- no place is found from where the six viewpoints stand, and nothing on the tour: a sight has to be swum
  // to. (An animal that happens by is another matter: one turtle keeps near where the swimmer wakes, and the
  // reef sharks' round goes past it.)
  const animals = ['turtle', 'manta', 'jellies', 'school', 'whale', 'reef'];
  const placesFound = async () => (await found()).filter((id) => !animals.includes(id));
  for (const digit of [1, 2, 3, 4, 5, 6]) {
    await chrome.page.keyboard.press('Digit' + digit);
    await wait(1100);
  }
  check(
    (await placesFound()).length === 0,
    `none of the six viewpoints puts a place in the book (${(await placesFound()).join(', ')})`,
  );
  const beforeTour = (await found()).length;
  await chrome.page.keyboard.press('KeyT');
  await wait(9000);
  check(
    (await found()).length === beforeTour,
    'and nine seconds of the tour, which passes a company of jellyfish, put nothing in it',
  );
  // (a swimming key held for a moment takes over: one let go again within a frame would not be noticed)
  await chrome.page.keyboard.down('KeyW');
  await wait(300);
  await chrome.page.keyboard.up('KeyW');
  await wait(600);

  const stillDived = () => chrome.page.evaluate(() => document.body.className.startsWith('playing'));
  // ---- the places: not from just outside, then by being there
  const places = {
    tail: {
      far: [[10, -36, 4]],
      at: [
        [-4, -33, -5],
        [-5, -31, -3],
        [-3, -35, -6],
      ],
    },
    wreck: {
      far: [[40, -30, 38]],
      at: [
        [55, -24, 20],
        [53, -22, 12],
        [56, -18, 22],
        [62, -14, 10],
      ],
    },
    window: { far: [[19, -21, -29]], at: [[19, -21, -15]] },
    arch: {
      far: [[12, -38, -33]],
      at: [
        [0, -38, -33],
        [0, -37, -32],
      ],
    },
    kelp: {
      far: [[20, -30, -66]],
      at: [
        [6, -26, -90],
        [8, -24, -86],
        [4, -22, -92],
      ],
    },
    sponges: {
      far: [[-50, -34, -10]],
      at: [
        [-60, -32, 8],
        [-58, -30, 6],
        [-57, -33, 3],
      ],
    },
    grotto: {
      far: [[3, -39, 66]],
      at: [
        [6, -38, 84],
        [6, -36, 82],
      ],
    },
    passage: {
      far: [[9, -37, 100]],
      at: [
        [9, -35.5, 122],
        [9, -35, 126],
      ],
    },
  };
  for (const [id, { far, at }] of Object.entries(places)) {
    const [outside, inside] = [await open(...far), await open(...at)];
    if (!check(!!outside && !!inside, `${id}: there is open water just outside it and at it`)) continue;
    await go(outside, inside);
    await wait(1200);
    const early = (await found()).includes(id);
    await go(inside, [inside[0], inside[1], inside[2] - 5]);
    const there = await logged(id);
    check(!early && there, `${id}: not in the book from ${outside.join(', ')}; in it at ${inside.join(', ')}`);
  }

  // (a graphics device lost on a machine short of memory starts the page over: nothing after that would mean anything)
  if (!check(await stillDived(), 'the page is still in the water it dived into'))
    throw new Error('the page started over');

  // ---- the animals: each is where the page thinks it is (the picture changes there when it is not drawn), is
  // not found by having it behind, and is found by looking at it from near by
  // (the whale is kept away meanwhile: where she circles, a swimmer put in her way is moved out of it)
  await chrome.page.evaluate(() => window.__hollowtide.whale(-600));
  const life = () => chrome.page.evaluate(() => window.__hollowtide.life());
  const hold = (on) => chrome.page.evaluate((on) => void (window.__hollowtide.paused = on), on);
  /** how many pixels in the middle of the picture change when a kind of animal is left out */
  const drawnAt = (eye, target, skip) =>
    chrome.page.evaluate(
      async ([eye, target, skip]) => {
        const h = window.__hollowtide;
        const pixels = async (png) => {
          const bitmap = await createImageBitmap(await (await fetch(png)).blob());
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext('2d');
          context.drawImage(bitmap, 0, 0);
          const side = Math.floor(bitmap.height / 3);
          return context.getImageData((bitmap.width - side) >> 1, side, side, side).data;
        };
        const withIt = await pixels(h.harness.capture([...eye, ...target], h.moment).png);
        h.harness.skipDraws(skip);
        const without = await pixels(h.harness.capture([...eye, ...target], h.moment).png);
        h.harness.skipDraws();
        let changed = 0;
        for (let i = 0; i < withIt.length; i += 4) {
          if (Math.abs(withIt[i] - without[i]) + Math.abs(withIt[i + 1] - without[i + 1]) > 12) changed++;
        }
        return changed;
      },
      [eye, target, skip],
    );
  for (const [id, kind, skip, away] of [
    ['turtle', 'turtle', 'turtles', 4],
    ['manta', 'manta', 'mantas', 7],
    ['jellies', 'jelly', 'jellies', 2.5],
  ]) {
    await chrome.page.evaluate((id) => window.__hollowtide.unlog(id), id); // (it may have happened by already)
    await hold(true); // (the moment stands while the animal is looked for, so that it stays where it was found)
    const at = (await life())[kind];
    if (!check(!!at, `${id}: the page knows where one is`)) continue;
    const eye =
      (await open(
        [at[0] + away, at[1] + 0.5, at[2]],
        [at[0] - away, at[1] + 0.5, at[2]],
        [at[0], at[1] + 0.5, at[2] + away],
      )) ?? at;
    const changed = await drawnAt(eye, at, skip);
    check(
      changed > 150,
      `${id}: it is drawn where the page thinks it is (${changed} pixels in the middle of the picture are its)`,
    );
    // (turned away from it before the moment runs on again: half a second with it in view puts it in the book,
    // and a machine that is busy can take that long between two steps of a test)
    await go(eye, [2 * eye[0] - at[0], 2 * eye[1] - at[1], 2 * eye[2] - at[2]]);
    await hold(false);
    await wait(1100);
    // (jellyfish keep company: with one behind there is as likely as not another ahead)
    const behind = id !== 'jellies' && (await found()).includes(id);
    const again = (await life())[kind];
    await go([again[0] + eye[0] - at[0], again[1] + eye[1] - at[1], again[2] + eye[2] - at[2]], again);
    const seen = await logged(id);
    check(
      !behind && seen,
      `${id}: not in the book with it behind the swimmer${behind ? ' (it was)' : ''}, in it with it in view${seen ? '' : ' (it was not)'}`,
    );
  }
  const school = (await life()).school;
  await go([school[0], school[1], school[2]], [school[0], school[1], school[2] - 5]);
  check(await logged('school'), 'school: in the book from the middle of it');
  // the whale, when she is passing: seen from eighteen metres off her side; and she cannot be swum through
  const whale = () => chrome.page.evaluate(() => window.__hollowtide.whale());
  await chrome.page.evaluate(() => window.__hollowtide.whale(66));
  await wait(300);
  const lines = await chrome.page.evaluate(() => window.__lines);
  check(
    lines.includes('Something large is coming down into the canyon'),
    'the first time she comes down unfound, a line says so (she comes from above, and not everyone has the sound on)',
  );
  let her = await whale();
  await go([her[0] - her[5] * 18, her[1], her[2] + her[3] * 18], her);
  check(await logged('whale'), 'whale: in the book with her in view, eighteen metres off');
  her = await whale();
  await go([her[0], her[1] + 0.4, her[2]], [her[0] + her[3] * 9, her[1], her[2] + her[5] * 9]);
  await wait(400);
  const [swimmer, now] = [await chrome.page.evaluate(() => window.__hollowtide.harness.camera()), await whale()];
  const k = Math.max(
    -5,
    Math.min(5.5, (swimmer.x - now[0]) * now[3] + (swimmer.y - now[1]) * now[4] + (swimmer.z - now[2]) * now[5]),
  );
  const off = Math.hypot(
    swimmer.x - now[0] - now[3] * k,
    swimmer.y - now[1] - now[4] * k,
    swimmer.z - now[2] - now[5] * k,
  );
  check(
    off > 1.9,
    `a swimmer put in the middle of her is ${off.toFixed(1)} m from her spine a moment later: outside her`,
  );
  await chrome.page.evaluate(() => window.__hollowtide.whale(-200)); // (and away she goes: the rest is not about her)
  // the reef sharks, on their circuit: asked where the one that goes alone is, and gone to. Not found with it
  // below and behind; found looking down at it from near by.
  const loner = async () => (await chrome.page.evaluate(() => window.__hollowtide.sharks()))[2];
  let shark = await loner();
  await go([shark[0], shark[1] + 4, shark[2]], [shark[0], shark[1] + 14, shark[2] + 0.1]);
  await chrome.page.evaluate(() => window.__hollowtide.unlog('reef')); // (one may have happened by already)
  await wait(900);
  const sharkBehind = (await found()).includes('reef');
  shark = await loner();
  await go([shark[0] + shark[3] * 2, shark[1] + 4.5, shark[2] + shark[5] * 2], shark);
  check(
    !sharkBehind && (await logged('reef')),
    'reef sharks: not in the book with one below and behind, in it looking down at one from near by',
  );

  // the nurse sharks, asleep on the sand: not found with one's back to them, found looking at them from near
  // by; a swimmer who comes that close stirs them, which raises the silt; and they cannot be swum through
  const pile = (await chrome.page.evaluate(() => window.__hollowtide.nurses())).at;
  const [ox, oz] = [Math.cos(pile[3]), Math.sin(pile[3])];
  const beside = [pile[0] + ox * 3.2, pile[1] + 1.2, pile[2] + oz * 3.2];
  const calm = await chrome.page.evaluate(() => window.__hollowtide.silt().all);
  await go(beside, [beside[0] + ox * 10, beside[1], beside[2] + oz * 10]);
  await chrome.page.evaluate(() => window.__hollowtide.unlog('nurse')); // (they lie not far from where the dive begins)
  await wait(900);
  const pileBehind = (await found()).includes('nurse');
  await go(beside, pile);
  check(
    !pileBehind && (await logged('nurse')),
    'nurse sharks: not in the book with them behind the swimmer, in it looking at them from three metres off',
  );
  await wait(1800);
  const roused = await chrome.page.evaluate(() => {
    const h = window.__hollowtide;
    return { stirred: h.nurses().stirred, silt: h.silt().all };
  });
  check(
    roused.stirred > 0.4 && roused.silt > calm + 20,
    `with the swimmer that close they stir (${roused.stirred.toFixed(2)} of the way), and ${roused.silt - calm} puffs of silt go up round them`,
  );
  await go([pile[0], pile[1] + 0.3, pile[2]], [pile[0] + ox * 9, pile[1], pile[2] + oz * 9]);
  await wait(400);
  const inPile = await chrome.page.evaluate(() => window.__hollowtide.harness.camera());
  const out = Math.hypot(inPile.x - pile[0], inPile.y - pile[1], inPile.z - pile[2]);
  check(
    out > 0.95,
    `a swimmer put in the middle of the pile is ${out.toFixed(1)} m from it a moment later: outside it`,
  );

  const top = await open([0, -2, 0], [10, -2, 7], [20, -2, 20]);
  await go(top, [top[0], 0, top[2] - 4]);
  check(await logged('surface'), 'surface: in the book from just under it');

  // ---- the card: one sight at a time, each with its picture; the first says how the book is opened
  await chrome.page.waitForFunction(() => document.getElementById('found').className === 'on', null, {
    timeout: 12_000,
  });
  const card = await chrome.page.evaluate(() => ({
    small: document.getElementById('found-count').textContent,
    name: document.getElementById('found-name').textContent,
    line: document.getElementById('found-line').textContent,
    picture: document.getElementById('found-picture').naturalWidth,
    top: document.getElementById('found').getBoundingClientRect().top,
  }));
  check(
    /^Logged · \d+ of 18/.test(card.small) &&
      card.name.length > 3 &&
      card.line.length > 10 &&
      card.picture === 384 &&
      card.top > 0,
    `a card comes down for what is found: "${card.small}", "${card.name}", with its picture`,
  );

  const firstCard = await chrome.page.evaluate(() => window.__firstCard);
  check(
    /^Logged · 1 of 18 · J opens the logbook$/.test(firstCard ?? ''),
    `the first card of all says how the book is opened: "${firstCard}"`,
  );

  // ---- the book: a page of the panel
  const pageNow = () =>
    chrome.page.evaluate(() => ({
      state: document.body.className,
      cards: document.querySelectorAll('#sights figure').length,
      pictures: [...document.querySelectorAll('#sights img')].filter((image) => image.naturalWidth === 384).length,
      sought: document.querySelectorAll('#sights .sought').length,
      count: document.getElementById('log-count').textContent,
      button: document.getElementById('open-log').textContent,
      aFound: document.querySelector('#sights figure:not(.sought) figcaption')?.textContent,
      aSought: document.querySelector('#sights .sought figcaption')?.textContent,
      focus: document.activeElement?.id,
      inside: document.getElementById('log').getBoundingClientRect().width <= innerWidth,
    }));
  const inBook = (await found()).length;
  await chrome.page.keyboard.press('KeyJ');
  await wait(900);
  const opened = await pageNow();
  check(
    opened.state === 'menu log' && opened.focus === 'log-back',
    `J opens the book over the paused world (${opened.state})`,
  );
  check(
    opened.cards === 18 && opened.pictures === inBook && opened.sought === 18 - inBook && opened.inside,
    `it has a card for each of the seventeen: ${opened.pictures} with a picture, ${opened.sought} still to find`,
  );
  check(
    opened.count.startsWith(`${inBook} of 18 found`) && opened.button === `Logbook ${inBook}/18`,
    `and says how many: "${opened.count}", and on the panel's button "${opened.button}"`,
  );
  check(
    /At noon · \d+ m down$/.test(opened.aFound ?? ''),
    `a sight found has its name, its line, the light and the depth: "${opened.aFound}"`,
  );
  check(
    (opened.aSought ?? '').length > 3 || inBook === 18,
    `one still to find has a hint and no name: "${opened.aSought}"`,
  );
  await chrome.page.keyboard.press('KeyJ');
  await wait(500);
  check((await state()).startsWith('playing'), 'J again goes back to the water it was opened from');
  await chrome.page.keyboard.press('Escape');
  await inState('menu');
  await chrome.page.click('#open-log');
  await wait(300);
  const fromPanel = await state();
  await chrome.page.click('#log-back');
  await wait(300);
  check(
    fromPanel === 'menu log' && (await state()) === 'menu',
    'from the panel a button opens it, and its own button goes back to the panel',
  );
  await chrome.page.click('#open-log');
  await wait(400);
  await chrome.page.keyboard.press('Escape');
  await wait(400);
  check((await state()).startsWith('playing'), 'and Esc from the book goes back to the water');
  await pad(X);
  await wait(300);
  const byPad = await state();
  await pad(B);
  await wait(300);
  check(byPad === 'menu log' && (await state()).startsWith('playing'), "a gamepad's X opens it, and B leaves");

  // ---- a photograph of a sight is the picture the book keeps of it
  await hold(true);
  const turtle = (await life()).turtle;
  const before = (await book()).found.turtle?.picture;
  const eye =
    (await open([turtle[0] + 6, turtle[1] + 1, turtle[2]], [turtle[0] - 6, turtle[1] + 1, turtle[2]])) ?? turtle;
  await hold(false);
  const where = (await life()).turtle;
  await go([where[0] + eye[0] - turtle[0], where[1] + 1, where[2] + eye[2] - turtle[2]], where);
  await chrome.page.keyboard.press('KeyP');
  await wait(500);
  const [download] = await Promise.all([
    chrome.page.waitForEvent('download', { timeout: 40_000 }),
    chrome.page.keyboard.press('Enter'),
  ]);
  await download.path();
  await wait(400);
  const savedLine = await text('note');
  const after = (await book()).found.turtle?.picture;
  check(
    /in the logbook: .*a green turtle/.test(savedLine) && !!after && after !== before,
    `a picture saved with a turtle in it is the book's picture of the turtle from then on: "${savedLine}"`,
  );
  await chrome.page.keyboard.press('KeyP');

  // ---- the book is there on the next visit; and can be emptied, asked twice
  const kept = (await found()).length;
  await chrome.open(host.origin + '/?level=2', { tuning: 'tuned' });
  await dive();
  check(
    (await text('open-log')) === `Logbook ${kept}/18`,
    `the next visit has the book as it was left: ${await text('open-log')}`,
  );
  await chrome.page.keyboard.press('KeyJ');
  await wait(700);
  const reopened = await pageNow();
  check(reopened.pictures === kept, `with its ${reopened.pictures} pictures`);
  await chrome.page.click('#log-new');
  await wait(200);
  const asked = await text('log-new');
  const still = (await found()).length;
  await chrome.page.click('#log-new');
  await wait(300);
  const emptied = await pageNow();
  check(
    /again/.test(asked) && still === kept && emptied.pictures === 0 && emptied.button === 'Logbook 0/18',
    `a new book is asked for twice ("${asked}"), and then it is empty`,
  );

  const gpuErrors = await chrome.page.evaluate(() => window.__hollowtide.harness.gpuErrors());
  check(gpuErrors.length === 0, `no shader or validation errors${gpuErrors.length ? ': ' + gpuErrors.join('; ') : ''}`);
  check(chrome.errors.length === 0, `no console errors${chrome.errors.length ? ': ' + chrome.errors.join('; ') : ''}`);
} finally {
  await chrome.close();
  host.close();
}
finish();
