// The renderer: owns the shared scene resources, the size-dependent targets and the passes, and draws a frame.
// So far the scene pass only clears; terrain, plants and life are added pass by pass in the next milestones.
import { createCamera, type Camera } from '../camera/camera';
import type { Quality } from '../config/quality';
import type { Gpu } from '../gpu/context';
import { createFrameTimer } from '../gpu/timing';
import type { WorldData } from '../world/data';
import { createCullView, updateCullView } from './cull';
import { MAX_PIXELS } from './dynres';
import { Frame, writeFrame } from './frame';
import { createBlit } from './passes/blit';
import { createBloom } from './passes/bloom';
import { bakeDetail } from './passes/detail';
import { createFocus, type Focus } from './passes/focus';
import { createPost } from './passes/post';
import { createScenePass, skipped } from './passes/scene';
import { createShadowBake } from './passes/shadow';
import { createShafts } from './passes/shafts';
import { createWater } from './passes/water';
import { createScene, type Scene } from './scene';
import { COARSE_SHAFTS_ABOVE, createTargets, renderSize, type Targets } from './targets';
import { uploadWorld, type WorldBuffers } from './world';
import type { BodyMeshes } from '../body/meshes';
import { createBodyParts, type BodyParts } from '../body/rig';
import { createBodyPass } from './passes/body';
import type { Tuning } from '../config/tuning';
import { createJellies } from './passes/jellies';
import { createSharks, createTurtles, createWhales } from './passes/turtles';
import { NURSES } from '../life/nurse';
import { SHARK_FLOATS, SHARKS } from '../life/shark';
import type { TurtleMesh } from '../life/turtle';

export interface Renderer {
  readonly gpu: Gpu;
  readonly camera: Camera;
  /** Samplers, the frame block and the textures every scene shader shares. */
  readonly scene: Scene;
  /** The world on the GPU, once setWorld() has been given one. */
  world: WorldBuffers | null;
  /** Draw-distance scale, 1 = full. */
  detail: number;
  /** Pixel budget for the render size. */
  pixelBudget: number;
  /** Render this many times the canvas's device size each way (1 but for a moment, when a picture is taken). */
  supersample: number;
  /** How far the eye opens, as a multiple of the usual exposure (a mood's: 1 at noon). */
  exposure: number;
  /**
   * A photograph's depth of field: while set, what is nearer or further than the distance the lens is held at is
   * out of focus. Setting `refocus` holds the lens, from the next frame, at the distance of whatever is then in
   * the middle of the picture.
   */
  softFocus: boolean;
  refocus: boolean;
  /** The current targets; replaced whenever the render size changes. */
  targets: Targets;
  /** While set, the scene pass is skipped and whatever the scene target holds is composited (used by the harness). */
  holdScene: boolean;
  /** The swimmer's body as it is to be drawn in the next frame: the app poses it, `count` 0 draws none. */
  readonly body: BodyParts;
  /** Gives the body its meshes. */
  setBody(meshes: BodyMeshes): void;
  /** The swimmer's own bubbles, when they have changed (src/body/breath.ts). */
  setOwnBubbles(data: Float32Array): void;
  /** The glow's new sparks (life/glow.ts: the ring, the place after the last, how many are new). */
  setSparks(data: Float32Array, next: number, fresh: number): void;
  /** Whether the ring of sparks is drawn (it need not be once the last has burnt out, nor in daylight). */
  sparks: boolean;
  /** The same for the silt off the seabed (life/silt.ts). */
  setSilt(data: Float32Array, next: number, fresh: number): void;
  silt: boolean;
  /** Puts jellyfish in the water: eight floats each (src/world/jellies.ts). */
  setJellies(instances: Float32Array): void;
  /** The jellyfish that were put in, or none. */
  jellies: Float32Array | null;
  /** Puts turtles in the water: the mesh, and eight floats for each (src/life/turtle.ts). */
  setTurtles(mesh: TurtleMesh, instances: Float32Array): void;
  /** The turtles that were put in, or none. */
  turtles: Float32Array | null;
  /** Gives the whale and her calf their mesh (life/whale.ts). */
  setWhale(mesh: TurtleMesh): void;
  /** Where the two of them are in the next frame (twelve floats each), or null while they are not here. */
  whales: Float32Array | null;
  /** Gives the reef sharks their mesh (life/shark.ts). */
  setSharks(mesh: TurtleMesh): void;
  /** Where they are in the next frame (twelve floats each), or null while there are none. */
  sharks: Float32Array | null;
  /** Gives the nurse sharks their mesh (life/nurse.ts): the reef sharks' shaders draw them. */
  setNurses(mesh: TurtleMesh): void;
  /** How they lie in the next frame (twelve floats each), or null while there are none. */
  nurses: Float32Array | null;
  /** Uploads a world and bakes the shadow map for it. */
  setWorld(data: WorldData): Promise<void>;
  /**
   * The light has been changed (setShaderMood): the shaders that have it in them are made again, and from the
   * frame after this resolves everything is drawn in the new light. The world, the shadows and the place stay.
   */
  relight(): Promise<void>;
  /** Matches the render size to the canvas. Returns true if the targets were rebuilt. */
  resize(): boolean;
  /** Draws one frame for `time` seconds. */
  render(time: number): void;
}

/** @param onGpuTime called with each frame's GPU time in milliseconds, a few frames late, where the GPU can measure it */
export async function createRenderer(
  gpu: Gpu,
  quality: Quality,
  tuning: Tuning,
  onGpuTime: (ms: number) => void = () => undefined,
): Promise<Renderer> {
  const { device, queue, canvas, context } = gpu;
  const scene = createScene(gpu, quality);
  const [blit, post, shadow, sceneDraw, shafts, bodyDraw, jellies, turtles, whales, sharks] = await Promise.all([
    createBlit(gpu, scene.linearSampler),
    createPost(gpu, scene.frameBuffer, scene.linearSampler, quality.samples, tuning.coarseShafts),
    createShadowBake(gpu, scene, quality, tuning),
    createScenePass(gpu, scene, quality, tuning),
    createShafts(gpu, scene, quality, tuning.coarseShafts),
    createBodyPass(gpu, scene, quality),
    createJellies(gpu, scene, quality),
    createTurtles(gpu, scene, quality),
    createWhales(gpu, scene, quality),
    createSharks(gpu, scene, quality),
  ]);
  const nurses = sharks.another();
  const [water] = await Promise.all([createWater(gpu, blit, scene.water), bakeDetail(gpu, blit, scene.detail)]);
  const bloom = createBloom(blit);
  const timer = createFrameTimer(gpu, onGpuTime);
  let focus: Focus | null = null; // made when first asked for
  let scenePass: GPURenderPassDescriptor;
  const camera = createCamera();
  const cullView = createCullView(camera);

  const renderer: Renderer = {
    gpu,
    camera,
    scene,
    world: null,
    detail: 1,
    pixelBudget: MAX_PIXELS,
    supersample: 1,
    exposure: 1,
    softFocus: false,
    refocus: false,
    targets: undefined as unknown as Targets, // set by the resize() below
    holdScene: false,
    body: createBodyParts(),
    setBody: (meshes) => bodyDraw.setMeshes(meshes),
    setOwnBubbles: (data) => sceneDraw.setOwnBubbles(data),
    setSparks: (data, next, fresh) => sceneDraw.setSparks(data, next, fresh),
    get sparks() {
      return sceneDraw.sparks;
    },
    set sparks(on) {
      sceneDraw.sparks = on;
    },
    setSilt: (data, next, fresh) => sceneDraw.setSilt(data, next, fresh),
    get silt() {
      return sceneDraw.silt;
    },
    set silt(on) {
      sceneDraw.silt = on;
    },
    jellies: null,
    setJellies(instances) {
      renderer.jellies = instances;
      jellies.set(instances);
    },
    whales: null,
    setWhale: (mesh) => whales.set(mesh, new Float32Array(24)),
    sharks: null,
    setSharks: (mesh) => sharks.set(mesh, new Float32Array(SHARK_FLOATS * SHARKS)),
    nurses: null,
    setNurses: (mesh) => nurses.set(mesh, new Float32Array(SHARK_FLOATS * NURSES)),
    turtles: null,
    setTurtles(mesh, instances) {
      renderer.turtles = instances;
      turtles.set(mesh, instances);
    },

    async setWorld(data) {
      const next = await uploadWorld(gpu, scene, data, tuning.cullSprites);
      renderer.world?.destroy();
      renderer.world = next;
      shadow.bake(next);
      void queue.onSubmittedWorkDone().then(() => performance.mark('hollowtide:shadows'));
    },

    async relight() {
      const lit = [sceneDraw, shafts, bodyDraw, jellies, turtles, whales, sharks];
      const ready = await Promise.all(lit.map((each) => each.relight()));
      for (const use of ready) use();
    },

    resize() {
      const [width, height] = renderSize(
        canvas.clientWidth,
        canvas.clientHeight,
        window.devicePixelRatio * renderer.supersample,
        renderer.pixelBudget,
      );
      const old = renderer.targets as Targets | undefined;
      if (old && old.width === width && old.height === height) return false;
      old?.destroy();
      canvas.width = width;
      canvas.height = height;
      context.configure({ device, format: gpu.format, alphaMode: 'opaque' });
      const shaftScale = tuning.coarseShafts && width * height > COARSE_SHAFTS_ABOVE ? 3 : 2;
      const targets = (renderer.targets = createTargets(gpu, width, height, quality.samples, shaftScale));
      const sceneView = targets.scene.createView();
      scenePass = {
        colorAttachments: [
          targets.msaa
            ? {
                view: targets.msaa.createView(),
                resolveTarget: sceneView,
                loadOp: 'clear',
                storeOp: 'discard',
                clearValue: [0, 0, 0, 1],
              }
            : { view: sceneView, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] },
        ],
        // reversed depth: cleared to 0, which is infinitely far
        depthStencilAttachment: {
          view: targets.depth.createView(),
          depthClearValue: 0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      };
      shafts.resize(targets);
      bloom.resize(targets);
      post.resize(targets);
      focus?.resize(targets);
      return true;
    },

    render(time) {
      const { targets } = renderer;
      writeFrame(scene.frameData, renderer.camera, targets.width, targets.height, time, renderer.detail);
      if (renderer.exposure !== 1) scene.frameData[Frame.at.exposure] *= renderer.exposure;
      queue.writeBuffer(scene.lampBuffer, 0, scene.lampData);
      queue.writeBuffer(scene.stirBuffer, 0, scene.stirData);
      queue.writeBuffer(scene.frameBuffer, 0, scene.frameData);
      const encoder = device.createCommandEncoder();
      const stamps = timer.begin();
      if (!skipped('water')) water.encode(encoder, time, stamps?.first);
      if (!renderer.holdScene) {
        const pass = encoder.beginRenderPass(scenePass);
        if (renderer.world) {
          updateCullView(cullView, targets.width, targets.height, renderer.detail);
          bodyDraw.encode(pass, renderer.body); // nearest first
          if (!skipped('turtles')) turtles.encode(pass);
          if (renderer.whales && !skipped('whale')) {
            whales.move(renderer.whales);
            whales.encode(pass);
          }
          if (renderer.sharks && !skipped('sharks')) {
            sharks.move(renderer.sharks);
            sharks.encode(pass);
          }
          if (renderer.nurses && !skipped('nurses')) {
            nurses.move(renderer.nurses);
            nurses.encode(pass);
          }
          sceneDraw.encode(pass, renderer.world, cullView);
          if (!skipped('jellies')) jellies.encode(pass);
        }
        pass.end();
        // with no world there is no shadow map to march through, and the shafts stay empty
        if (renderer.world) shafts.encode(encoder, skipped('shafts'));
      }
      if (!skipped('bloom')) bloom.encode(encoder);
      let soft: GPUTextureView | undefined;
      if (renderer.softFocus) {
        if (!focus)
          (focus = createFocus(gpu, scene.frameBuffer, scene.linearSampler, blit, quality.samples)).resize(targets);
        soft = focus.encode(encoder, renderer.refocus);
        renderer.refocus = false;
      } else focus?.release();
      post.encode(encoder, context.getCurrentTexture().createView(), stamps?.last, soft);
      timer.resolve(encoder);
      queue.submit([encoder.finish()]);
      timer.submitted();
    },
  };
  renderer.resize();
  return renderer;
}
