import * as THREE from 'three';
import type { Vehicle } from './vehicle';

/** What the mesh reads of a car (a Vehicle, or a remote player's car eased from the network). */
export type CarPose = Pick<Vehicle, 'x' | 'z' | 'a' | 'roll' | 'pitch' | 'forward' | 'steerNow'>;

/**
 * A CAR FROM PRIMITIVES: a body, a cabin, glass, four wheels, head and tail lamps. No model files. Its length runs along
 * its own +x (forward), so `update` turns it straight to the vehicle's heading; the wheels turn with the steering and
 * roll with the speed, and the body leans with the vehicle's roll and pitch.
 */
export class CarMesh {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly front: THREE.Group[] = [];
  private spin = 0;

  constructor(color: string) {
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.1 });
    const glass = new THREE.MeshStandardMaterial({ color: '#10151c', roughness: 0.1, metalness: 0.9 });
    const tyre = new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.9 });
    const head = new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#fff6d8', emissiveIntensity: 1.2 });
    const tail = new THREE.MeshStandardMaterial({ color: '#ff2a3a', emissive: '#ff2a3a', emissiveIntensity: 1 });
    this.root.add(this.body);
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };
    box(4.3, 0.62, 1.9, paint, 0, 0.62, 0);
    box(2.2, 0.55, 1.7, paint, -0.25, 1.2, 0);
    box(2.25, 0.42, 1.72, glass, -0.25, 1.2, 0);
    box(0.06, 0.16, 0.36, head, 2.16, 0.7, 0.6);
    box(0.06, 0.16, 0.36, head, 2.16, 0.7, -0.6);
    box(0.06, 0.14, 0.4, tail, -2.16, 0.72, 0.6);
    box(0.06, 0.14, 0.4, tail, -2.16, 0.72, -0.6);
    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 16);
    wheelGeo.rotateX(Math.PI / 2);
    for (const [x, z] of [
      [1.35, 0.92],
      [1.35, -0.92],
      [-1.35, 0.92],
      [-1.35, -0.92],
    ]) {
      const hub = new THREE.Group();
      hub.position.set(x, 0.36, z);
      const w = new THREE.Mesh(wheelGeo, tyre);
      w.castShadow = true;
      hub.add(w);
      this.root.add(hub);
      this.wheels.push(w);
      if (x > 0) this.front.push(hub);
    }
  }

  update(v: CarPose, groundY: number, dt: number) {
    this.root.position.set(v.x, groundY, v.z);
    this.root.rotation.y = -v.a;
    this.body.rotation.set(v.roll, 0, -v.pitch);
    this.spin += (v.forward / 0.36) * dt;
    for (const w of this.wheels) w.rotation.z = -this.spin;
    for (const h of this.front) h.rotation.y = -v.steerNow * 0.5;
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
