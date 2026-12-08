import * as THREE from 'three';

/**
 * A PERSON FROM PRIMITIVES. A low-poly figure built from capsules, a box and a sphere, with twelve joints a pose can turn.
 * No model files and no animation clips: everything about how it moves is code (walk-cycle.ts), so a city can ship
 * people without any third-party assets. Faces +z in its own frame; `place` turns it to a world heading.
 *
 * Ported from the source game's stand-in fighter rig (its capsule body), with the game's own costume pieces removed.
 */

export type Joint = 'spine' | 'chest' | 'neck' | 'head' | 'lArm' | 'lFore' | 'rArm' | 'rFore' | 'lThigh' | 'lShin' | 'rThigh' | 'rShin';
export type Euler3 = [number, number, number];
/** Joint rotations in the rig's own frame (it faces +z; x < 0 swings a limb forward). */
export type Pose = Partial<Record<Joint, Euler3>>;

/** How a figure looks: its colours, its headgear and how broad it's built (1 = average). */
export interface Look {
  skin: string;
  top: string;
  pants: string;
  shoes: string;
  accent: string;
  head: 'bald' | 'cap' | 'beanie';
  build: number;
}

export const DEFAULT_LOOK: Look = { skin: '#c99a76', top: '#3d5afe', pants: '#263238', shoes: '#eeeeee', accent: '#00e5ff', head: 'cap', build: 1 };

const JOINTS: Joint[] = ['spine', 'chest', 'neck', 'head', 'lArm', 'lFore', 'rArm', 'rFore', 'lThigh', 'lShin', 'rThigh', 'rShin'];
const THIGH = 0.45;
const SHIN = 0.455;
/** The thigh joints sit this far under the pelvis origin. */
const HIP_DROP = 0.06;

export class Mannequin {
  readonly root = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  private readonly joints = {} as Record<Joint, THREE.Group>;
  private readonly cur = {} as Record<Joint, Euler3>;
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  /** Body tilt about the hips (radians, forward +): into a run, back against a skid. Eased. */
  tilt = 0;
  private curTilt = 0;

  constructor(look: Look = DEFAULT_LOOK) {
    const b = look.build;
    const mat = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...opts });
      this.materials.push(m);
      return m;
    };
    const skin = mat(look.skin, { roughness: 0.6 });
    const top = mat(look.top, { roughness: 0.85 });
    const pants = mat(look.pants, { roughness: 0.9 });
    const shoes = mat(look.shoes, { roughness: 0.5 });
    const accent = mat(look.accent, { emissive: new THREE.Color(look.accent), emissiveIntensity: 0.6, roughness: 0.4 });
    const dark = mat('#08060c', { roughness: 0.25, metalness: 0.4 });

    const cap = (r: number, len: number, m: THREE.Material, y: number, parent: THREE.Object3D, sx = 1, sz = 1) => {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), m);
      mesh.position.y = y;
      mesh.scale.set(sx, 1, sz);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const joint = (name: Joint, parent: THREE.Object3D, x: number, y: number, z = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      this.joints[name] = g;
      this.cur[name] = [0, 0, 0];
      return g;
    };

    this.root.add(this.pelvis);

    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.34 * b, 0.2, 0.22), pants);
    hips.castShadow = true;
    this.pelvis.add(hips);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.35 * b, 0.04, 0.23), accent);
    belt.position.y = 0.09;
    this.pelvis.add(belt);

    const spine = joint('spine', this.pelvis, 0, 0.08);
    cap(0.14 * b, 0.12, top, 0.1, spine, 1.1, 0.8);
    const chest = joint('chest', spine, 0, 0.2);
    cap(0.17 * b, 0.2, top, 0.17, chest, 1.25, 0.72);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.02), accent);
    stripe.position.set(0.08 * b, 0.2, 0.125);
    chest.add(stripe);

    const neck = joint('neck', chest, 0, 0.42);
    cap(0.055 * b, 0.06, skin, 0.03, neck);
    const head = joint('head', neck, 0, 0.1);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 14), skin);
    skull.scale.set(0.92, 1.1, 1);
    skull.position.y = 0.08;
    skull.castShadow = true;
    head.add(skull);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), dark);
      eye.position.set(sx * 0.04, 0.1, 0.1);
      head.add(eye);
    }
    if (look.head === 'cap') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), top);
      dome.position.y = 0.12;
      head.add(dome);
      const peak = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.015, 0.13), dark);
      peak.position.set(0, 0.125, 0.15);
      head.add(peak);
    } else if (look.head === 'beanie') {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), top);
      h.position.set(0, 0.11, -0.005);
      h.scale.set(0.98, 1.25, 1.05);
      head.add(h);
    }

    for (const side of [-1, 1] as const) {
      const s = side === 1 ? 'l' : 'r';
      const arm = joint(`${s}Arm` as Joint, chest, side * 0.23 * b, 0.33);
      cap(0.058 * b, 0.19, top, -0.14, arm);
      const fore = joint(`${s}Fore` as Joint, arm, 0, -0.3);
      cap(0.048 * b, 0.17, skin, -0.12, fore);
      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.066 * b, 12, 10), skin);
      fist.scale.set(0.9, 1, 1.15);
      fist.position.y = -0.29;
      fore.add(fist);
    }

    for (const side of [-1, 1] as const) {
      const s = side === 1 ? 'l' : 'r';
      const thigh = joint(`${s}Thigh` as Joint, this.pelvis, side * 0.1 * b, -HIP_DROP);
      cap(0.078 * b, 0.28, pants, -0.21, thigh);
      const shin = joint(`${s}Shin` as Joint, thigh, 0, -THIGH);
      cap(0.064 * b, 0.28, pants, -0.2, shin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 0.26), shoes);
      foot.position.set(0, -SHIN + 0.035, 0.055);
      foot.castShadow = true;
      shin.add(foot);
    }
  }

  /** Move towards a pose. `rate` is the fraction of the gap closed this frame (1: at once). */
  apply(pose: Pose, rate: number) {
    for (const j of JOINTS) {
      const t = pose[j] ?? [0, 0, 0];
      const c = this.cur[j];
      c[0] += (t[0] - c[0]) * rate;
      c[1] += (t[1] - c[1]) * rate;
      c[2] += (t[2] - c[2]) * rate;
      this.joints[j].rotation.set(c[0], c[1], c[2]);
    }
  }

  /**
   * Stand the figure at world (x, z), its feet on `groundY`, facing `heading` (radians: forward is (cos, sin) in x z).
   * The hips are lifted so the lower foot meets the floor, whatever the legs are doing.
   */
  place(x: number, groundY: number, z: number, heading: number) {
    this.root.position.set(x, 0, z);
    this.root.rotation.y = Math.PI / 2 - heading;
    const reach = (thigh: Joint, shin: Joint) => {
      const a = this.cur[thigh][0];
      const b = this.cur[shin][0];
      return THIGH * Math.cos(a) + SHIN * Math.cos(a + b);
    };
    const legs = Math.max(reach('lThigh', 'lShin'), reach('rThigh', 'rShin')) + HIP_DROP;
    this.pelvis.position.y = groundY + legs;
    this.curTilt += (this.tilt - this.curTilt) * 0.25;
    this.pelvis.rotation.x = this.curTilt;
  }

  /** World position of the head (a camera target, a name tag). */
  headPos(out: THREE.Vector3) {
    return this.joints.head.getWorldPosition(out);
  }

  dispose() {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
