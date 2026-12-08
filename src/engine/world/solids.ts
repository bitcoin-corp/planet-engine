/**
 * WHAT YOU CAN'T WALK OR DRIVE THROUGH. Axis-aligned boxes on the ground plane (a building's footprint, a wall, a kerb's
 * post), kept in a grid of cells so a body only tests the few near it. Chunks add theirs as they stream in and take them
 * away as they go (by the chunk's key).
 *
 * Bodies are circles (a person's shoulders, a car's bulk): `push` moves one out of every box it overlaps, and says which
 * way it was pushed so a car can lose the speed it put into the wall.
 */

export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Its height (m): a body higher than this (a jump) goes over it. */
  h: number;
}

const CELL = 32;

export class Solids {
  private readonly cells = new Map<string, Box[]>();
  private readonly byOwner = new Map<string, Box[]>();

  /** Add an owner's boxes (a chunk's key). */
  add(owner: string, boxes: Box[]) {
    const list = this.byOwner.get(owner) ?? [];
    for (const b of boxes) {
      list.push(b);
      for (const k of this.keys(b)) {
        const c = this.cells.get(k);
        if (c) c.push(b);
        else this.cells.set(k, [b]);
      }
    }
    this.byOwner.set(owner, list);
  }

  /** Remove everything an owner added. */
  drop(owner: string) {
    const list = this.byOwner.get(owner);
    if (!list) return;
    this.byOwner.delete(owner);
    const gone = new Set(list);
    for (const b of list)
      for (const k of this.keys(b)) {
        const c = this.cells.get(k);
        if (!c) continue;
        const left = c.filter((x) => !gone.has(x));
        if (left.length) this.cells.set(k, left);
        else this.cells.delete(k);
      }
  }

  /** The boxes near (x, z) within r. */
  near(x: number, z: number, r: number): Box[] {
    const out = new Set<Box>();
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) for (const b of this.cells.get(`${cx},${cz}`) ?? []) out.add(b);
    return [...out];
  }

  /**
   * Move a circle (centre p, radius r, standing y off the ground) out of every box it overlaps. Returns the push's
   * direction (a unit normal) if it was pushed, else null.
   */
  push(p: { x: number; z: number }, r: number, y = 0): { nx: number; nz: number } | null {
    let hit: { nx: number; nz: number } | null = null;
    for (const b of this.near(p.x, p.z, r + 1)) {
      if (y >= b.h) continue;
      const cx = Math.max(b.x0, Math.min(b.x1, p.x));
      const cz = Math.max(b.z0, Math.min(b.z1, p.z));
      let dx = p.x - cx;
      let dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        dx /= d;
        dz /= d;
        p.x = cx + dx * r;
        p.z = cz + dz * r;
      } else {
        // (the centre's inside the box: out by the nearest side)
        const opts = [
          { d: p.x - b.x0, nx: -1, nz: 0 },
          { d: b.x1 - p.x, nx: 1, nz: 0 },
          { d: p.z - b.z0, nx: 0, nz: -1 },
          { d: b.z1 - p.z, nx: 0, nz: 1 },
        ].sort((a, c) => a.d - c.d)[0];
        dx = opts.nx;
        dz = opts.nz;
        if (dx) p.x = dx < 0 ? b.x0 - r : b.x1 + r;
        else p.z = dz < 0 ? b.z0 - r : b.z1 + r;
      }
      hit = { nx: dx, nz: dz };
    }
    return hit;
  }

  private *keys(b: Box) {
    for (let cx = Math.floor(b.x0 / CELL); cx <= Math.floor(b.x1 / CELL); cx++) for (let cz = Math.floor(b.z0 / CELL); cz <= Math.floor(b.z1 / CELL); cz++) yield `${cx},${cz}`;
  }
}
