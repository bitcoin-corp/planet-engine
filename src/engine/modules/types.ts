import type * as THREE from 'three';
import type { Keys } from '../input/keys';
import type { Solids } from '../world/solids';

/**
 * A GAME MODULE: a game inside the city (a football pitch, a skate park, a race, a shop). The engine runs it, the city
 * says where it is. A module:
 *
 *   - lives at an anchor (a point and a radius in the world). It's built the first time the player comes near (`init`)
 *     and stepped every fixed step while the player is inside its radius (`step`);
 *   - puts its own meshes under `ctx.root` and its own walls in `ctx.solids` (owner: the module's id);
 *   - reads the player through `ctx.player` and can move them (`ctx.placePlayer`), for a kickoff or a start line;
 *   - reads the keyboard through `ctx.keys` (KeyboardEvent.code: 'KeyE', 'KeyK', 'ShiftLeft'...);
 *   - shows what it wants on the HUD (`hud()`): a title, a few lines and a hint. No React in a module: plain data.
 *
 * Everything is in metres, y up, the ground the x z plane; headings are radians with forward (cos a, sin a) in x z.
 * See src/modules/football/module.ts for a complete one.
 */
export interface GameModule {
  /** A short stable id ('football'), unique in its city. */
  readonly id: string;
  readonly name: string;
  /** Where it is: the player within `radius` metres of (x, z) is "at" the module. */
  readonly anchor: { x: number; z: number; radius: number };
  /** Build: meshes under ctx.root, walls in ctx.solids. Called once, the first time the player comes near. */
  init(ctx: ModuleContext): void;
  /** One fixed step (1/60 s) while the player is inside the anchor's radius. */
  step(ctx: ModuleContext, dt: number): void;
  /** Every drawn frame while built (for meshes that follow the step smoothly). Optional. */
  frame?(ctx: ModuleContext, dt: number): void;
  /** The player walked out of the radius. Optional. */
  leave?(ctx: ModuleContext): void;
  /** What the HUD shows while the player is at the module (null: nothing). */
  hud(): ModuleHud | null;
  /** Take everything down (the page is closing). */
  dispose(ctx: ModuleContext): void;
}

export interface ModuleHud {
  title: string;
  lines: string[];
  /** The keys to press, e.g. 'E  START A MATCH'. */
  hint?: string;
}

/** The player as a module sees them. */
export interface PlayerView {
  x: number;
  z: number;
  /** Feet height (m). */
  y: number;
  heading: number;
  speed: number;
  /** In a car: on-foot games should leave them alone. */
  driving: boolean;
}

export interface ModuleContext {
  /** The module's own group (added to the scene for it). */
  readonly root: THREE.Group;
  readonly scene: THREE.Scene;
  readonly solids: Solids;
  readonly keys: Keys;
  readonly player: Readonly<PlayerView>;
  /** Move the player on foot (they leave any car first). */
  placePlayer(x: number, z: number, heading: number): void;
  /** The ground's height (m). */
  ground(x: number, z: number): number;
  /** A short message across the screen. */
  toast(text: string): void;
}
