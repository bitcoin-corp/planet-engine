import * as THREE from 'three';

/**
 * THE STREET CAMERA. It orbits a target from behind and above; a drag on the canvas (or the mouse wheel) turns and tilts
 * it, and while the target moves it eases round behind the way it's going, quicker the faster it goes. The move keys are
 * read relative to this camera's yaw, so it never swings itself behind you while you stand still (S would spin you).
 */
export class FollowCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** Round the target (radians, the same sense as a heading: the camera looks along yaw). */
  yaw = 0;
  /** Up from level (radians). */
  pitch = 0.32;
  distance = 6.5;
  /** How high above the target's feet it looks. */
  lookHeight = 1.5;
  private readonly at = new THREE.Vector3();
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private readonly offs: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 900);
    const down = (e: PointerEvent) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    const move = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.yaw += (e.clientX - this.lastX) * 0.006;
      this.pitch = Math.max(0.05, Math.min(1.2, this.pitch + (e.clientY - this.lastY) * 0.004));
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    const up = () => (this.dragging = false);
    const wheel = (e: WheelEvent) => {
      this.distance = Math.max(3, Math.min(30, this.distance * (1 + Math.sign(e.deltaY) * 0.08)));
      e.preventDefault();
    };
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    this.offs.push(
      () => canvas.removeEventListener('pointerdown', down),
      () => window.removeEventListener('pointermove', move),
      () => window.removeEventListener('pointerup', up),
      () => canvas.removeEventListener('wheel', wheel),
    );
  }

  /** Snap behind a heading (spawning, getting into a car). */
  snap(x: number, y: number, z: number, heading: number) {
    this.yaw = heading;
    this.at.set(x, y + this.lookHeight, z);
    this.update(x, y, z, heading, 0, 1);
  }

  /**
   * Follow the target at (x, y, z), moving at `speed` (m/s) along `heading`. `dt` in seconds. The camera eases round
   * behind a moving target (not while dragging).
   */
  update(x: number, y: number, z: number, heading: number, speed: number, dt: number) {
    if (!this.dragging && speed > 0.5) {
      let d = heading - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * Math.min(4, 0.6 + speed * 0.12));
    }
    this.at.lerp(new THREE.Vector3(x, y + this.lookHeight, z), Math.min(1, dt * 12));
    const h = Math.cos(this.pitch) * this.distance;
    this.camera.position.set(this.at.x - Math.cos(this.yaw) * h, this.at.y + Math.sin(this.pitch) * this.distance, this.at.z - Math.sin(this.yaw) * h);
    this.camera.lookAt(this.at);
  }

  dispose() {
    for (const f of this.offs) f();
  }
}
