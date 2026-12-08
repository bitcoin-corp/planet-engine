import * as THREE from 'three';
import type { Keys } from '../input/keys';
import type { Solids } from '../world/solids';
import type { GameModule, ModuleContext, ModuleHud, PlayerView } from './types';

/**
 * THE MODULE HOST: builds each of a city's modules the first time the player comes within reach of it (its radius plus
 * a margin, so it's there before you see it), steps the one the player is inside, and tells it when they leave.
 */
const BUILD_MARGIN = 80;

interface Slot {
  m: GameModule;
  ctx: ModuleContext | null;
  inside: boolean;
}

export class ModuleHost {
  private readonly slots: Slot[];

  constructor(
    modules: GameModule[],
    private readonly env: {
      scene: THREE.Scene;
      solids: Solids;
      keys: Keys;
      player: PlayerView;
      placePlayer(x: number, z: number, heading: number): void;
      ground(x: number, z: number): number;
      toast(text: string): void;
    },
  ) {
    const ids = new Set<string>();
    for (const m of modules) {
      if (ids.has(m.id)) throw new Error(`two modules with the id "${m.id}"`);
      ids.add(m.id);
    }
    this.slots = modules.map((m) => ({ m, ctx: null, inside: false }));
  }

  private context(): ModuleContext {
    const root = new THREE.Group();
    this.env.scene.add(root);
    const e = this.env;
    return { root, scene: e.scene, solids: e.solids, keys: e.keys, player: e.player, placePlayer: e.placePlayer, ground: e.ground, toast: e.toast };
  }

  step(dt: number) {
    const p = this.env.player;
    for (const s of this.slots) {
      const d = Math.hypot(p.x - s.m.anchor.x, p.z - s.m.anchor.z);
      if (!s.ctx && d < s.m.anchor.radius + BUILD_MARGIN) {
        s.ctx = this.context();
        s.m.init(s.ctx);
      }
      if (!s.ctx) continue;
      const inside = d < s.m.anchor.radius;
      if (inside) s.m.step(s.ctx, dt);
      else if (s.inside) s.m.leave?.(s.ctx);
      s.inside = inside;
    }
  }

  frame(dt: number) {
    for (const s of this.slots) if (s.ctx) s.m.frame?.(s.ctx, dt);
  }

  /** The HUD of the module the player's at (the first, if anchors overlap). */
  hud(): (ModuleHud & { id: string }) | null {
    for (const s of this.slots) {
      if (!s.inside) continue;
      const h = s.m.hud();
      if (h) return { ...h, id: s.m.id };
    }
    return null;
  }

  dispose() {
    for (const s of this.slots) {
      if (!s.ctx) continue;
      s.m.dispose(s.ctx);
      s.ctx.solids.drop(s.m.id);
      this.env.scene.remove(s.ctx.root);
      s.ctx = null;
    }
  }
}
