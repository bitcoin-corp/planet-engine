import * as THREE from 'three';
import type { City } from './city';
import type { Solids } from './solids';

/**
 * CHUNKED WORLD STREAMING. The city is a grid of square chunks; the ones within `viewChunks` of the player are built and
 * the ones past `viewChunks + 1` are thrown away (the one-chunk gap is hysteresis, so walking along a chunk's edge doesn't
 * build and drop the same chunk over and over). Building costs frames, so at most `budget` new chunks are built a frame,
 * nearest first; what a chunk built is disposed when it goes (its geometries and materials, unless a material is shared:
 * mark a shared one `userData.shared = true`).
 *
 *   const s = new Streamer(city, scene, solids);
 *   s.update(player.x, player.z);   // every frame
 */
export class Streamer {
  private readonly live = new Map<string, THREE.Object3D>();
  /** Chunks built per frame at most. */
  budget = 2;
  /** Built and dropped so far (for a perf panel). */
  built = 0;
  dropped = 0;

  constructor(
    private readonly city: City,
    private readonly scene: THREE.Scene,
    private readonly solids: Solids,
  ) {}

  get count() {
    return this.live.size;
  }

  update(x: number, z: number) {
    const S = this.city.chunkSize;
    const R = this.city.viewChunks;
    const pcx = Math.floor(x / S);
    const pcz = Math.floor(z / S);
    // (what's wanted and isn't built yet, nearest first)
    const want: { cx: number; cz: number; d: number }[] = [];
    for (let dx = -R; dx <= R; dx++)
      for (let dz = -R; dz <= R; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (!this.live.has(`${cx},${cz}`)) want.push({ cx, cz, d: dx * dx + dz * dz });
      }
    want.sort((a, b) => a.d - b.d);
    for (const w of want.slice(0, this.budget)) this.build(w.cx, w.cz);
    // (what's too far now)
    for (const [k, obj] of this.live) {
      const [cx, cz] = k.split(',').map(Number);
      if (Math.abs(cx - pcx) > R + 1 || Math.abs(cz - pcz) > R + 1) this.drop(k, obj);
    }
  }

  /** Throw everything away (a city change, the page closing). */
  clear() {
    for (const [k, obj] of this.live) this.drop(k, obj);
  }

  private build(cx: number, cz: number) {
    const key = `${cx},${cz}`;
    const b = this.city.buildChunk(cx, cz);
    b.object.name = `chunk:${key}`;
    this.scene.add(b.object);
    this.solids.add(key, b.solids);
    this.live.set(key, b.object);
    this.built++;
  }

  private drop(key: string, obj: THREE.Object3D) {
    this.scene.remove(obj);
    this.solids.drop(key);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mt of mats) if (!mt.userData.shared) mt.dispose();
    });
    this.live.delete(key);
    this.dropped++;
  }
}
