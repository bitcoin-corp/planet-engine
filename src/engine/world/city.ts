import type * as THREE from 'three';
import type { GameModule } from '../modules/types';
import type { Box } from './solids';

/**
 * A CITY: everything the engine needs to know to run one. The engine owns the loop, the renderer, the streaming, the
 * player, the cars, the network and the phone; a city says what the world looks like and where things are.
 *
 * Units are metres, y is up, the ground is the x z plane. Headings are radians, forward = (cos a, sin a) in x z.
 */
export interface City {
  /** A short stable id (the relay rooms players by it), e.g. 'demo'. */
  readonly id: string;
  readonly name: string;
  /** The side of a square chunk (m). */
  readonly chunkSize: number;
  /** How many chunks out from the player's chunk are kept built (2: a 5 x 5 block). */
  readonly viewChunks: number;
  /** The sky, fog and light. */
  readonly look: CityLook;
  /** Where a new player stands. */
  spawn(): { x: number; z: number; heading: number };
  /**
   * Build one chunk (cx, cz: the chunk's grid coordinates; its world square is [cx, cx+1) x [cz, cz+1) times chunkSize).
   * Called as the player comes near, never twice for the same chunk while it's kept. Must be quick (a few ms): the
   * streamer builds at most a couple a frame.
   */
  buildChunk(cx: number, cz: number): ChunkBuild;
  /** The ground's height at (x, z) (m). Flat cities can leave it out (0). */
  ground?(x: number, z: number): number;
  /** The cars parked round the city at the start. */
  vehicles?(): VehicleSpawn[];
  /** The game modules this city runs (football on a pitch, a race on a track...). */
  modules?(): GameModule[];
}

export interface CityLook {
  sky: string;
  fog: string;
  /** Fog density (FogExp2). */
  fogDensity: number;
  sun: string;
  sunIntensity: number;
  ambient: string;
  ambientIntensity: number;
}

/** What a chunk built: its meshes (the engine adds and later disposes them) and what can't be walked through. */
export interface ChunkBuild {
  object: THREE.Object3D;
  solids: Box[];
}

export interface VehicleSpawn {
  x: number;
  z: number;
  heading: number;
  color: string;
}
