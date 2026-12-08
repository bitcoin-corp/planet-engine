import { DRIFT, Drift } from './drift';
import type { Solids } from '../world/solids';

/**
 * VEHICLE PHYSICS: an arcade car model that feels right on a keyboard. Ported from the source game's drive step, with
 * its game-specific parts (damage, boats, flying cars, police, pedestrians) taken out.
 *
 *   - The throttle pulls the forward speed up to TOP (twice as hard out of a reverse), the brake pulls it to a stop, then
 *     S reverses; off the pedals it coasts down on drag plus a little rolling friction.
 *   - The wheel winds on, it doesn't snap: a key turns the lock on over about a third of a second (back to the middle
 *     quicker), and the faster you go the less lock there is.
 *   - Steering bites with speed (none stood still, full by 7 m/s, a little less at the top end); reversing turns the
 *     other way like a real car.
 *   - The tyres hold the car to its nose: the sideways speed dies at GRIP per second. On the handbrake (drift.ts) the
 *     rear lets go and the car slides.
 *   - Walls: the car is a circle of `radius` pushed out of the city's solids; the speed it drove into the wall is lost.
 *
 * Units: metres, seconds; heading `a` radians with forward (cos a, sin a) in x z.
 */
export const CAR = {
  accel: 20,
  brake: 30,
  reverse: 7,
  top: 58,
  reverseTop: 9,
  drag: 0.55,
  steer: 2.1,
  grip: 9,
  driftGrip: 1.1,
  radius: 1.9,
};
export type CarFeel = typeof CAR;

export interface DriveInput {
  /** -1 (brake / reverse) .. 1 (gas). */
  throttle: number;
  /** -1 (left) .. 1 (right). */
  steer: number;
  handbrake: boolean;
}

export class Vehicle {
  x = 0;
  z = 0;
  a = 0;
  vx = 0;
  vz = 0;
  /** The body's lean (radians) out of a corner and its dip under braking: the mesh reads them. */
  roll = 0;
  pitch = 0;
  /** The wheel as wound on now (-1..1). */
  steerNow = 0;
  /** The sideways speed (m/s): skids. */
  slide = 0;
  readonly drift = new Drift();
  private lastVf = 0;
  private t = 0;
  private driftV = 0;

  constructor(
    readonly feel: CarFeel = CAR,
    private readonly solids?: Solids,
  ) {}

  /** The drift's HUD view, on the car's own clock. */
  driftView() {
    return this.drift.view(this.t);
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  /** Forward speed (m/s, negative reversing). */
  get forward() {
    return this.vx * Math.cos(this.a) + this.vz * Math.sin(this.a);
  }

  place(x: number, z: number, a: number) {
    this.x = x;
    this.z = z;
    this.a = a;
    this.vx = this.vz = 0;
    this.steerNow = 0;
    this.drift.reset();
  }

  step(input: DriveInput, dt: number) {
    this.t += dt;
    const P = this.feel;
    let { throttle, steer } = input;
    const { handbrake } = input;
    const knocked = this.driftV - this.speed > DRIFT.crash;
    const fx = Math.cos(this.a);
    const fz = Math.sin(this.a);
    // (the car's right-hand side, r = (-sin a, cos a))
    let vf = this.vx * fx + this.vz * fz;
    let vl = -this.vx * fz + this.vz * fx;
    const lock = 1 - 0.3 * Math.min(1, Math.abs(vf) / P.top);
    const wind = handbrake ? 9 : steer === 0 || Math.sign(steer) !== Math.sign(this.steerNow) ? 6 : 3.2;
    this.steerNow += Math.max(-wind * dt, Math.min(wind * dt, steer * lock - this.steerNow));
    steer = this.steerNow;
    throttle = Math.max(-1, Math.min(1, throttle));
    if (throttle > 0) vf = Math.min(P.top, vf + P.accel * throttle * dt * (vf < 0 ? 2.2 : 1));
    else if (throttle < 0) vf = vf > 0.4 ? Math.max(0, vf - P.brake * dt) : Math.max(-P.reverseTop, vf - P.reverse * dt);
    else vf -= vf * P.drag * dt + Math.sign(vf) * Math.min(Math.abs(vf), 1.2 * dt);
    if (handbrake) vf -= vf * 0.9 * dt;
    const bite = Math.max(-1, Math.min(1, vf / 7)) * (1 - 0.35 * Math.min(1, Math.abs(vf) / P.top));
    const turn = steer * P.steer * bite * (handbrake ? 1.45 : 1) * dt;
    this.a += turn;
    // THE HANDBRAKE AND THE DRIFT (drift.ts): sliding, the velocity doesn't come round with the nose (the front wheels
    // pull half of the steering's turn into it, the back stepping out none), and the tyres scrub the sideways speed off
    // at the slide's grip, some of it back into forward speed. Not sliding: the ordinary drive exactly
    const dk = this.drift.step({ vf, vl, steer, key: input.steer, throttle, handbrake, grip: P.grip }, dt);
    if (dk.slide) {
      this.a += dk.yaw * dt;
      const d = turn * 0.5 + dk.yaw * dt;
      const c = Math.cos(d);
      const s = Math.sin(d);
      [vf, vl] = [vf * c + vl * s, -vf * s + vl * c];
      const vl2 = vl * Math.exp(-dk.grip * dt);
      vf += Math.sign(vf) * Math.abs(vl - vl2) * dk.keep - vf * dk.scrub * dt;
      vl = vl2;
      const sp = Math.hypot(vf, vl);
      if (sp > P.top) {
        vf *= P.top / sp;
        vl *= P.top / sp;
      }
    } else vl *= Math.exp(-(handbrake ? P.driftGrip : P.grip) * dt);
    const f2x = Math.cos(this.a);
    const f2z = Math.sin(this.a);
    this.vx = f2x * vf - f2z * vl;
    this.vz = f2z * vf + f2x * vl;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // Walls: out of them, and the speed into them gone (a glancing blow keeps most of it)
    const pre = this.speed;
    if (this.solids) {
      const hit = this.solids.push(this, P.radius, 0);
      if (hit) {
        const into = this.vx * hit.nx + this.vz * hit.nz;
        if (into < 0) {
          this.vx -= into * hit.nx * 1.3;
          this.vz -= into * hit.nz * 1.3;
        }
      }
    }
    this.drift.turn(this.a, this.x, this.z, this.speed, dk.slide, dt);
    this.drift.score(this.speed, knocked || pre - this.speed > DRIFT.crash, this.t, dt);
    this.driftV = this.speed;
    this.slide = Math.abs(vl);
    // The body leans out of the corners and dips under braking
    const accel = (vf - this.lastVf) / dt;
    this.lastVf = vf;
    const wantRoll = Math.max(-0.08, Math.min(0.08, -steer * bite * Math.abs(vf) * 0.0045 - vl * 0.012));
    const wantPitch = Math.max(-0.05, Math.min(0.05, accel * 0.0028));
    this.roll += (wantRoll - this.roll) * Math.min(1, dt * 7);
    this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 9);
  }
}
