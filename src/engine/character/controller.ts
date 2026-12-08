import type { Solids } from '../world/solids';
import { RUN, WALK } from './walk-cycle';

/**
 * THE CHARACTER CONTROLLER, on foot. The move keys are read relative to the camera (W away from it, A to its left), the
 * body turns smoothly towards the way it's going, speeds up and slows down rather than snapping, and is pushed out of
 * whatever it walks into. SHIFT sprints. SPACE jumps (a little hop: enough to clear a kerb, not a building).
 */
export interface MoveInput {
  /** The move keys: x right, y forward (-1..1). */
  x: number;
  y: number;
  sprint: boolean;
  jump: boolean;
}

export const SPRINT = 1.7;
const RADIUS = 0.35;
const GRAVITY = 18;
const JUMP_V = 5.2;

export class Walker {
  x = 0;
  z = 0;
  /** Height off the ground (a jump). */
  y = 0;
  heading = 0;
  speed = 0;
  private vy = 0;

  constructor(
    private readonly solids: Solids,
    private readonly ground: (x: number, z: number) => number = () => 0,
  ) {}

  /** The feet's world height. */
  get feet() {
    return this.ground(this.x, this.z) + this.y;
  }

  place(x: number, z: number, heading: number) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.speed = 0;
    this.y = 0;
    this.vy = 0;
  }

  /** One step: `camYaw` is the camera's yaw (the keys are relative to it). */
  step(i: MoveInput, camYaw: number, dt: number) {
    const len = Math.hypot(i.x, i.y);
    let want = 0;
    if (len > 0) {
      // (forward along the camera's yaw; right is +90 degrees from it)
      const fx = Math.cos(camYaw);
      const fz = Math.sin(camYaw);
      const rx = -fz;
      const rz = fx;
      const dx = (fx * i.y + rx * i.x) / len;
      const dz = (fz * i.y + rz * i.x) / len;
      const target = Math.atan2(dz, dx);
      let d = target - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // (a sharp turn slows you: you can't run backwards)
      this.heading += d * Math.min(1, dt * 10);
      want = (i.sprint ? RUN * SPRINT : RUN) * (Math.abs(d) > 2 ? 0.4 : 1);
    }
    const accel = want > this.speed ? 14 : 18;
    this.speed += Math.max(-accel * dt, Math.min(accel * dt, want - this.speed));
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.z += Math.sin(this.heading) * this.speed * dt;
    // (a jump: off the ground, gravity brings you back)
    if (i.jump && this.y === 0) this.vy = JUMP_V;
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y = Math.max(0, this.y + this.vy * dt);
      if (this.y === 0) this.vy = 0;
    }
    const hit = this.solids.push(this, RADIUS, this.y);
    // (into a wall: what's left of the speed is along it)
    if (hit) this.speed *= 0.85 + 0.15 * Math.abs(Math.cos(Math.atan2(hit.nz, hit.nx) - this.heading + Math.PI / 2));
  }

  /** A walking pace or more: for the gait (walk-cycle.ts). */
  static readonly WALK = WALK;
}
