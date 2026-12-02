// A made-up seabed for tests: water everywhere but where `rock` says, by brick (four voxels each way).
import { ALL_ROCK, COLLISION_BRICKS, COLLISION_OFFSET, type CollisionField } from '../../src/world/collision';
import { NY, ORIGIN_X, ORIGIN_Y, VOXEL } from '../../src/world/grid';

export function seabed(rock: (x: number, y: number, z: number) => boolean = () => false): CollisionField {
  const index = new Uint16Array(COLLISION_BRICKS * (NY / 4) * COLLISION_BRICKS);
  for (let z = 0; z < COLLISION_BRICKS; z++)
    for (let y = 0; y < NY / 4; y++)
      for (let x = 0; x < COLLISION_BRICKS; x++)
        if (rock(x, y, z)) index[x + COLLISION_BRICKS * (y + (NY / 4) * z)] = ALL_ROCK;
  return { index, bricks: new Int8Array(0) };
}
/** Where the middle of a brick is, along x or z, in metres; and the brick a place along x or z is in. */
export const brickAt = (brick: number) => (brick * 4 + 2 + COLLISION_OFFSET) * VOXEL + ORIGIN_X;
export const brickOf = (metres: number) => Math.floor(((metres - ORIGIN_X) / VOXEL - COLLISION_OFFSET) / 4);
/** How high the top of a row of bricks is, in metres; and the row a height is in. */
export const topOf = (row: number) => (row * 4 + 4) * VOXEL + ORIGIN_Y;
export const rowOf = (y: number) => Math.floor((y - ORIGIN_Y) / VOXEL / 4);
