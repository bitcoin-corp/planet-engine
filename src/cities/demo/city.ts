import * as THREE from 'three';
import type { GameModule } from '../../engine/modules/types';
import type { City, ChunkBuild, VehicleSpawn } from '../../engine/world/city';
import type { Box } from '../../engine/world/solids';
import { FootballModule } from '../../modules/football/module';

/**
 * THE DEMO CITY: an endless grid of blocks, all made in code (no model or texture files). Each 64 m chunk is one block: a
 * 12 m road along two of its edges, a pavement, and two to five buildings with lit windows. One block is a park with
 * the football cage in it, and a car waits on the road by the spawn.
 *
 * It's the smallest complete City: copy this file to start your own.
 */
const S = 64;
const ROAD = 12;
const KERB = 3;
/** The park's chunk (the football cage at its middle). */
const PARK = { cx: 1, cz: 0 };

/** A repeatable random number in [0, 1) for a chunk and a slot. */
function rand(cx: number, cz: number, i: number) {
  let h = (cx * 374761393 + cz * 668265263 + i * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function shared<T extends THREE.Material | THREE.BufferGeometry>(x: T): T {
  x.userData.shared = true;
  return x;
}

/** The materials and plain geometry every chunk shares (made the first time they're needed, in the browser). */
let kit: ReturnType<typeof makeKit> | null = null;
function makeKit() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#20242c';
  g.fillRect(10, 14, 44, 30);
  const lit = document.createElement('canvas');
  lit.width = lit.height = 64;
  const l = lit.getContext('2d')!;
  l.fillStyle = '#000000';
  l.fillRect(0, 0, 64, 64);
  l.fillStyle = '#ffd9a0';
  l.fillRect(12, 16, 40, 26);
  const tex = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const walls = tex(c);
  const glow = tex(lit);
  const plane = shared(new THREE.PlaneGeometry(1, 1));
  plane.rotateX(-Math.PI / 2);
  const building = (color: string, lights: number) =>
    shared(new THREE.MeshStandardMaterial({ color, map: walls, emissive: '#ffcf8a', emissiveMap: glow, emissiveIntensity: lights, roughness: 0.8 }));
  return {
    plane,
    road: shared(new THREE.MeshStandardMaterial({ color: '#2b2d31', roughness: 0.95 })),
    paving: shared(new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.9 })),
    grass: shared(new THREE.MeshStandardMaterial({ color: '#3c7a3a', roughness: 1 })),
    stripe: shared(new THREE.MeshBasicMaterial({ color: '#d8c860' })),
    buildings: [building('#c9b8a6', 0.18), building('#9fb3c8', 0.25), building('#d7cfc4', 0.12), building('#a4927f', 0.22), building('#b7c2b0', 0.15)],
  };
}

/** A box w x h x d with its sides' UVs in 4 m tiles (a window a floor) and a plain roof. */
function buildingGeometry(w: number, h: number, d: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // (BoxGeometry's faces, 4 vertices each: +x, -x, +y, -y, +z, -z)
  const across = [d, d, 0, 0, w, w];
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      if (!across[f]) uv.setXY(i, 0.02, 0.02);
      else uv.setXY(i, (uv.getX(i) * across[f]) / 4, (uv.getY(i) * h) / 4);
    }
  g.translate(0, h / 2, 0);
  return g;
}

export const demoCity: City = {
  id: 'demo',
  name: 'DEMO CITY',
  chunkSize: S,
  viewChunks: 3,
  look: {
    sky: '#9cc3e6',
    fog: '#b9cde0',
    fogDensity: 0.006,
    sun: '#fff1dc',
    sunIntensity: 2.4,
    ambient: '#4a4338',
    ambientIntensity: 1.1,
  },

  spawn: () => ({ x: 30, z: 4, heading: 0 }),

  buildChunk(cx: number, cz: number): ChunkBuild {
    kit ??= makeKit();
    const K = kit;
    const group = new THREE.Group();
    const solids: Box[] = [];
    const x0 = cx * S;
    const z0 = cz * S;
    const flat = (mat: THREE.Material, x: number, z: number, w: number, d: number, y: number) => {
      const m = new THREE.Mesh(K.plane, mat);
      m.scale.set(w, 1, d);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      group.add(m);
    };
    // The roads along the chunk's low x and low z edges (the next chunk's make the other two), the centre lines
    flat(K.road, x0 + S / 2, z0 + ROAD / 2, S, ROAD, 0);
    flat(K.road, x0 + ROAD / 2, z0 + ROAD / 2 + S / 2, ROAD, S - ROAD, 0);
    for (let i = 0; i < 8; i++) {
      flat(K.stripe, x0 + i * 8 + 2, z0 + ROAD / 2, 3, 0.18, 0.01);
      if (i > 1) flat(K.stripe, x0 + ROAD / 2, z0 + i * 8 + 2, 0.18, 3, 0.01);
    }
    // The block: pavement round it, and a park or buildings in it
    const bx0 = x0 + ROAD;
    const bz0 = z0 + ROAD;
    const B = S - ROAD;
    flat(K.paving, bx0 + B / 2, bz0 + B / 2, B, B, 0.005);
    const park = cx === PARK.cx && cz === PARK.cz;
    if (park) {
      flat(K.grass, bx0 + B / 2, bz0 + B / 2, B - 2 * KERB, B - 2 * KERB, 0.01);
      return { object: group, solids };
    }
    // Two to five buildings: the block split into lots, each with a tower set back from the pavement
    const lots = 2 + Math.floor(rand(cx, cz, 0) * 4);
    const inner = B - 2 * KERB;
    const alongX = rand(cx, cz, 1) < 0.5;
    let at = 0;
    for (let i = 0; i < lots; i++) {
      const share = i === lots - 1 ? inner - at : Math.max(8, Math.round((inner / lots) * (0.7 + rand(cx, cz, 10 + i) * 0.6)));
      const len = Math.min(share, inner - at);
      if (len < 6) break;
      const depth = inner * (0.55 + rand(cx, cz, 20 + i) * 0.45);
      const h = 8 + Math.floor(rand(cx, cz, 30 + i) * 9) * 4;
      const w = alongX ? len - 1 : depth;
      const d = alongX ? depth : len - 1;
      const x = alongX ? bx0 + KERB + at + len / 2 : bx0 + KERB + depth / 2;
      const z = alongX ? bz0 + KERB + depth / 2 : bz0 + KERB + at + len / 2;
      const mat = K.buildings[Math.floor(rand(cx, cz, 40 + i) * K.buildings.length)];
      const m = new THREE.Mesh(buildingGeometry(w, h, d), mat);
      m.position.set(x, 0, z);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      solids.push({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2, h });
      at += len;
    }
    return { object: group, solids };
  },

  vehicles: (): VehicleSpawn[] => [{ x: 42, z: 4, heading: 0, color: '#d6322b' }],

  modules: (): GameModule[] => [new FootballModule({ x: PARK.cx * S + ROAD + (S - ROAD) / 2, z: PARK.cz * S + ROAD + (S - ROAD) / 2 })],
};
