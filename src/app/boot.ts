// Main-thread start-up, and the frame loop.
//
// In order: the settings, the device, the renderer and its pipelines, the page's controls, then the world from
// the generator worker while the loading bar reports on it, a first frame, and the menu. From then on the loop
// runs: dynamic resolution, the swimmer, a frame, the stats line.
import { createSoundscape } from '../audio/soundscape';
import { lookAt, updateBasis } from '../camera/camera';
import { FLY_SECONDS, flyPoint } from '../camera/path';
import { createIntent, createSwimmer, stepSwimmer, type Drive } from '../camera/controls';
import { loadSettings, markLoading, saveSettings, forgetSettings } from '../config/settings';
import { quality, type Level } from '../config/quality';
import { createGpu, StartupError } from '../gpu/context';
import {
  addFrame,
  addGpuTime,
  createDynRes,
  fixPixels,
  MAX_PIXELS,
  settle,
  SHARP,
  SMOOTH,
  OUT_OF_REACH,
} from '../render/dynres';
import { createRenderer } from '../render/renderer';
import { generateWorld, type Generated } from '../world/client';
import { CAMERA_RADIUS, rockDistance, type CollisionField } from '../world/collision';
import { checksum, type FromWorker, type ToWorker } from '../world/protocol';
import { createHud } from '../ui/hud';
import { bindInput } from '../ui/input';
import { createMenu } from '../ui/menu';
import { createHarness, type Harness } from './harness';
import { createBodyState, poseBody, stepBody, strokePull } from '../body/rig';
import { createNote } from '../ui/note';
import { FAITHFUL, TUNED } from '../config/tuning';
import { placeJellies } from '../world/jellies';
import { LOOP_RISE, LOOP_SQUASH, placeTurtles } from '../life/turtle';
import { viewFromHash, viewToHash } from '../camera/share';
import { moodNamed } from '../config/mood';
import { setShaderMood } from '../gpu/shader';
import { aimLamp } from '../render/lamp';
import { createBreath, stepBreath, stepWash } from '../body/breath';
import { TAN_HALF_FOV } from '../render/frame';
import { breathe } from '../gpu/turns';
import { actionOf, keyName, keyOf, learnLayout } from '../config/keys';
import { bindKeys } from '../ui/rebind';
import {
  classicOff,
  classicOn,
  coarse,
  calm,
  firstDive,
  LINK_COPIED,
  LINK_IN_BAR,
  LOADING,
  cap,
  nameKeysBy,
  PAD_KEYS,
  PAD_PANEL,
  PLACES,
  REMAKES,
  THIRTY,
  TOUR_OVER,
  tourHint,
  WHALE_COMING,
} from './lines';
import { createPhoto, type Photo } from './photo';
import { createGlow, SPARK_LIFE, stir, stirLife, stirSharks, stirSwimmer, stirWhale } from '../life/glow';
import { BED, createSleep, findRest, keepOff, NURSES, nursesAt, type Rest } from '../life/nurse';
import { chartPatrol, type Patrol } from '../life/patrol';
import { createShoal, SHARK_FLOATS, SHARKS, sharksAt } from '../life/shark';
import { createSilt, raise, SILT_LIFE, stirSeabed } from '../life/silt';
import { createWake, setBed, setStir, swimmerStirs } from '../render/stir';
import {
  chartPassageGently,
  FIRST_AFTER,
  inTheWay,
  keepOut,
  routeAt,
  WHALE_FLOATS,
  whaleAt,
  type Passage,
} from '../life/whale';
import { loadBook, saveBook } from '../log/book';
import { createSpotter, SEEN, SIGHTS, type Sight, type Waters } from '../log/sights';
import { createLogbook } from '../ui/logbook';
import { mantaAt, schoolAt, schoolsOf, turtleAt, type School } from '../life/whereabouts';

export interface BootReport {
  adapter: string;
  level: Level;
  size: [width: number, height: number];
  /** milliseconds from the start of navigation until the menu is up */
  loadMs?: number;
  /** harness builds only: a 16 MB buffer sent to the worker and back by transfer */
  worker?: { megabytes: number; roundTripMs: number; detached: boolean; intact: boolean };
}

declare global {
  interface Window {
    /** A handle for tests and harnesses; `ready` is set once start-up has finished or failed. */
    __hollowtide?: {
      ready?: boolean;
      error?: string;
      report?: BootReport;
      harness?: Harness;
      /** frames drawn by the loop so far */
      frames?: number;
      /** harness builds: the moment the world is drawn at, in seconds */
      moment?: number;
      /** the light the world is drawn in, once the shaders for it are in use: 'noon', 'dusk' or 'moon' */
      light?: string;
      /** set by a test to stop the loop drawing, so that only the frames it asks for exist */
      paused?: boolean;
      /** harness builds: how many of the swimmer's own bubbles are in the water */
      ownBubbles?: () => number;
      /** harness builds: where the first turtle, manta, school of fish and jellyfish are at this moment */
      life?: () => Record<string, number[] | null>;
      /** harness builds: takes a sight out of the logbook again */
      unlog?: (id: string) => void;
      /** harness builds: the glow's sparks so far, the swimmer's own among them, and whether any are being drawn */
      sparks?: () => { all: number; byHand: number; drawn: boolean };
      /** harness builds: lets a number of sparks go round a point */
      stir?: (x: number, y: number, z: number, count: number) => void;
      /**
       * harness builds: where the whale is and how she heads, or null; given a number, first has her that many
       * seconds into a passage (or, negative, that long before one)
       */
      whale?: (into?: number, later?: number) => number[] | null;
      /** harness builds: how long the whale's way through this world is, metres (0: there is none) */
      passage?: () => number;
      /**
       * harness builds: what stands in the whale's way (life/whale.ts), or null if she has none; or, given a
       * heading and which way round, in the way she would have on that heading
       */
      inTheWay?: (heading?: number, side?: number) => number[][] | null;
      /** harness builds: the kelp, four floats a column (x, the foot's y, z, its height) */
      kelp?: () => number[];
      /**
       * harness builds: where each reef shark is and how it heads, or null if there are none; given a number,
       * as they are at that scene time
       */
      sharks?: (at?: number) => number[][] | null;
      /** harness builds: the sharks' circuit, four floats a metre (x, y, z, the room to either side), or null */
      patrol?: () => number[] | null;
      /** harness builds: charts the circuit again on the page, and says what came of it */
      chart?: (ring?: [number, number][]) => string;
      /**
       * harness builds: where the nurse sharks lie (the middle of the pile and the way it faces; then eight
       * floats a sleeper), how far they are stirred, and how they are drawn; or null if they have no place.
       * Given places to look near (x, z each), they are moved to the first that has room for them; given how
       * far they are stirred, they are drawn so.
       */
      nurses?: (
        haunts?: [number, number][] | null,
        stirred?: number,
      ) => { at: number[]; lie: number[]; stirred: number; drawn: number[] } | null;
      /** harness builds: what stirs the water (render/stir.ts: four floats a thing), as the shaders are given it */
      stirs?: () => Float32Array;
      /** harness builds: puffs of silt raised so far, and whether any are being drawn; given a place, raises some under it */
      silt?: (x?: number, y?: number, z?: number, count?: number) => { all: number; drawn: boolean };
    };
  }
}

const TRANSFER_BYTES = 16 << 20;
/**
 * Settled for thirty frames a second: above this much GPU time (ms) a frame cannot keep up with a sixty-hertz
 * screen and every second one is drawn; it has to fall below the second number before every one is drawn again.
 */
const EVEN_ABOVE = 14.5;
const EVEN_BELOW = 11.5;
/** Where the swimmer's place is kept while the page starts over (for this tab only, and read once). */
const RESUME = 'hollowtide-resume';
/** Seconds of a dive before anything is looked for (the eyes take that long to open). */
const EYES_OPEN = 2.8;
/** Seconds after the dive at which the first of the first dive's lines comes up, and from one line to the next. */
const HINT_AT = 3;
const HINT_EVERY = 5.5;
/** The home view: which stretch of the scripted flight it drifts along (seconds of it), and how fast. */
const HOME_FROM = 8.5; // the wreck in its shafts of light...
const HOME_SPAN = 27; // ...on through the kelp forest, and back
const HOME_SPEED = 0.3;
/** How much wider the view gets on the scooter at full pull (as a share of the field of view's tangent). */
const WIDE_AT_SPEED = 0.16;

/**
 * Harness builds only: tells a listener on 127.0.0.1 how start-up went. Safari cannot be driven without a
 * setting the user has to switch on, so the page reports for itself. Loopback only, and only on request.
 */
function tell(key: string, value: unknown): void {
  if (!__HARNESS__) return;
  const to = new URLSearchParams(location.search).get('report');
  if (to && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(to)) {
    new Image().src = `${to}?${key}=${encodeURIComponent(JSON.stringify(value))}`;
  }
}

/** The next message of one type from the worker; rejects if the worker reports or throws an error first. */
function reply<T extends FromWorker['type']>(
  worker: Worker,
  type: T,
  timeoutMs = 15_000,
): Promise<Extract<FromWorker, { type: T }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`the worker did not answer "${type}" within ${timeoutMs / 1000} s`));
    }, timeoutMs);
    const stop = () => {
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onMessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'error') {
        stop();
        reject(new Error(`worker failed in ${data.stage}: ${data.message}`));
      } else if (data.type === type) {
        stop();
        resolve(data as Extract<FromWorker, { type: T }>);
      }
    };
    const onError = (event: ErrorEvent) => {
      stop();
      reject(new Error(`worker error: ${event.message}`));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
  });
}

/** Starts the worker from the page's own script and sends a buffer there and back. */
async function workerRoundTrip(createWorker: () => Worker): Promise<NonNullable<BootReport['worker']>> {
  const worker = createWorker();
  await reply(worker, 'ready');
  const buffer = new ArrayBuffer(TRANSFER_BYTES);
  const words = new Uint32Array(buffer);
  for (let i = 0; i < words.length; i++) words[i] = Math.imul(i, 2654435761);
  const expected = checksum(buffer);
  const start = performance.now();
  worker.postMessage({ type: 'echo', buffer } satisfies ToWorker, [buffer]);
  const detached = buffer.byteLength === 0; // a transferred buffer is empty on the sending side
  const echo = await reply(worker, 'echo');
  const roundTripMs = performance.now() - start;
  worker.terminate();
  const intact =
    echo.buffer.byteLength === TRANSFER_BYTES && echo.checksum === expected && checksum(echo.buffer) === expected;
  return { megabytes: TRANSFER_BYTES >> 20, roundTripMs, detached, intact };
}

export async function bootMain(createWorker: () => Worker): Promise<void> {
  const hook: NonNullable<Window['__hollowtide']> = (window.__hollowtide = { frames: 0 });
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const params = new URLSearchParams(location.search);
  // harness builds can be told to forget what was remembered: for a browser that keeps it from run to run
  if (__HARNESS__ && params.has('forget')) forgetSettings();
  const settings = loadSettings();
  nameKeysBy((action) => keyName(keyOf(settings.keys, action)));
  // dev and harness builds can force the detail level with ?level=0|1|2
  const forced = __DEV__ || __HARNESS__ ? params.get('level') : null;
  if (forced === '0' || forced === '1' || forced === '2') settings.level = Number(forced) as Level;
  const level = settings.level;
  // dev and harness builds can force the light with ?mood=dusk
  // (beside the settings, not in them: what a test asks for is not to be remembered)
  // ...and a link to a view is followed in the light it was taken in (noon, if it names none), for this visit
  const linked = viewFromHash(location.hash);
  const moodName = ((__DEV__ || __HARNESS__) && params.get('mood')) || linked?.[5] || settings.mood;

  // the page's controls exist before anything can go wrong, so a failure has somewhere to be shown
  const intent = createIntent();
  const menu = createMenu(level, moodNamed(moodName).name, canvas, settings, {
    onWake: () => wake?.(),
    onSettings: () => applySettings(),
    onDive() {
      sound?.wake();
      // phones: go fullscreen and ask for landscape; where that is refused the page's CSS rotation still applies
      if (settings.mobile) {
        const landscape = () =>
          (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
        void document.documentElement
          .requestFullscreen?.()
          ?.then(landscape)
          .catch(() => 0);
      } else input?.capture();
    },
    onToggle(open) {
      if (open) pausedAt = performance.now();
      if (open) hush();
      if (open) input?.release();
      else unbind();
    },
    onLevel(next) {
      // another level is another world: remember it and start over (what the screen settled on no longer applies)
      saveSettings({ ...settings, level: next, pixels: Infinity, detail: 1 }, 0);
      keepPlace();
      location.reload();
    },
    onMood: (name) => relight(name),
  });
  let sound: ReturnType<typeof createSoundscape> | null = null;
  /** Puts the swimmer where they wake (set once there is a world to wake in). */
  let wake: (() => void) | null = null;
  /** Puts the settings into effect and remembers them (set once there is something to apply them to). */
  let applySettings: () => void = () => undefined;
  /**
   * Before the page starts over for another light or another level of detail: notes where the swimmer is, so
   * that they come back there and not to the home view (set once there is a swimmer to place).
   */
  let keepPlace: () => void = () => undefined;
  let input: ReturnType<typeof bindInput> | null = null;
  /** when the panel last opened (performance.now()) */
  let pausedAt = 0;
  /** changes the light, once there is a renderer to change it in */
  let relight: (name: string) => void = () => undefined;
  /** takes down the line at the bottom of the picture, once there is one */
  let hush: () => void = () => undefined;
  /** stops waiting for a key that was being chosen in the panel */
  let unbind: () => void = () => undefined;
  /** notes that the swimmer has been in the water in the light that is on (for the logbook) */
  let lit: () => void = () => undefined;
  /** opens the logbook, or closes it */
  let toggleLog: () => void = () => undefined;

  try {
    menu.progress('Diving…', 0.02);
    const gpu = await createGpu(canvas);
    // out of memory, or the driver gave up: start again a level lower, or on Low say what happened
    void gpu.device.lost.then((info) => {
      if (info.reason === 'destroyed') return; // the page is closing
      if (level < 2) {
        saveSettings({ ...settings, level: (level + 1) as Level, pixels: Infinity, detail: 1 }, 0);
        location.reload();
      } else menu.fail('The graphics device was lost. Reload the page to try again.');
    });

    // ---- the world. Dev and harness builds can be told where it comes from: ?world=reference draws a dump of
    // the original's world (npm run ref:dump), ?world=none starts without one (tests bring their own).
    const source = __DEV__ || __HARNESS__ ? params.get('world') : null;
    let making: Promise<Generated> | null = null;
    if (source !== 'reference' && source !== 'none') {
      // a load that takes the tab down leaves this mark, and the next visit starts a level lower
      markLoading(true);
      addEventListener('pagehide', () => markLoading(false));
      // it starts being made at once, alongside the shader compilation below: neither waits for the other
      // ?seed=7 (any whole number) grows other plants and rocks on the same seabed
      const seed = /^\d{1,9}$/.test(params.get('seed') ?? '') ? +params.get('seed')! : 0;
      making = generateWorld(gpu.device, createWorker, level, {
        onProgress: (stage, fraction) => menu.progress(LOADING[stage], 0.08 + 0.86 * fraction),
        seed,
      });
      making.catch(() => 0); // a failure is reported where the world is awaited, not as an unhandled rejection
    } else menu.progress('Compiling shaders…', 0.05);
    // what a frame's GPU time is steered towards: with thirty frames a second asked for, there is time for a
    // sharp picture whichever of the two was chosen
    const aim = () => (settings.sharp || settings.fps === 30 ? SHARP : SMOOTH);
    const dynres = createDynRes(settings.pixels, settings.detail, settings.mobile, aim());
    let gpuMs = 0;
    // dev and harness builds can draw with the original's own distances: ?tuning=faithful
    let tuning = (__DEV__ || __HARNESS__) && params.get('tuning') === 'faithful' ? FAITHFUL : TUNED;
    // (for measuring: ?coarseShafts=0 marches the shafts at half size whatever the size of the picture)
    if (__HARNESS__ && params.get('coarseShafts') === '0') tuning = { ...tuning, coarseShafts: false };
    // (and ?stirred=0 leaves the plants and the seabed unanswering, to see what their answering costs)
    if (__HARNESS__ && params.get('stirred') === '0') tuning = { ...tuning, stirred: false };
    // the light the shaders are built for: what was chosen in the menu
    let mood = moodNamed(moodName);
    setShaderMood(mood);
    const renderer = await createRenderer(gpu, quality(level), tuning, (ms) => {
      gpuMs = ms;
      addGpuTime(dynres, ms);
    });
    /** photo mode, once the page has got as far as having one: it can move the exposure */
    let photo: Photo | null = null;
    const lightUp = () => (renderer.exposure = mood.exposure * 2 ** (photo?.stops ?? 0));
    lightUp();
    hook.light = mood.name;
    // ---- another light, picked in the panel or on the home view. The light is built into the shaders, so those
    // that have it in them are made again, while the picture goes on as it was; then the world comes up out of
    // black in the new light. The world itself, the shadows and the swimmer's place are untouched. One change at
    // a time, and always towards the light picked last.
    let wanted: string = mood.name;
    let turn = Promise.resolve();
    relight = (name) => {
      wanted = name;
      settings.mood = name;
      saveSettings(settings, fullPixels());
      // (a link this page was opened by names a light of its own: it has been followed, and now gives way)
      history.replaceState(null, '', location.href.replace(/#.*$/, ''));
      menu.setMood(name);
      turn = turn
        .then(async () => {
          if (mood.name === wanted) return;
          mood = moodNamed(wanted);
          setShaderMood(mood);
          await renderer.relight();
          lightUp();
          hook.light = mood.name;
          if (dived) lit();
          menu.fade();
          settle(dynres);
        })
        .catch(() => undefined); // (a device that is lost says so by itself)
    };
    performance.mark('hollowtide:renderer');
    tell('stage', 'renderer');
    renderer.pixelBudget = dynres.pixels;
    renderer.detail = dynres.detail;
    renderer.resize();

    const info = gpu.adapter.info;
    hook.report = {
      adapter: [info.vendor, info.architecture, info.description].filter(Boolean).join(' '),
      level,
      size: [renderer.targets.width, renderer.targets.height],
    };
    const harness = __DEV__ || __HARNESS__ ? createHarness(renderer, createWorker) : null;
    if (harness) hook.harness = harness;
    // ?selftest: a 16 MB round trip through the worker, as a check of transfers on this browser
    if (__HARNESS__ && params.has('selftest')) hook.report.worker = await workerRoundTrip(createWorker);

    let collision: CollisionField | null = null;
    let collisionReady: Promise<void> | null = null;
    let mantas: Float32Array | null = null;
    let schools: School[] = [];
    /** the whale's way through this world, the scene time of the first dive (she comes a while after it) */
    let passage: Passage | null = null;
    /** (harness builds look at what is in her way: the kelp she was charted round) */
    let keptKelp: Float32Array = new Float32Array(0);
    let firstDived = Infinity;
    const whales = new Float32Array(WHALE_FLOATS * 2);
    let toldOfHer = false;
    /** the reef sharks: their circuit of this world, where they are, and what they remember of the swimmer */
    let patrol: Patrol | null = null;
    const sharks = new Float32Array(SHARK_FLOATS * SHARKS);
    const shoal = createShoal();
    /** the nurse sharks: where they lie in this world, how they lie now, and how far they are stirred */
    let rest: Rest | null = null;
    let keptThings: Float32Array = new Float32Array(0);
    const nurses = new Float32Array(SHARK_FLOATS * NURSES);
    const sleep = createSleep();
    /** They have a place: what grows there is pressed flat, and what is small is cleared from it (render/stir.ts). */
    const bedDown = (bed: Rest | null) => {
      rest = bed;
      setBed(renderer.scene.stirData, bed?.at[0] ?? 0, bed?.at[1] ?? 0, bed?.at[2] ?? 0, bed ? BED : 0);
      if (!bed) renderer.nurses = null;
    };
    let viewpoints: number[][] = [];
    if (source === 'reference') {
      menu.progress('Loading the reference world…', 0.5);
      viewpoints = await harness!.loadReferenceWorld('/fixtures/');
    } else if (making) {
      const made = await making;
      const kelp = made.world.kelp; // (kept: it is not sent to the GPU)
      // (and where the mantas and the schools of fish are, which the logbook looks for)
      mantas = made.world.mantas.slice();
      schools = schoolsOf(made.world.fish);
      if (harness) harness.fishSample = made.world.fish.slice(0, 8 * 400);
      await renderer.setWorld(made.world);
      performance.mark('hollowtide:uploaded');
      tell('stage', 'uploaded');
      // what the swimmer collides with follows a moment later: nothing on screen waits for it
      // and so do the swimmer's arms, which are not seen before the dive
      collisionReady = Promise.all([made.collision, made.body, made.turtle]).then(async ([field, body, turtle]) => {
        collision = field;
        renderer.setBody(body);
        // jellyfish and turtles go where there is open water, which the collision field knows. (Each of these
        // steps in a turn of its own: together they were one task of 90 ms on a warm machine.)
        await breathe();
        if (tuning.jellies) renderer.setJellies(placeJellies(made.world.viewpoints, field));
        await breathe();
        const turtles = tuning.turtles ? placeTurtles(made.world.viewpoints, field, kelp) : null;
        await breathe();
        if (turtles) renderer.setTurtles(turtle, turtles);
        await breathe();
        // The whale's way through, if there is water for her in this world: found a few ways at a time (all at
        // once it is tens of milliseconds, which a page that is starting has not got to spare). Her mesh comes
        // when the worker has sculpted it, after the swimmer's body.
        keptKelp = kelp;
        if (tuning.whale) {
          const [way, whale] = await Promise.all([chartPassageGently(field, kelp, breathe), made.whale]);
          renderer.setWhale(whale);
          passage = way;
        }
        // the reef sharks' circuit was charted where the world was made; with no way round it they stay away
        if (tuning.sharks) {
          const [circuit, shark] = await Promise.all([made.patrol, made.shark]);
          if (circuit) renderer.setSharks(shark);
          patrol = circuit;
          // and so was the place where the nurse sharks lie, if this world has one
          const [bed, nurse] = await Promise.all([made.rest, made.nurse]);
          if (bed) renderer.setNurses(nurse);
          bedDown(bed);
          if (__HARNESS__) keptThings = await made.things;
        }
        // (told last: tests take this as the sign that everything that lives here has been placed)
        if (harness) harness.collision = field;
      });
      if (harness) harness.generatedViewpoints = made.world.viewpoints;
      viewpoints = made.world.viewpoints;
      setTimeout(markLoading, 15_000, false); // the load counts as survived after 15 s of frames
    }
    const goTo = (index: number) => {
      const view = viewpoints[index] as [number, number, number, number, number, number] | undefined;
      if (view) lookAt(renderer.camera, ...view);
    };
    goTo(0);

    // ---- controls and sound
    const camera = renderer.camera;
    const swimmer = createSwimmer();
    let body = createBodyState();
    let breath = createBreath();
    const glow = createGlow();
    /** the silt off the seabed, and where the swimmer was a moment ago (plants are still settling behind them) */
    const silt = createSilt();
    const trail = createWake();
    /** where the swimmer was a frame ago */
    const was = [0, 0, 0];
    const drive: Drive = { gain: 1, jet: false };
    if (__HARNESS__) {
      hook.ownBubbles = () => {
        let n = 0;
        for (let i = 3; i < breath.data.length; i += 8) if (breath.data[i]! > 0) n++;
        return n;
      };
    }
    // the home view drifts along the scripted flight, slowly, there and back
    const flight = new Float64Array(6);
    let homeClock = 0;
    // ---- a swimmer who was in the water when the page started over comes back where they were
    let dived = false;
    /** the scene time of the last dive */
    let wokeAt = 0;
    let kept: ReturnType<typeof viewFromHash> = null;
    let keptLamp: boolean | null = null;
    let keptStats = false;
    try {
      type Kept = { at?: string; lamp?: boolean; stats?: boolean };
      const record = JSON.parse(sessionStorage.getItem(RESUME) ?? 'null') as Kept | null;
      keptStats = !!record?.stats;
      sessionStorage.removeItem(RESUME); // once: a reload by hand goes to the home view as ever
      kept = record ? viewFromHash(record.at ?? '') : null;
      keptLamp = kept ? !!record!.lamp : null;
    } catch {
      // storage can be blocked: then the page simply starts at the home view
    }
    const resuming = kept !== null;
    // (harness builds give the first dive's hints only when asked with ?hints: a test waits for lines of its own)
    const hinting = !__HARNESS__ || params.has('hints');
    keepPlace = () => {
      try {
        // (the stats line is kept as well, and that also for someone who has not dived yet)
        const record = { at: dived ? viewToHash(camera) : '', lamp: lampOn, stats: hud.on };
        sessionStorage.setItem(RESUME, JSON.stringify(record));
      } catch {
        // as above
      }
    };
    wake = () => {
      dived = true;
      wokeAt = time;
      if (firstDived === Infinity) firstDived = time;
      lit();
      // still, at the first viewpoint, arms down; or where a link to a view says, if this page was opened by
      // one; or where the swimmer was (a place they had swum to: it is not asked whether it is in the rock)
      goTo(0);
      const view = linked;
      if (kept) [camera.x, camera.y, camera.z, camera.yaw, camera.pitch] = kept;
      else if (view && collision && rockDistance(collision, view[0], view[1], view[2]) < -CAMERA_RADIUS) {
        [camera.x, camera.y, camera.z, camera.yaw, camera.pitch] = view;
      }
      kept = null;
      Object.assign(swimmer, createSwimmer());
      body = createBodyState();
      breath = createBreath();
      breath.dirty = true;
      // Once the eyes are open: a reminder for whoever chose the glide on an earlier visit, and on the first dive
      // in this browser the few things worth knowing, a line at a time. They stop for the panel or a mode, and
      // are not said again once the last has been.
      const first = hinting && !settings.hinted && !resuming;
      const lines = [...(settings.classic ? [classicOn()] : []), ...(first ? firstDive(settings.classic) : [])];
      const say = (i: number) => {
        if (i >= lines.length || menu.open || photo!.on || tour >= 0) return;
        // (a line that is up is left its time: the one about thirty frames a second may be)
        if (note.showing()) return void setTimeout(say, 1000, i);
        note(lines[i]!);
        if (first && i === lines.length - 1) {
          settings.hinted = true;
          saveSettings(settings, fullPixels());
        }
        setTimeout(say, HINT_EVERY * 1000, i + 1);
      };
      setTimeout(say, HINT_AT * 1000, 0);
    };
    const hud = createHud(document.getElementById('stats')!);
    if (keptStats) hud.toggle();
    const note = createNote(document.getElementById('note')!);
    hush = note.clear;
    // ---- the logbook (log/sights.ts has what there is to find, and how each is seen)
    const book = loadBook();
    const spot = createSpotter();
    const logbook = createLogbook(book, () => {
      book.found = {};
      book.lights = [mood.name];
      saveBook(book);
      logbook.show();
    });
    logbook.count();
    const waters: Waters = {
      camera: renderer.camera,
      time: 0,
      field: null,
      turtles: null,
      mantas: null,
      jellies: null,
      schools: [],
      whale: null,
      sharks: null,
      nurses: null,
      sparks: 0,
      lights: 0,
      reach: 1,
    };
    /** Brings what the logbook knows of the water up to the moment. */
    const look = (reach: number) => {
      Object.assign(waters, { time, field: collision, turtles: renderer.turtles, jellies: renderer.jellies });
      Object.assign(waters, { mantas, schools, lights: book.lights.length, reach });
    };
    /**
     * Sights are for a swimmer in the water, swimming: not the home view, not the tour, and not in the first
     * moments of a dive, while the eyes are still opening.
     */
    const sighting = () => dived && !menu.open && tour < 0 && time - wokeAt > EYES_OPEN;
    /** the swimmer has been in the water in the light that is on now */
    lit = () => {
      if (book.lights.includes(mood.name)) return;
      book.lights.push(mood.name);
      saveBook(book);
    };
    /** a small picture of the frame that has just been drawn: what the eye had in the middle of it */
    const thumb = document.createElement('canvas');
    [thumb.width, thumb.height] = [384, 216];
    const snap = () => {
      const [w, h] = [canvas.width, canvas.height];
      const [sw, sh] = w * 9 > h * 16 ? [(h * 16) / 9, h] : [w, (w * 9) / 16];
      thumb.getContext('2d')!.drawImage(canvas, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, 384, 216);
      return thumb.toDataURL('image/jpeg', 0.72);
    };
    /**
     * A sight goes into the book, with a picture of the frame just drawn (call it straight after a frame). Found
     * for the first time, it is said: a card, two notes, and with the very first how the book is opened.
     */
    const log = (sight: Sight, say = true) => {
      const before = book.found[sight.id];
      const picture = snap();
      book.found[sight.id] = before
        ? { ...before, picture }
        : { at: Date.now(), light: mood.name, depth: -renderer.camera.y, picture };
      saveBook(book);
      logbook.count();
      if (before || !say) return;
      const count = SIGHTS.filter((each) => book.found[each.id]).length;
      const how = coarse() ? 'the logbook is in the panel' : `${cap('KeyJ')} opens the logbook`;
      logbook.announce(sight, picture, count === 1 ? how : '');
      if (count === SIGHTS.length)
        logbook.say('The logbook is full', 'There is nothing here you have not seen. It is worth another look.');
      sound!.found();
    };
    /** The book, from the water or from the panel, and back to where it was opened from. */
    let logFromWater = false;
    toggleLog = () => {
      if (logbook.shown) {
        logbook.hide();
        if (logFromWater) menu.press();
        return;
      }
      logFromWater = !menu.paused;
      if (logFromWater) {
        document.exitPointerLock?.();
        menu.show(true);
      }
      if (menu.paused) logbook.show();
    };
    document.getElementById('open-log')!.onclick = () => {
      logFromWater = false;
      logbook.show();
    };
    document.getElementById('log-back')!.onclick = () => logbook.hide();
    if (__HARNESS__) {
      hook.passage = () => passage?.length ?? 0;
      hook.inTheWay = (heading, side) =>
        collision && (heading !== undefined || passage)
          ? inTheWay(collision, keptKelp, heading === undefined ? passage! : routeAt(heading, side))
          : null;
      hook.kelp = () => [...keptKelp];
      hook.whale = (into, later = 0) => {
        if (into !== undefined) firstDived = time - FIRST_AFTER - into;
        // (and she is drawn there in the frames a test asks for while the loop stands; `later` is that many
        // seconds further into her strokes, for looking at how she moves)
        const her =
          passage && firstDived < Infinity
            ? whaleAt(passage, time - firstDived, time + later, renderer.camera, whales)
            : null;
        renderer.whales = her && whales;
        return her;
      };
      hook.sparks = () => ({ all: glow.total, byHand: glow.byHand, drawn: renderer.sparks });
      hook.stirs = () => renderer.scene.stirData;
      hook.patrol = () => (patrol ? [...patrol.way] : null);
      hook.chart = (ring) => {
        const said: string[] = [];
        const charted = collision && chartPatrol(collision, keptKelp, ring, (what) => said.push(what));
        return said.join('; ') || (charted ? `a way of ${charted.length} m` : 'nothing to chart from');
      };
      hook.nurses = (haunts, stirred) => {
        if (haunts && collision) bedDown(findRest(collision, keptKelp, keptThings, patrol, haunts));
        if (!rest) return null;
        if (stirred !== undefined) sleep.stirred = stirred;
        nursesAt(rest, time, 0, camera, sleep, nurses);
        renderer.nurses = nurses;
        return { at: [...rest.at], lie: [...rest.lie], stirred: sleep.stirred, drawn: [...nurses] };
      };
      hook.sharks = (at) => {
        if (!patrol) return null;
        if (at !== undefined) {
          sharksAt(patrol, at, 0, camera, shoal, sharks);
          renderer.sharks = sharks;
        }
        return shoal.where.map((each) => [...each]);
      };
      hook.silt = (x, y, z, count = 0) => {
        if (tuning.stirred && collision && x !== undefined && y !== undefined && z !== undefined) {
          raise(silt, 9, collision, time, 1, count, x, y, z, 3, 0.5, 0, 0, Math.random);
          renderer.setSilt(silt.data, silt.next, silt.fresh);
          silt.fresh = 0;
        }
        return { all: silt.total, drawn: renderer.silt };
      };
      hook.stir = (x, y, z, count) => void stir(glow, 99, time, 1, count, x, y, z, 0.6, 0.2, Math.random);
      hook.unlog = (id) => {
        delete book.found[id];
        saveBook(book);
        logbook.count();
      };
      hook.life = () => ({
        turtle: renderer.turtles && turtleAt(renderer.turtles, 0, time, LOOP_RISE, LOOP_SQUASH, []),
        manta: mantas && mantaAt(mantas, 0, time, []),
        school: schools[0] ? schoolAt(schools[0], time, 0, []) : null,
        jelly: renderer.jellies && [...renderer.jellies.slice(0, 3)],
      });
    }

    // ---- keys can be chosen: the caps in the panel's list are buttons (ui/rebind.ts)
    const rebind = bindKeys(settings.keys, note, () => saveSettings(settings, fullPixels()));
    unbind = rebind.cancel;
    void learnLayout().then(rebind.refresh);
    sound = createSoundscape(camera, settings.muted);
    input = bindInput(canvas, intent, {
      onGesture: () => sound!.wake(),
      menuOpen: () => menu.open,
      lookSpeed: () => [settings.sensitivity, settings.invertY ? -settings.sensitivity : settings.sensitivity],
      onPadButton() {
        menu.press();
        if (menu.paused) note(PAD_PANEL);
      },
      onPadBack: () => menu.paused && menu.press(),
      bound: (code) => actionOf(settings.keys, code),
      onKey(code) {
        if (code === 'KeyH') hud.toggle();
        else if (code === 'Pad') note(PAD_KEYS);
        else if (code === 'KeyM') toggleMute();
        else if (code === 'KeyL') shareView();
        else if (code === 'KeyF') toggleLamp();
        else if (code === 'KeyC') {
          // the original's steady glide with no body in view, or strokes and the scooter. It is remembered, so
          // it is said: arms that are simply gone on the next visit would look like a fault
          settings.classic = !settings.classic;
          saveSettings(settings, fullPixels());
          menu.sync();
          note(settings.classic ? classicOn() : classicOff());
        } else if (code === 'KeyJ') toggleLog();
        else if (photo!.key(code)) return;
        else if (code === 'KeyT') setTour(tour < 0);
        else if (code === 'Escape') {
          // The panel (which ends photo mode and the tour), and out of it again. Not within a fifth of a second
          // of its opening: the Esc that gives the mouse back opens it, and the same press may still arrive here.
          // (No longer than that: a second press half a second after the first is meant, and was being lost.)
          if (!menu.paused) menu.show(true);
          else if (performance.now() - pausedAt > 200) menu.press();
        } else if (code >= 'Digit1' && code <= 'Digit6') {
          const index = code.charCodeAt(5) - 49;
          goTo(index);
          note(`${index + 1} · ${PLACES[index]!}`);
        }
      },
    });
    // ---- the lamp: F switches it, and so does a button. By moonlight it starts switched on
    let lampOn = keptLamp ?? (linked ? linked[6] : mood.name === 'moon');
    let lampLevel = 0;
    const lampButton = document.getElementById('lamp')!;
    const toggleLamp = () => {
      lampOn = !lampOn;
      lampButton.setAttribute('aria-pressed', String(lampOn));
      note(lampOn ? 'Lamp on' : 'Lamp off');
    };
    lampButton.setAttribute('aria-pressed', String(lampOn));
    lampButton.onclick = toggleLamp;

    // ---- sound on and off: the M key, and a button for where there are no keys
    const muteButton = document.getElementById('mute')!;
    const showMuted = () => muteButton.setAttribute('aria-pressed', String(settings.muted));
    const toggleMute = () => {
      settings.muted = !settings.muted;
      sound!.setMuted(settings.muted);
      saveSettings(settings, fullPixels());
      showMuted();
      note(settings.muted ? 'Sound off' : 'Sound on');
    };
    muteButton.onclick = () => {
      sound!.wake();
      toggleMute();
    };
    showMuted();

    // ---- a link to this view: where the swimmer is and which way they look, in the address after the #
    const shareView = () => {
      const link = location.href.replace(/#.*$/, '') + viewToHash(camera, mood.name, lampOn);
      history.replaceState(null, '', link);
      const copied = navigator.clipboard?.writeText(link);
      if (copied)
        copied.then(
          () => note(LINK_COPIED),
          () => note(LINK_IN_BAR),
        );
      else note(LINK_IN_BAR);
    };

    const deviceWidth = () => Math.max(2, Math.round(canvas.clientWidth * devicePixelRatio));
    const fullPixels = () =>
      Math.min(MAX_PIXELS, deviceWidth() * Math.max(2, Math.round(canvas.clientHeight * devicePixelRatio)));
    // a resolution that was asked for is not the controller's to trade
    fixPixels(dynres, settings.resolution, fullPixels());

    // ---- photo mode (app/photo.ts): it ends the tour, takes the arms out of the picture at once, and can move
    // the exposure
    const shots = (photo = createPhoto({
      renderer,
      canvas,
      note,
      bound: (code) => actionOf(settings.keys, code),
      fullPixels,
      changed() {
        if (shots.on) {
          setTour(false);
          body.shown = 0;
        }
        lightUp();
      },
      resized: () => settle(dynres),
      // what a photograph has of a sight goes into the logbook: its picture there is the last one taken of it
      taken() {
        if (!sighting()) return '';
        look(1.8);
        const kept = SIGHTS.filter((sight) => SEEN[sight.id]!(waters));
        for (const sight of kept) log(sight, !book.found[sight.id]);
        return kept.length ? ` · in the logbook: ${kept.map((sight) => sight.name.toLowerCase()).join(', ')}` : '';
      },
    }));

    // ---- the tour: the camera flies the scripted flight; any swimming key takes over where it has got to
    let tour = -1; // seconds into it, or -1
    const setTour = (on: boolean) => {
      if (on === tour >= 0) return;
      tour = on ? 0 : -1;
      if (on) {
        shots.set(false);
        Object.assign(swimmer, createSwimmer());
        menu.fade();
        note(tourHint());
      }
    };
    // The detail level is built into the world: picking another starts the page over, which is said while the
    // pointer or the focus is on one. Other buttons have a line of their own to say (data-tip). Not for
    // fingers: there is no pointing without pressing, and on a phone the line would lie over the panel.
    const tipped = '#detail button:not(.on), [data-tip]';
    for (const button of coarse() ? [] : document.querySelectorAll<HTMLElement>(tipped)) {
      const tip = button.dataset.tip ?? REMAKES;
      button.onpointerenter = button.onfocus = () => note.hold(tip);
      button.onpointerleave = button.onblur = () => note.clear();
    }

    /** the picture has been set to sharp in this visit because sixty frames a second was out of reach */
    let settledForThirty = false;
    let wasPaused = false;
    // the tour and photo mode from the pause panel, and photo mode's own two buttons: for where there are no keys
    document.getElementById('tour')!.onclick = () => {
      menu.show(false);
      setTour(true);
    };
    document.getElementById('photo')!.onclick = () => {
      menu.show(false);
      shots.set(true);
    };
    sound.setVolume(settings.volume);
    applySettings = () => {
      sound!.setVolume(settings.volume);
      // set to sharp for this machine, and now back to smooth by hand: that is the swimmer's to decide
      if (settledForThirty && !settings.sharp) settings.keepSmooth = true;
      dynres.target = aim();
      if (dynres.fixed !== settings.resolution) fixPixels(dynres, settings.resolution, fullPixels());
      saveSettings(settings, fullPixels());
    };

    // ---- the first frame, finished on the GPU before the reveal (pipelines are compiled on first use)
    menu.progress('Letting the light in…', 1);
    renderer.render(0);
    await gpu.queue.onSubmittedWorkDone();
    performance.mark('hollowtide:first frame');
    tell('stage', 'first frame');

    // ---- the loop
    let last = 0;
    let time = 0;
    let skip = false;
    /** the GPU time of a frame, smoothed; and whether frames are being paced at half the screen's rate */
    let gpuUsual = 0;
    let evenly = false;
    /** seconds since the water was last looked over for sights */
    let sinceLook = 0;
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      // behind the pause panel the world is a blur: every second frame is enough, and a laptop runs cooler for it.
      // And a machine that has settled for thirty frames a second because it cannot draw sixty draws every
      // second frame too: thirty that come evenly look better than forty that do not.
      gpuUsual += (gpuMs - gpuUsual) * 0.05;
      if (dynres.target === SHARP ? gpuUsual > (evenly ? EVEN_BELOW : EVEN_ABOVE) : false) evenly = true;
      else evenly = false;
      // No more often than was asked for. (A frame two milliseconds early is on time: the screen's beat is not
      // exact, and a frame put off for that would be shown a whole beat late.)
      if (settings.fps && now - last < 1000 / settings.fps - 2) return;
      // (at thirty asked for, every frame drawn is wanted: there is nothing left to halve)
      if ((menu.paused || (evenly && !menu.open)) && settings.fps !== 30 && (skip = !skip)) return;
      const frameMs = now - last;
      last = now;
      if (hook.paused) return;
      const dt = Math.min(frameMs / 1000, 0.1);
      input!.poll();
      if (menu.open && (shots.on || tour >= 0)) {
        // paused, or back at the start: modes do not outlast that
        shots.set(false);
        setTour(false);
      }
      // dynamic resolution: when a measuring period ends it may change the pixel budget or the draw distance
      // (not while paused, when frames are skipped on purpose)
      if (!menu.paused && addFrame(dynres, frameMs, menu.open, fullPixels())) {
        settings.pixels = dynres.pixels;
        settings.detail = dynres.detail;
        saveSettings(settings, fullPixels());
      }
      // Nothing left to give up and still far from sixty frames a second: this machine does not have them here.
      // Thirty it may: aim for that instead, and what was given up for nothing comes back.
      if (dynres.stuck >= OUT_OF_REACH && dynres.target === SMOOTH && !settings.keepSmooth && !menu.open) {
        settings.sharp = settledForThirty = true;
        dynres.target = SHARP;
        dynres.stuck = 0;
        saveSettings(settings, fullPixels());
        menu.sync();
        // (over whatever line is up, but not over photo mode's, which stays while the mode does)
        if (!shots.on) note(THIRTY);
      }
      renderer.pixelBudget = dynres.pixels;
      renderer.detail = dynres.detail;
      if (renderer.resize()) settle(dynres);
      // a photograph is of one moment, which can be run back and on to choose it
      time = shots.moment(time, dt);
      if (__HARNESS__) hook.moment = time;
      // the swimmer's body: in view while in the water, unless the classic glide is chosen
      const [yawBefore, pitchBefore] = [camera.yaw, camera.pitch];
      if (tour >= 0) {
        tour += calm() ? dt / 2 : dt;
        flyPoint(tour, flight);
        lookAt(camera, flight[0]!, flight[1]!, flight[2]!, flight[3]!, flight[4]!, flight[5]!);
        if (tour >= FLY_SECONDS) {
          setTour(false);
          note(TOUR_OVER);
        } else if (intent.forward || intent.right || intent.up || intent.fast) setTour(false);
      } else if (menu.home) {
        homeClock += dt * HOME_SPEED;
        const there = homeClock % (HOME_SPAN * 2);
        flyPoint(HOME_FROM + (there < HOME_SPAN ? there : HOME_SPAN * 2 - there), flight);
        lookAt(camera, flight[0]!, flight[1]!, flight[2]!, flight[3]!, flight[4]!, flight[5]!);
      } else stepSwimmer(camera, swimmer, intent, collision, dt, settings.classic || shots.on ? undefined : drive);
      // the whale, while she is passing: where she and her calf are, how near, on which side; and she cannot be
      // swum through
      const her = passage && firstDived < Infinity ? whaleAt(passage, time - firstDived, time, camera, whales) : null;
      renderer.whales = her && whales;
      waters.whale = her;
      if (her) {
        if (dived && !menu.home && tour < 0) keepOut(camera, her);
        // the first time she comes down while she is still to be found, a line says so: not everyone has the
        // sound on, and she comes from above and behind
        if (!toldOfHer && her[1]! < -7 && !('whale' in book.found) && sighting()) {
          toldOfHer = true;
          note(WHALE_COMING);
        }
        const [hx, hy, hz] = [her[0]! - camera.x, her[1]! - camera.y, her[2]! - camera.z];
        const away = Math.hypot(hx, hy, hz) || 1;
        sound!.whale(Math.max(0, 1 - away / 120), (hx * camera.rx + hz * camera.rz) / away);
      } else sound!.whale(0, 0);
      // the reef sharks, on their circuit: they take notice of a swimmer (not of the tour's camera, nor of a
      // photograph being taken)
      if (patrol) {
        sharksAt(patrol, time, dived && !menu.home && tour < 0 && !shots.on ? dt : 0, camera, shoal, sharks);
        renderer.sharks = sharks;
        waters.sharks = shoal.where;
      }
      // the nurse sharks, asleep: a swimmer who comes close stirs them, and cannot swim through them
      if (rest) {
        const swimming = dived && !menu.home && tour < 0 && !shots.on;
        if (swimming) keepOff(camera, rest);
        nursesAt(rest, time, swimming ? dt : 0, camera, sleep, nurses);
        renderer.nurses = nurses;
        waters.nurses = rest.at;
      }
      const turned = dt > 0 ? 1 / dt : 0;
      stepBody(
        body,
        intent,
        !menu.open && !settings.classic && !shots.on && tour < 0,
        shots.on ? 0 : dt,
        drive,
        (camera.yaw - yawBefore) * turned,
        (camera.pitch - pitchBefore) * turned,
      );
      body.pitch = camera.pitch;
      poseBody(body, renderer.body, dt);
      sound!.scooter(body.throttle);
      // the stroke moves the head a little: for the picture only, the swimmer's place and heading stay as they are
      const [y, pitch] = [camera.y, camera.pitch];
      camera.y += body.heave;
      camera.pitch += body.nod;
      camera.wide = settings.fov * (1 + WIDE_AT_SPEED * body.rush); // and the scooter's pull widens the view
      updateBasis(camera);
      // the lamp comes on and goes off over a moment, and follows the view
      const lampGoal = lampOn && !menu.home ? 1 : 0;
      lampLevel += Math.max(-dt * 4, Math.min(dt * 4, lampGoal - lampLevel));
      aimLamp(renderer.scene.lampData, camera, lampLevel * lampLevel, settings.classic ? 0 : body.equip);
      // the swimmer breathes: bubbles past the mask, faster when working
      const breathing = !menu.open && !settings.classic && !shots.on && tour < 0;
      const lens = TAN_HALF_FOV * camera.wide;
      stepBreath(breath, camera, time, shots.on ? 0 : dt, body.swim * (1 - body.equip), breathing, Math.random);
      if (breathing) {
        // and the hands churn the water on each pull
        const free = 1 - body.equip;
        stepWash(
          breath,
          camera,
          time,
          shots.on ? 0 : dt,
          body.hands,
          body.swim * strokePull(body.phase) * free,
          body.scull * (1 - body.swim) * free,
          lens,
          Math.random,
        );
      }
      // (how fast the swimmer is going, by where they were a frame ago; a jump to a viewpoint is not swimming)
      let speed = dt > 0 ? Math.hypot(camera.x - was[0]!, camera.y - was[1]!, camera.z - was[2]!) / dt : 0;
      if (speed > 60) speed = 0;
      // The sea answers what moves through it. Plants lean away from the swimmer and from the whale (a
      // photograph holds them as they were; the tour's camera is no swimmer and moves nothing), and where the
      // water is driven at the seabed the silt comes up.
      if (tuning.stirred && !shots.on) {
        const stirs = renderer.scene.stirData;
        swimmerStirs(stirs, trail, camera, time, dived && !menu.home && tour < 0 ? 1 : 0);
        // (she is long: her chest and her tail stock each move their own water)
        [3.4, -3.2].forEach((along, i) => {
          if (her)
            setStir(
              stirs,
              3 + i,
              her[0]! + her[3]! * along,
              her[1]! + her[4]! * along,
              her[2]! + her[5]! * along,
              4.3 - i,
            );
          else setStir(stirs, 3 + i, 0, 0, 0, 0);
        });
        shoal.where.forEach((at, i) => setStir(stirs, 5 + i, at[0]!, at[1]!, at[2]!, patrol ? 1.2 : 0));
        if (collision && dived && !menu.open && tour < 0) {
          const free = 1 - body.equip;
          const [kick, wash] = breathing ? [body.swim * free, body.throttle] : [0, 0];
          const pull = breathing ? body.swim * strokePull(body.phase) * free : 0;
          stirSeabed(silt, collision, camera, time, dt, kick, pull, wash, speed, Math.random);
        }
        // (and round the nurse sharks as they stir)
        if (rest && collision && sleep.rising > 0.02) {
          const [x, y, z] = rest.at as [number, number, number];
          raise(silt, 7, collision, time, dt, 110 * sleep.rising, x, y + 0.6, z, 2, 1.7, 0, 0, Math.random);
        }
        if (silt.fresh) {
          renderer.setSilt(silt.data, silt.next, silt.fresh);
          silt.fresh = 0;
        }
      }
      renderer.silt = tuning.stirred && time - silt.latest < SILT_LIFE + 0.5;
      // the glow: where there is any (by moonlight, a trace at dusk), what moves the water lights it up
      if (tuning.glow && mood.glow > 0) {
        const still = shots.on ? 0 : dt;
        const free = 1 - body.equip;
        if (dived && !menu.open && tour < 0) {
          const [pull, scull] = [body.swim * strokePull(body.phase) * free, body.scull * (1 - body.swim) * free];
          const hands = breathing ? body.hands : [];
          const [kick, wash] = breathing ? [body.swim * free, body.throttle] : [0, 0];
          stirSwimmer(glow, camera, time, still, hands, pull, scull, kick, wash, speed, lens, Math.random);
        }
        if (dived) stirLife(glow, camera, time, still, renderer.turtles, mantas, schools, Math.random);
        if (her) stirWhale(glow, time, still, her, Math.random);
        if (patrol) stirSharks(glow, camera, time, still, shoal.where, Math.random);
        if (glow.fresh) {
          renderer.setSparks(glow.data, glow.next, glow.fresh);
          glow.fresh = 0;
        }
        // (the hands' own sparks are what the logbook counts, and only by moonlight)
        if (mood.glow >= 1) waters.sparks = glow.byHand;
        else glow.byHand = 0;
      }
      renderer.sparks = tuning.glow && mood.glow > 0 && time - glow.latest < SPARK_LIFE + 0.5;
      [was[0], was[1], was[2]] = [camera.x, camera.y, camera.z];
      if (breath.dirty) {
        renderer.setOwnBubbles(breath.data);
        breath.dirty = false;
      }
      if (breath.began) {
        breath.began = false;
        sound!.exhale();
      }
      shots.frame(time);
      // what there is to find: looked for a few times a second, and put in the book with the frame it was seen in
      sinceLook += dt;
      let seen: Sight[] = [];
      if (sinceLook > 0.1) {
        if (sighting()) {
          look(1);
          seen = spot(waters, sinceLook, (id) => id in book.found);
        }
        sinceLook = 0;
      }
      renderer.render(time);
      for (const sight of seen) log(sight);
      camera.y = y;
      camera.pitch = pitch;
      camera.wide = 1;
      updateBasis(camera);
      // (the panel halves the pace on purpose: those frames are not late)
      if (menu.paused !== wasPaused) hud.rest();
      wasPaused = menu.paused;
      hud.frame(frameMs, gpuMs, renderer.targets.width, renderer.targets.height, deviceWidth());
      hook.frames = (hook.frames ?? 0) + 1;
    };
    // The loop starts when the descent has gone black. Until then there is nothing of the scene to see, and the
    // descent is still being drawn: the loop's first frames, which are its slowest, would land in the same
    // task as that drawing (61 ms, once in five loads on a warm machine).
    menu.ready(resuming, () =>
      requestAnimationFrame((now) => {
        last = now;
        requestAnimationFrame(frame);
      }),
    );
    hook.report.loadMs = Math.round(performance.now());
    await collisionReady; // the menu is up; a failure here is still a failure to start
  } catch (error) {
    hook.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
    // a StartupError is written for the reader; anything else is unexpected and says so
    menu.fail(
      error instanceof StartupError
        ? error.message
        : 'Failed to start: ' + (error instanceof Error ? error.message : String(error)),
    );
    console.error(error);
  }
  hook.ready = true;
  if (__HARNESS__) {
    // for browsers that cannot be driven: how start-up went, any GPU errors, and whether a frame has a picture in it
    const harness = hook.harness;
    const frame = harness && !hook.error && params.has('report') ? harness.frameStats(2) : null;
    tell('result', {
      error: hook.error,
      report: hook.report,
      userAgent: navigator.userAgent,
      gpuErrors: harness?.gpuErrors(),
      frame,
    });
  }
}
