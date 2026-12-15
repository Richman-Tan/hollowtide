// Sculpted animals (the sea turtles, the whale, the sharks): one mesh, drawn once for each of a handful of instances. Where
// each is and how it moves is its shader's business (shaders/turtle.wgsl, shaders/whale.wgsl).
import { BODY_VERTEX_BYTES } from '../../body/sculpt';
import type { Quality } from '../../config/quality';
import { DEPTH, HDR, type Gpu } from '../../gpu/context';
import { shaderModule } from '../../gpu/shader';
import type { TurtleMesh } from '../../life/turtle';
import turtleSource from '../../shaders/turtle.wgsl';
import sharkSource from '../../shaders/shark.wgsl';
import whaleSource from '../../shaders/whale.wgsl';
import { SceneGroup, type Scene } from '../scene';

const VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: BODY_VERTEX_BYTES,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'snorm8x4' },
    { shaderLocation: 2, offset: 16, format: 'uint8x4' },
  ],
};
/** An animal's own numbers: so many vec4f, from location 3 on. */
const instanceLayout = (vectors: number): GPUVertexBufferLayout => ({
  arrayStride: vectors * 16,
  stepMode: 'instance',
  attributes: Array.from({ length: vectors }, (_, i) => ({
    shaderLocation: 3 + i,
    offset: i * 16,
    format: 'float32x4' as const,
  })),
});

export interface Flock {
  /** The mesh, and each animal's own numbers: eight floats a turtle (life/turtle.ts), twelve a whale. */
  set(mesh: TurtleMesh, instances: Float32Array): void;
  /** The animals' numbers again, where they change (as many as were set). */
  move(instances: Float32Array): void;
  /** Draws them into a scene pass the renderer has begun. */
  encode(pass: GPURenderPassEncoder): void;
}
export interface Turtles extends Flock {
  /** Animals of another shape that the same shaders draw (the nurse sharks, by the reef sharks'). */
  another(): Flock;
  /**
   * Makes the shaders again, in the light now set (gpu/shader.ts). Resolves when they are ready with a function
   * that puts them to use: the renderer calls those of all its passes together, so that no frame is drawn half
   * in one light and half in another.
   */
  relight(): Promise<() => void>;
}

export const createTurtles = (gpu: Gpu, scene: Scene, quality: Quality): Promise<Turtles> =>
  createSculpted(gpu, scene, quality, 'turtle', turtleSource, 2);
export const createWhales = (gpu: Gpu, scene: Scene, quality: Quality): Promise<Turtles> =>
  createSculpted(gpu, scene, quality, 'whale', whaleSource, 3);
export const createSharks = (gpu: Gpu, scene: Scene, quality: Quality): Promise<Turtles> =>
  createSculpted(gpu, scene, quality, 'shark', sharkSource, 3);

/** @param vectors how many vec4f an animal's own numbers are */
async function createSculpted(
  gpu: Gpu,
  scene: Scene,
  quality: Quality,
  name: string,
  source: string,
  vectors: number,
): Promise<Turtles> {
  const { device, queue } = gpu;
  const build = () => {
    const module = shaderModule(device, name, [SceneGroup], source);
    return device.createRenderPipelineAsync({
      label: name,
      layout: scene.pipelineLayout,
      vertex: { module, entryPoint: name + 'Vertex', buffers: [VERTEX_LAYOUT, instanceLayout(vectors)] },
      fragment: {
        module,
        entryPoint: name + 'Fragment',
        targets: [{ format: HDR }],
        constants: { SHADOW_SIZE: scene.shadowSize },
      },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'greater' },
      multisample: { count: quality.samples },
    });
  };
  let pipeline = await build();
  const filled = (label: string, usage: number, data: Uint8Array | Uint32Array | Float32Array) => {
    const buffer = device.createBuffer({
      label,
      size: Math.max(32, data.byteLength),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    queue.writeBuffer(buffer, 0, data);
    return buffer;
  };
  const flock = (): Flock => {
    let buffers: { vertices: GPUBuffer; indices: GPUBuffer; instances: GPUBuffer } | null = null;
    let indexCount = 0;
    let count = 0;
    return {
      set(mesh, instances) {
        if (buffers) for (const buffer of Object.values(buffers)) buffer.destroy();
        buffers = {
          vertices: filled(name + ' vertices', GPUBufferUsage.VERTEX, mesh.vertices),
          indices: filled(name + ' indices', GPUBufferUsage.INDEX, mesh.indices),
          instances: filled(name + 's', GPUBufferUsage.VERTEX, instances),
        };
        indexCount = mesh.indices.length;
        count = instances.length / (vectors * 4);
      },
      move(instances) {
        if (buffers) queue.writeBuffer(buffers.instances, 0, instances);
      },
      encode(pass) {
        if (!buffers || !count) return;
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, scene.bindGroup);
        pass.setVertexBuffer(0, buffers.vertices);
        pass.setVertexBuffer(1, buffers.instances);
        pass.setIndexBuffer(buffers.indices, 'uint32');
        pass.drawIndexed(indexCount, count);
      },
    };
  };
  return {
    ...flock(),
    another: flock,
    relight: async () => {
      const next = await build();
      return () => void (pipeline = next);
    },
  };
}
