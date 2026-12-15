# Hollowtide: rebuild Abyssal Garden from scratch, then go beyond it

(The plan as approved, when the project's working name was "the rebuild"; milestones 11 and 15 were added since.)

## Context

[Noniv/abyssal-garden](https://github.com/Noniv/abyssal-garden) is a procedural WebGPU underwater scene (kelp
forests, light shafts, a wreck, mantas) shipped as one 97 KB `index.html`: no engine, no assets, 2,320 lines of
dense JavaScript and WGSL. It is MIT-licensed (© 2026 Maksymilian Dendura) and four days old.

The decision was to **rebuild it from scratch** in a new codebase, using the original only as a reference, and to improve
it on all four fronts: architecture & tooling, loading & performance, new visuals & creatures, new features & UX.
The look is the point, so the rebuilt scene has to match the original before anything is added.

This is a multi-session build. Every milestone below ends with a runnable, committed build, so the work can stop or
change course at any of them.

## How the original works

| File | Lines | Holds |
|---|---|---|
| `main.js` | 643 | device setup, every pipeline, world-gen orchestration, camera path, resize, culling, render, collision, dynamic resolution, input, menu |
| `shaders.js` | 782 | all WGSL, as template strings glued with `+` |
| `world.js` | 557 | hand-authored layout tables, 14 scatter systems, mesh builders |
| `math.js` / `audio.js` / `quality.js` / `dev.js` | 214 / 71 / 14 / 39 | noise, RNG, mesh helpers / WebAudio synth / detail level / fly-through and benchmark |

`build.mjs` concatenates these in a fixed order into one async function. There are no imports: every name is a
shared global.

**Load** (synchronous on the main thread):
1. A compute shader fills a 512×80×512 density grid (0.75 m voxels, a 384×60×384 m world) from hand-authored
   tables (19 rock masses, 3 arches, 2 tunnels, 8 clearings) plus noise. All 84 MB are read back to the CPU.
2. CPU: remove floating specks → collision bricks (2 MB) → surface-nets terrain, sorted into a 16×16 grid of cells.
3. `makeWorld`: about 2M kelp leaves and plants, rocks, sponges, corals, 4,240 fish, 6 mantas, bubbles, snow, glints;
   bakes a skylight volume and a ground map. Around 300 MB of transient memory.
4. Mesh builders, then one-time bakes: rock detail texture and a static 4096² sun shadow map (~35M triangles).

**Frame**: animated water texture → one MSAA×4 HDR forward pass (reversed-Z) → half-res volumetric light shafts
(34-step raymarch) + blur → 6-level bloom → composite (ACES, S-curve, vignette, dither). All motion is closed-form
in the vertex shaders; the CPU only culls cells. Resolution and draw distance scale from GPU timestamp queries.

**What the rebuild fixes**

| Problem in the original | Answer in the rebuild |
|---|---|
| No modules; shared globals; build order matters | TypeScript ES modules with explicit imports |
| Uniforms written by magic index (`UB[52]`, `m[56]`) that must match WGSL by hand; the shafts pass numbers the same resources differently | Struct and bind groups defined once, generating both the WGSL and typed offsets |
| WGSL in template strings; detail level baked in with `${}`, so changing it reloads the page | `.wgsl` files with includes; detail as pipeline constants and draw ranges; switch in place |
| World generation blocks the main thread for seconds; ~300 MB spike | Generation in a Web Worker, typed arrays end to end, real progress |
| One 643-line file does everything | Small pass, camera, input and UI modules |
| No tests, types, lint or CI | Unit tests, shader-compile smoke test, golden images, benchmark, CI |
| Shader defects I confirmed in the source: leaf curvature drops its sign (blade pops), the fog integral divides by ~0 at some upward view angles, a GPU-dependent sine hash runs per fragment | Fixed after parity is locked, goldens re-approved |
| Boulders and ground rocks drawn unculled; 9 shadow taps per rock fragment at any distance | Cell-cull them; distance-adaptive shadow filtering |
| Fly-through tour is dev-only; other browsers get a "use Chrome" hint | Tour, photo mode, settings, gamepad; Safari checked |

## Approach

1. **Port first, improve second.** Stage I rebuilds every subsystem in the new architecture. Stage II changes
   behaviour.
2. **The original runs beside the rebuild as an oracle.** A from-scratch graphics rewrite usually fails through
   subtle wrongness nobody can pin down, so every stage is compared against the real thing.
   - A pristine clone of upstream, pinned at commit `a596354`, lives at `~/Project.Git/oss/abyssal-garden` and is
     never edited.
   - `tools/reference/` in the new repo concatenates upstream's sources itself (as upstream's build does) with two
     hook files, and writes a local `reference.html`. The hooks checksum and dump the density field and every
     buffer and texture, render one frozen frame for `?pose=N&time=T` at a fixed size, and can mask individual
     draw groups.
3. **Two parity tracks, so pixel comparisons mean something early.**
   - **Renderer track**: the new renderer is first fed the *dumped reference data*. Any pixel that differs from
     the reference frame is a renderer bug.
   - **Generator track**: the new generator is then checked by checksum against the same dumps. Once it matches,
     live data replaces the dumps.
4. **Three porting rules**, because the world is chaotic in its inputs (one flipped voxel changes the terrain
   vertex count, which reshuffles seven scatter systems):
   - *Order-free code* (flood fill, sorting, culling, a grid lookup for the camera-path scans): rewrite freely.
   - *Draw-order-bound code* (the 14 scatter systems, mesh builders): restructure and name everything, but never
     reorder, hoist or merge a random draw. Their shared state becomes an explicit context object.
   - *Float-fragile code* (the density kernel, noise, fragment shaders): identifiers and layout only until the
     parity gate.
5. **Structural improvements go in from day one** (modules, types, worker, generated uniform struct, WGSL files).
   They do not change pixels. Fixes that do change pixels wait until parity is locked.
6. **One self-contained HTML file stays the shipping format.** The build prints its size every time.
7. **Credit.** `LICENSE` keeps the original copyright line next to yours, the shipped file carries the MIT notice,
   the README says what this is rebuilt from, and the menu links to the original. The original author's Ko-fi
   link is not carried over.

## Target architecture

Stack: TypeScript (strict) with `@webgpu/types`; esbuild only, for bundling, the dev server and live reload;
ESLint + Prettier; Vitest for unit tests; Playwright driving the installed Chrome (no browser download) for
anything that needs a GPU.

```
~/Project.Git/hollowtide/
  src/
    main.ts              boot: main thread or worker, decided at start-up
    config/quality.ts    detail levels and persisted settings (JSON)
    gpu/                 context (device, loss handling), resources, struct, bindings, timing
    render/              targets, pipelines (async cache), cull, dynres, frame
      passes/            water, bakes, scene, shafts, bloom, post
    shaders/             *.wgsl, with common/*.wgsl includes
    world/               layout.ts (authored tables, moved unchanged), density, terrain, collision, volume
      scatter/           the 14 systems, run from one ordered list
      meshes/            rock, lathe, coral, tubes, fluke, ship, manta, fish
      generate.ts        worker entry: stages, progress, transfer protocol
    camera/              camera, controls (keyboard, mouse, touch, gamepad), path (spline, tour)
    audio/soundscape.ts  with its own random stream
    ui/                  menu, hud, settings, photo
    math/                rng, noise, quat, meshBuilder, surfaceNets
  tools/                 build.mjs, wgsl plugin, reference/ (rig + hooks), compare, bench
  tests/                 unit/ (Vitest), browser/ (Playwright)
```

Key mechanisms:
- **`gpu/struct.ts` and `gpu/bindings.ts`**: `struct('Frame', {…})` returns the WGSL text, the byte size and a
  typed offset table, following WGSL alignment rules. `group(…)` does the same for bind groups. WGSL files hold
  functions and `#include`s only; resource declarations are generated and prepended when a module is created, so
  no pass can disagree with another or with the CPU side.
- **Worker in a single file**: the bundle is one script that boots as the main thread or as the worker. The main
  thread starts the worker from a Blob of its own source, so there is no duplicated code and it runs from
  `file://`.
- **Division of labour**: the main thread keeps the only GPU device, camera, collision, UI and audio. It runs
  the density compute in slabs and transfers each slab out. The worker does speck removal, collision bricks,
  surface nets, scattering, meshes, the skylight volume and the ground map, and posts each result back as a
  transferable with real progress. Uploads are chunked so no task runs long.
- **Hot path**: per-frame state stays in preallocated typed arrays, as in the original.

## Milestones

| # | Scope | Exit test |
|---|---|---|
| 0 | **Reference rig.** Clone upstream; build `reference.html` with the capture hooks; dump fixtures (~350 MB, gitignored); record baselines on an Apple M3 | Two separate loads give byte-identical images for the six viewpoints; checksum manifest and baseline table saved |
| 1 | **Scaffold.** TS, single-file build, dev server, WGSL plugin, struct and bindings, worker stub, lint, unit tests, CI file, size report | The built file opens from `file://` in Chrome and Safari and round-trips a 16 MB transfer through the worker; struct offsets match an independent WGSL parser |
| 2 | **Engine core.** Device, async pipeline cache, render targets, camera, bloom and composite, capture API | Frame uniform bytes equal the reference's at each viewpoint; the post chain on a dumped HDR frame matches the reference image |
| 3 | **Bakes.** Rock detail texture, water texture, shadow map from dumped geometry | Texture dumps match; shadow depth within 1e-6 |
| 4 | **Opaque scene on dumped data.** Rock and terrain shader, fog, water surface, backdrop, cell culling and LOD | First pixel parity, against the reference with other draw groups masked |
| 5 | **Leaves and life on dumped data.** Kelp, plants, glints, fish, mantas, bubbles, snow | Parity with only the shafts masked, at three times |
| 6 | **Light shafts and blur; Medium and Low variants** | Full-frame parity: 6 viewpoints × 3 times × 3 levels, plus 30 fly-through frames |
| 7 | **Generator, part 1 (worker).** Density, speck removal, collision bricks, terrain, camera path, ground map, meshes | Checksums equal the reference for each |
| 8 | **Generator, part 2.** Scatter systems 1–14 in order, skylight volume, packing | Instance checksums equal at all three levels; live data reproduces milestone 6's frames |
| 9 | **Shell.** Loading UI, menu, mouse / keyboard / touch, collision, dynamic resolution, crash fallback, audio | A scripted-input camera trace equals the reference; no main-thread task over 50 ms during load; Safari smoke test. **Parity gate** |
| 10 | **Speed-ups that must not change a pixel.** Cull boulders, chunked shadow bake, provably-equivalent generator speed-ups, tiered leaf ordering | Goldens and checksums unchanged; timings beat the baseline |
| 11 | **In the water** (added 2026-11-16). The swimmer's own arms in first person, swimming in strokes; a hand-held jet scooter for fast travel | Goldens unchanged (the body is not drawn in captures); a scripted stroke test; frame cost within 0.3 ms |
| 12 | **Speed-ups and fixes that do change pixels**, in one re-baseline | the side-by-side review is approved; new goldens |
| 13 | **Features and UX** | Each setting applies as promised; goldens unchanged at defaults |
| 14 | **New visuals and creatures** | The default mood is pixel-identical to milestone 12's goldens |
| 15 | **Its own name** (added 2026-11-16; done the same day: the name is **Hollowtide**). Title, menu, package, storage keys, test hook and docs carry the name; the credit to the original stays | The old name appears only where the original is meant: the credit, the licence, the reference rig and the tests against it |

## Stage II detail

**Milestone 11: in the water** (built; the README's section "The swimmer" says how)
- The arms: a wetsuit sleeve and a gloved hand each, sculpted and skinned to a skeleton of 19 bones an arm
  (a forearm that twists, a wrist, jointed fingers), lit like everything else, with a dive computer on the left
  wrist. Drawn by a small pipeline of their own, so the world's shaders are untouched.
- Swimming in strokes: holding forward runs a breaststroke of eight key poses. Speed surges on the pull and
  fades through the glide instead of easing to a constant, and the view nods with each pull. Moving any other
  way is done by sculling.
- Jet propulsion: a hand-held scooter (two grips, a ringed propeller, a lamp). Holding the fast key brings it
  up: steady fast travel, both hands on the grips, a hum in the soundscape.
- The original's glide stays as a setting (`C`), which reduced motion selects by default. The scripted swim
  test keeps checking it against the original; the body has tests of its own.
- Still to do here: bubbles off the hands and a wash behind the propeller, legs and fins when looking down, a
  beam for the scooter's lamp, a wider view at speed.

**Milestone 12: performance and fixes** (measured on an Apple M3 / 8 GB first; a change stays only if the numbers move)
- Done so far: the tuned set of draw distances (`src/config/tuning.ts`), sprites culled by cell, the kelp blades'
  smooth bend, half rate behind the pause panel. Measured and dropped: the fog integral's divide by zero (it
  can only bite within a millionth of one viewing angle) and fewer shaft steps (worth under 1 %).
- Done: dynamic resolution that no longer assumes pixel count is the bottleneck. It measures what a change of
  pixel count buys; where that is next to nothing it keeps the pixels and trades only draw distance; where even
  the lowest settings are far from sixty frames a second it settles for thirty, evenly paced, and says so.
- Kept: the 2560×1440 cap. The targets are sixteen bytes a pixel four times over; a 5K screen at full size
  would want over a gigabyte for them, on machines that are the least likely to have it to spare.
- Measured and dropped: distance-adaptive shadow filtering. Four taps of the shadow map in place of nine beyond
  20 m, blended over 4 m, was 2 % slower at 2560×1440 and 3.5 % slower at 1280×720 (twelve views, two pages in
  alternating turns): the branch costs more than the five taps it saves. And it changed up to 8 % of the pixels.
- Measured and dropped: a cheaper water texture. Leaving the water texture out altogether changes a frame at
  2560×1440 by less than can be measured.
- Done: above 1920×1080 the light shafts are marched at a third of the picture's size each way instead of half
  (tuned preset; a pipeline for each size). 3 to 5 % off a frame at 2560×1440 in alternating turns over twelve
  views; under 3 % of pixels differ by more than 1/255, at leaf edges.
- Not done: the Low level's non-repeatable frames (inherited from the original).
- Defect fixes: leaf curvature (series fallback near zero), fog integral, sine hash, the collision brick cap.

**Milestone 13: features and UX**
- Done: settings in the pause panel (look speed, inverted look, field of view, volume, smooth or sharp picture,
  arms or classic), photo mode with a picture saved at up to 4K, the tour, arrow-key look, drag-to-look, a
  gamepad, a visible sound button, a link to a view, `?seed=`. Changing the detail level (or the light) still starts the
  page over, but a swimmer who was in the water now comes back where they were. On a phone: buttons for the lamp,
  the tour and photo mode, and a pause panel that fits the screen.
- Done ahead of the rest (2026-11-16): the opening. A diver sinks while the world loads, the
  picture goes black, the home view drifts through the world with "W A S D to dive", and the dive opens the
  swimmer's eyes on the seabed. See "The opening" in the README.
- Settings panel in three tiers: instant (field of view, sensitivity, invert Y, volume, exposure), pipeline
  rebuild in about a second (anti-aliasing, shaft quality), and data (detail level: lower instantly by drawing a
  prefix of each cell, raise by regenerating in the worker).
- Cinematic tour from the existing fly path, in the shipped build.
- Photo mode: pause time, hide the UI, export one 2× supersampled frame as PNG. A share-camera URL.
- Gamepad; arrow-key look; drag-to-look when pointer lock is refused; a visible mute button; reduced-motion support.
- `?seed=` reseeds the randomly placed systems. Terrain, set pieces and hand-placed kelp stay authored.

**Milestone 14: new visuals**
- Done: jellyfish (built in the vertex shader rather than from a lathe mesh; added light, drawn last); fish
  that part around the swimmer (one closed-form term in their vertex shader); turtles (sculpted like the
  swimmer's hands rather than built on the manta rig; rowed in the vertex shader); three moods (noon, dusk,
  moonlight: seven numbers each, as constants rewritten into the shaders rather than uniforms, so that noon
  compiles to exactly what it was; a change of mood reloads the page, as a change of detail does).
- Mood presets (for example noon, deep dusk, moonlit glow) through about eight uniforms that scale sunlight,
  ambient, fog and exposure, plus one true glow term. The original's "emissive" is proportional to incoming light,
  so a dark mood needs that term. The sun direction stays fixed: moving it would break the caustics and the baked
  shadows.
- Bioluminescent jellyfish (lathe bell in the blended pass) and a sea turtle (built on the manta rig).
- Fish schools that part around the camera, stateless. Compute-shader flocking is a stretch goal.
- Done for the swimmer: breath and the water churned by the hands; legs, a weight belt and fins, seen when
  hanging upright and looking down. Not done: a wash behind the scooter's propeller.
- Done beyond the list: a lamp (`F`), the scooter's or a torch by the head: a cone of light added in every scene
  shader, on by default by moonlight.

## Verification

- `npm run check`: typecheck, lint, unit tests (RNG streams, struct layout, spline table, dynamic-resolution
  controller, cell culling, collision on a synthetic field, surface nets on a sphere, mesh builders).
- `npm run build`: writes `dist/index.html`, prints raw and gzipped size, fails over budget (130 KB to start;
  the original is 97 KB).
- `npm run test:browser`: every shader module compiles in real Chrome with no validation errors.
- `npm run compare`: runs the rebuild against the cached reference outputs, one page at a time, and writes the
  checksum table plus side-by-side and heat-map images for the six viewpoints.
- `npm run test:visual`: the rebuild's own golden images at frozen time and fixed size.
- `npm run bench`: the 60 s fly-through. Reports load time, longest main-thread task, peak memory, and average /
  99th-percentile / worst frame time and per-pass GPU time, against the milestone 0 baseline.
- By hand: open `dist/index.html` from `file://` in Chrome and Safari, swim the six viewpoints, switch detail level.
- At the parity gate: a reviewer who sees only image pairs and heat maps, never code, lists visible
  differences.

## Not yet known (settled in milestones 0 and 1)

- Whether the original's High level loads reliably in 8 GB. Milestone 0 measures it; if not, Medium is the
  comparison level on this machine.
- Whether headless Chrome gets the real GPU on macOS. The harness runs headed until that is proven.
- Whether Safari starts a Blob worker from `file://`. If not, the Safari build is served over localhost.
- Exact checksum equality holds only on one machine and one Chrome version. If the re-typed density kernel does
  not reproduce the field bit for bit, generator parity falls back to statistics and review. Renderer parity is
  unaffected, because it is tested on dumped data. Goldens are re-baselined when Chrome updates.

## Critical files

- Upstream, read-only: `source/src/world.js` (generator draw order and shared state), `source/src/shaders.js`
  (density kernel and all shading), `source/src/main.js` (bakes, frame order, camera path, collision).
- New: `tools/reference/build-ref.mjs` with `capture-pre.js` and `capture-post.js` (the rig),
  `src/gpu/struct.ts`, `src/world/generate.ts`, `tools/build.mjs`.

## Stage III: something to find (planned 2026-12-01, after version 1.3)

By 1.3 the world is well equipped and has no reason to be explored past the first few minutes. Three things,
each of which makes the others better: a logbook that gives the swimming a point, a sea that glows by moonlight
where it is stirred, and a whale that passes through. None of them is in the original, so all of them are absent
in the faithful tuning, and the comparisons with the original are untouched.

| # | Scope | Exit test |
|---|---|---|
| 16 | **Housekeeping.** What the page says moves out of `boot.ts`, and photo mode with it; the CI's actions are brought up to date; the size budget is raised for what follows, with the reason written beside it | The whole suite passes with no check changed |
| 17 | **The logbook** | Each sight is logged by swimming to it and by nothing else; the book survives a reload; the page and the toast work by key, pad and finger |
| 18 | **The glow** | By moonlight the hands leave sparks that fade; at noon not one is drawn; a frame at noon is what it was to the pixel |
| 19 | **The whale** | She is where the page thinks she is, never in rock, on every pass; she can be met, heard coming, and not swum through |

### What all three share: where the animals are

The animals are not simulated: where each is, is a closed-form function of time in its vertex shader. The
logbook has to know when one is in view, the glow where its fins are, so the same functions exist once more in
TypeScript (`src/life/whereabouts.ts`), with a test that holds each number equal to the shader's.

### 17. The logbook

- **Sixteen sights**: eight places (the whale's tail, the wreck, the window in the pillar, the great arch, the
  kelp forest, the sponge garden, the grotto, the passage behind it), five animals (a turtle, a manta, the
  jellyfish, a school of fish, the whale), three wonders (the surface from below, the glow, the three lights).
- **Logged by going there.** A place: within a few metres of it, which none of the six viewpoints is. An animal:
  near, in the middle of the view, nothing in the way (a march through the collision field), for half a
  second. Not during the tour, which shows where things are and leaves them to be swum to.
- **The moment.** A card comes down from the top with a picture of what was just seen (the frame itself, at
  thumbnail size), its name and a line about it, to two soft notes. The first one says how the book is opened.
- **The book** is a page of the pause panel: a card for each sight, the found ones with your picture, the light
  and the depth it was found in, the others with a hint. `J`, a gamepad's `X`, or a button in the panel.
- **Photo mode feeds it.** A picture saved with a sight in view replaces that sight's picture in the book: the
  book ends up holding your best photographs.
- Kept in `localStorage` under a key of its own. If there is no room for pictures, it keeps the rest.

### 18. The glow

- Sparks are let go where the water is stirred: off the hands on the pull of a stroke, off the fins, in the
  scooter's wash, and off turtles, mantas, schools and the whale within sight. Each is a closed-form drift and
  decay from where and when it began, so the page only writes the new ones (a ring of 4,096).
- Drawn additively, bright enough for the bloom to give each its halo, scaled by the mood's own `MOOD_GLOW`:
  all of it by moonlight, a trace at dusk, none at noon.
- Scene time, so a photograph's moment holds them still.

### 19. The whale

- **A humpback and her calf**, sculpted the way the turtle is (a distance function meshed with surface nets),
  moved in the vertex shader: a wave down the spine, the flukes following, the long white fins sculling.
- **The passage.** Planned: every four and a half minutes she crosses the main canyon over the stone tail. As
  built: the world has no way across for an animal her size (outside the canyons the rock stands to within five
  metres of the surface, and tall kelp stands in the canyon round the tail), so she comes down instead. Every
  five and a half minutes, the first time half a minute after the first dive, she travels in just under the
  surface, over the rim of the open hall where the swimmer wakes, winds down into it three times round and up
  again, and leaves over the far rim. The heading is chosen when the page starts: of 48, the one with no rock,
  no kelp where she circles and the least kelp under the surface; with none good enough she stays away.
- **Heard first.** The soundscape has had distant whale calls from the start. As she comes they are hers:
  nearer, and from her side.
- **Met.** Within a dozen metres she rolls a little towards the swimmer. She cannot be swum through.
- By moonlight she is the largest thing in the sea that stirs the glow.

### What it will cost

About 14 KiB by estimate against 9 of room: the budget goes to 240 KiB, and the reason is written in
`tools/build.mjs`. (As built: 24 KiB, of which the logbook is half; the page is at 235.)

### Verification

Unit tests for what is pure (sighting, the book's storage, the route's clearance, the schedule, the push out of
her body, the shader numbers held equal). In a browser: each sight logged by swimming a scripted path to it;
the card, the page and the book after a reload; sparks counted by moonlight and at noon; the whale found by
pointing the camera at where the page says she is, at twenty moments of a pass, each tested against the rock.
Sound is checked for being asked for at the right moments; how it sounds is for ears.

## Stage IV: sharks, and a sea that answers (planned 2026-12-03, after version 1.4.1)

By 1.4 there are things to find, and nothing that takes notice of the swimmer: plants and sand do not know
anyone is there. And the canyon floors, where most of a dive is spent, have no animal of their own (the whale
stays above thirty metres, the mantas and the turtles keep to open water). Two things, then: a sea that answers
what moves through it, and sharks. Neither is in the original, so both are absent in the faithful tuning.

One rule from the whale, for everything here: movement has to be seen. Nothing in this stage glides.

| # | Scope | Exit test |
|---|---|---|
| 20 | **The sea answers**: plants lean away from what stirs the water and spring back, schools open for the whale as they do for the swimmer, silt comes up off the seabed | Kelp with a thing in it is another picture than without; silt under a swimmer kicking along the bottom and none in open water; the faithful tuning draws what it drew, to the pixel |
| 21 | **Reef sharks**, three, on a circuit of the canyons | Each is where the page thinks it is, never in rock, at every moment of a lap; they keep clear of the swimmer |
| 22 | **Nurse sharks**, asleep in a pile | The pile lies on the floor in a sheltered place; it is found by going there; it cannot be swum through |
| 23 | Words, pictures, numbers | The whole suite; the size budget set to what the stage came to |

### 20. The sea answers

- **What stirs the water** is one small block of numbers every scene shader is given, beside the lamp: up to
  eight things, each a place and a reach. The swimmer, two points of the swimmer's own wake (where they were a
  moment ago, and a moment before that), the whale's chest and tail stock, the sharks.
- **Plants** are pushed out along the line from whatever stirs within reach of them, the more the higher above
  their root. The last point of the wake draws in a little where the others push: what was parted closes behind
  the swimmer and overshoots, which is the spring.
- **Fish** already open for the swimmer. The same line now opens a school for the whale and the sharks.
- **Silt** is a ring of puffs like the glow's sparks: each a closed-form rise, spread and settling from where and
  when it began. One starts where the water is driven at ground that faces up (found by marching down the
  collision field): under the fins on a kick, the hands on a pull, in the scooter's wash, behind a swimmer who
  skims the bottom. Drawn in the light of the place it is in.

### 21. Reef sharks

- **Three blacktip reef sharks**, a metre and a half long, sculpted the way the turtle and the whale are.
- **Their circuit.** The world was laid out with clearings that make a ring: down the main canyon, through the
  great arch, round the south basin, up the west canyon, through the second arch and back to the hall. A way
  round it a couple of metres off the floor is charted when the world is made: a search over the collision field
  from each of those places to the next, smoothed, moved off any stalk of kelp, and checked again at a shark's
  width. With no way round they stay away, as the whale does.
- **How they move.** The whole body swings in a wave that grows to the tail, the head answering the other way,
  and the beat is tied to the distance covered: a faster shark beats faster. They weave, bank into turns, change
  places, and now and then one puts on a burst. Two travel together, the third alone half a circuit behind.
- **They take notice.** Within a few metres of the swimmer a shark veers off and speeds up. A calm animal that
  keeps its distance.
- They stir the glow, part the kelp they pass and split the schools. A new sight in the logbook.

(As built: the circuit is 362 m in the authored world and does not go through the second arch, where the kelp
leaves no room at a shark's width; they change places by one falling back and closing up, never abreast.)

### 22. Nurse sharks

- A pile of three or four, lying across one another on the sand in a sheltered place: the same sculpting with
  other numbers (broad flat head, barbels, fins set far back), the same shader.
- **Where**: chosen when the world is made, from a short list of sheltered floors: level, rock over it or beside
  it, no kelp, none of the scattered rocks and sponges in the way.
- **Not statues.** Their gills pump and their tails sway. Come close and the top one lifts its head and sweeps
  its tail, and the silt goes up round the pile. A second new sight: the book goes to eighteen.

(As built: four of them. No floor in this world has rock over it, so the place is a hollow of sand in the sun
with rock on three sides, across the main canyon from where the swimmer wakes; the one under the great arch was
too dark to see them in. What grows in their bed is pressed flat and the small rocks there are not drawn.)

### What it will cost

About 18 KiB by estimate against 2.5 of room. The budget is raised to what the stage comes to, with the reason
written in `tools/build.mjs`. (As built: 21.7 KiB; the page is at 259.3, and the budget at 260.)

### Verification

Unit tests for what is pure: the wake's points (no jump), the silt (only over ground that faces up, the more the
nearer), the circuit on a made-up seabed, the sharks on it, the resting place. In a browser: kelp and a school
with a thing among them and without; silt counted along the bottom and in open water; each shark found by
pointing the camera at where the page says it is, each tested against the rock; both sights logged by swimming
to them. How it moves is judged from sheets of frames and clips: it is for eyes.
