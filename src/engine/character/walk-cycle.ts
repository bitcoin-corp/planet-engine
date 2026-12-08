import type { Pose } from './mannequin';

/**
 * THE ANIMATION DRIVER, IN CODE. A gait as a function of a phase (0..1 round one stride) and how fast the body's going:
 * stood (a slow breath), walking (arms and legs swinging opposite) and running (longer strides, knees up, a forward lean).
 * No clips: a city can swap this for a skinned model and its own clips if it has the rights to them.
 *
 *   const g = new Gait();
 *   const pose = g.step(speed, dt);   rig.apply(pose, 0.35);   rig.tilt = g.tilt;
 */

/** Speeds (m/s) the gait blends between: a walk's full swing at WALK, a run's at RUN. */
export const WALK = 1.6;
export const RUN = 4.5;

export class Gait {
  /** Round one stride, 0..1. */
  phase = 0;
  /** The forward lean the gait wants (radians). */
  tilt = 0;
  private t = 0;

  step(speed: number, dt: number): Pose {
    this.t += dt;
    const s = Math.max(0, speed);
    // (strides a second: a walk about 1.8, a sprint about 3)
    const rate = s < 0.05 ? 0 : 1.2 + Math.min(1.8, s * 0.33);
    this.phase = (this.phase + rate * dt) % 1;
    const walk = Math.min(1, s / WALK);
    const run = Math.max(0, Math.min(1, (s - WALK) / (RUN - WALK)));
    const a = this.phase * Math.PI * 2;
    const sw = Math.sin(a);
    const legSwing = 0.45 * walk + 0.35 * run;
    const armSwing = 0.35 * walk + 0.5 * run;
    // (the knee bends on the leg coming through: the back half of its swing)
    const kneeL = Math.max(0, -Math.cos(a)) * (0.5 * walk + 0.9 * run);
    const kneeR = Math.max(0, Math.cos(a)) * (0.5 * walk + 0.9 * run);
    const breath = s < 0.05 ? Math.sin(this.t * 1.6) * 0.02 : 0;
    this.tilt = 0.06 * walk + 0.16 * run;
    return {
      spine: [breath, 0, 0],
      chest: [-0.03 * run, sw * 0.1 * walk, 0],
      neck: [0.05 * run, 0, 0],
      lThigh: [-sw * legSwing, 0, 0],
      rThigh: [sw * legSwing, 0, 0],
      lShin: [kneeL, 0, 0],
      rShin: [kneeR, 0, 0],
      lArm: [sw * armSwing, 0, 0.08],
      rArm: [-sw * armSwing, 0, -0.08],
      lFore: [-0.25 - 0.9 * run, 0, 0],
      rFore: [-0.25 - 0.9 * run, 0, 0],
    };
  }
}

/** Sat at a wheel: thighs forward, shins down, hands out on the rim. */
export const SEATED: Pose = {
  lThigh: [-1.45, 0, 0.05],
  rThigh: [-1.45, 0, -0.05],
  lShin: [1.4, 0, 0],
  rShin: [1.4, 0, 0],
  lArm: [-1.0, 0, 0.15],
  rArm: [-1.0, 0, -0.15],
  lFore: [-0.5, 0, 0],
  rFore: [-0.5, 0, 0],
};
