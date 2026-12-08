/**
 * THE HANDBRAKE AND DRIFTING, for a car (not a bike or a board). Without this the drive carries the car's whole velocity
 * round with its nose every step, so nothing could ever slide.
 *
 *   handbrake  SPACE: the rear wheels lock. Pulled with the wheel over at speed the back steps out (a kick of yaw), the
 *              tyres let go (low grip) and the car slides on where it was going while its nose comes round; it scrubs
 *              speed (the rear locked)
 *   drift      past ENTER (about 10 degrees of slip) on the handbrake at speed the car is drifting (a knock that throws
 *              it sideways isn't a drift: that grips as it always did): the velocity no longer follows the nose, and the
 *              wheel swings the back round (counter-steer, the wheel against the slide, takes the rotation off)
 *   let go     SPACE up and the drift's over: the rotation dies, the tyres grip at the car's own grip and it's driving
 *              normally again in about a third of a second (under EXIT, about 5 degrees, or CATCH seconds at the most)
 *   scoring    a combo while sliding: slip angle (degrees) x speed (m/s) x time x 0.4. Straighten up (0.7 s under the
 *              angle) and it's BANKED into the session's drift total; crash into something or spin it round and the
 *              combo's LOST
 *   donuts     a full turn of the car on the handbrake or in a drift, tight (it never gets further than DONUT.wide from
 *              where the turn began), is a DONUT into the combo: DONUT.per points, times its place in a chain
 *
 *   const d = new Drift()
 *   const k = d.step({ vf, vl, steer, key, throttle, handbrake, grip }, dt)   (each drive step: k.slide, k.yaw, k.grip)
 *   d.turn(a, x, z, speed, sliding, dt)                                         (after the move: a donut done?)
 *   d.score(speed, crashed, t, dt)                                              (after the move: the combo)
 *
 * Points only: what a city does with them (a leaderboard, a prize) is the city's business, not the engine's.
 */

/** The drift's numbers (radians, m/s, seconds). */
export const DRIFT = {
  /** Slip angle over this, at speed: drifting (about 10 degrees). */
  enter: 0.17,
  /** Back under this: gripping again (about 5 degrees). */
  exit: 0.09,
  /** The least forward speed (m/s) a drift starts at (about 16 mph). */
  minSpeed: 7,
  /** The handbrake's kick: the yaw rate (rad/s) the back steps out with, more the faster you're going. */
  kick: 1.1,
  kickFast: 0.9,
  /** Lateral grip (1/s) with the rear locked. */
  gripHand: 0.5,
  /** How much of the speed the tyres scrub sideways comes back as forward speed (on the handbrake / gripping again). */
  keepHand: 0.2,
  keepCatch: 0.5,
  /** SPACE let go: how fast the back's rotation dies (1/s), and the longest (s) the drift lasts after it. */
  catchYaw: 14,
  catch: 0.45,
  /** Past this it's spun (about 110 degrees): the combo's lost. */
  spun: 1.9,
  /** Points: degrees x m/s x seconds x this. */
  per: 0.4,
  /** The angle (rad) and speed (m/s) that score. */
  scoreAngle: 0.17,
  scoreSpeed: 8,
  /** Straight this long (s) and the combo banks. */
  bankAfter: 0.7,
  /** A knock that takes this much speed off at once (m/s) ends the combo: crashed. */
  crash: 5,
};

/** The donuts' numbers (radians, world units, seconds). */
export const DONUT = {
  /** Points for a donut, times its place in the chain (up to chainMax). */
  per: 250,
  chainMax: 5,
  /** A full turn that got this far (world units) from where it began is a loop round a corner, not a donut. */
  wide: 30,
  /** The speeds (units/s) a donut's turned at: a car stood still turning isn't one, nor is a fast sweeping arc. */
  minSpeed: 2,
  maxSpeed: 22,
  /** Not turning, or off the handbrake and out of the drift, this long (s): the spin's over and the chain with it. */
  gap: 0.6,
};
const TAU = Math.PI * 2;

export interface DriftIn {
  /** Forward and sideways speed (m/s) in the car's frame (+vl: to its right-hand side, r = (-sin a, cos a)). */
  vf: number;
  vl: number;
  /** The wheel as wound on (-1..1) and the key held (-1, 0, 1). */
  steer: number;
  key: number;
  throttle: number;
  handbrake: boolean;
  /** The car's ordinary lateral grip (CAR.grip). */
  grip: number;
}

export interface DriftOut {
  /** Sliding: the velocity doesn't come round with the nose this step. */
  slide: boolean;
  /** The extra yaw rate (rad/s): the back stepping out. */
  yaw: number;
  /** The lateral grip to use this step (1/s). */
  grip: number;
  /** How much of the scrubbed sideways speed comes back forwards (0..1). */
  keep: number;
  /** The forward speed the slide itself scrubs (1/s): sideways tyres cost speed, so a drift settles about 30-35 m/s. */
  scrub: number;
}

/** What the page's CarHud shows of a drift. */
export interface DriftView {
  combo: number;
  angle: number;
  /** Donuts in this combo (DRIFTING). */
  donuts: number;
  total: number;
  best: number;
  flash: { score: number; lost: string | null } | null;
}

const NONE: DriftOut = { slide: false, yaw: 0, grip: 0, keep: 0, scrub: 0 };

export class Drift {
  /** The extra yaw rate (rad/s). */
  yaw = 0;
  /** Drifting now (past ENTER, not yet back under EXIT). */
  on = false;
  /** The slip angle (rad): + when the nose has come round further than the way it's going, in +a. */
  slip = 0;
  /** The combo being built, its time (s), how long it's been straight (s). */
  combo = 0;
  comboTime = 0;
  private calm = 0;
  /** This visit's banked drift points and the best single drift. */
  total = 0;
  best = 0;
  /** Drifts banked and lost (the drift check). */
  banked = 0;
  lost = 0;
  /** The last banked or lost drift (the HUD flashes it a few seconds). */
  flash: { score: number; lost: string | null; at: number } | null = null;
  private hbWas = false;
  /** How long (s) SPACE has been let go in this drift. */
  private loose = 0;
  /** Donuts in the combo building, this visit's, and the chain going (its place sets a donut's points). */
  donuts = 0;
  donutTotal = 0;
  private chain = 0;
  /** The turn going round (rad, signed), how long it's not been, where it began and the furthest it's got from there. */
  private spin = 0;
  private spinIdle = 0;
  private spinX = 0;
  private spinZ = 0;
  private spinFar = 0;
  private lastA: number | null = null;

  /** Out of the car (or a new one): nothing carried over. */
  reset() {
    this.yaw = 0;
    this.on = false;
    this.slip = 0;
    this.combo = 0;
    this.comboTime = 0;
    this.calm = 0;
    this.hbWas = false;
    this.loose = 0;
    this.donuts = 0;
    this.chain = 0;
    this.spin = 0;
    this.spinIdle = 0;
    this.lastA = null;
  }

  /**
   * After the step's move: the car's heading (rad), where it is, its speed (units/s) and whether it's on the handbrake
   * or drifting. A full tight turn is a DONUT into the combo (true the step it lands).
   */
  turn(a: number, x: number, z: number, speed: number, sliding: boolean, dt: number): boolean {
    const C = DONUT;
    const raw = this.lastA === null ? 0 : a - this.lastA;
    this.lastA = a;
    const da = Math.atan2(Math.sin(raw), Math.cos(raw));
    if (!sliding || speed < C.minSpeed || speed > C.maxSpeed || Math.abs(da) < 1e-4) {
      this.spinIdle += dt;
      if (this.spinIdle > C.gap) {
        this.spin = 0;
        this.chain = 0;
      }
      return false;
    }
    // (round the other way: a new turn from here)
    if (this.spin !== 0 && Math.sign(da) !== Math.sign(this.spin)) this.spin = 0;
    if (this.spin === 0) {
      this.spinX = x;
      this.spinZ = z;
      this.spinFar = 0;
    }
    this.spinIdle = 0;
    this.spin += da;
    this.spinFar = Math.max(this.spinFar, Math.hypot(x - this.spinX, z - this.spinZ));
    if (Math.abs(this.spin) < TAU) return false;
    const tight = this.spinFar <= C.wide;
    this.spin -= Math.sign(this.spin) * TAU;
    this.spinX = x;
    this.spinZ = z;
    this.spinFar = 0;
    if (!tight) {
      this.chain = 0;
      return false;
    }
    this.chain = Math.min(C.chainMax, this.chain + 1);
    this.donuts++;
    this.donutTotal++;
    this.combo += C.per * this.chain;
    this.calm = 0;
    return true;
  }

  /** A donut going round now (an eighth of a turn or more, or a chain going, still turning): no SPUN OUT, no banking
   *  mid-spin. */
  spinning(): boolean {
    return this.spinIdle < DONUT.gap && (Math.abs(this.spin) > Math.PI / 4 || this.chain > 0);
  }

  /** One drive step: whether it's sliding, the yaw the back adds, the grip the tyres have. */
  step(i: DriftIn, dt: number): DriftOut {
    const D = DRIFT;
    const slip = i.vf > 1 ? Math.atan2(-i.vl, i.vf) : 0;
    this.slip = slip;
    const edge = i.handbrake && !this.hbWas;
    this.hbWas = i.handbrake;
    // (how much the speed lets the back step out: none at a crawl, all of it by 18 m/s)
    const sf = Math.max(0, Math.min(1, (i.vf - 4) / 14));
    // The handbrake yanked with the wheel over: the back steps out
    if (edge && i.vf > 6) {
      const dir = Math.sign(i.key) || Math.sign(i.steer);
      this.yaw += dir * (D.kick + D.kickFast * sf);
    }
    // (a drift starts on the handbrake only: a knock that throws the car sideways is the old drive's, gripping again)
    if (!this.on && i.handbrake && i.vf > D.minSpeed && Math.abs(slip) > D.enter) this.on = true;
    // (off once it's gripping again, or at the latest CATCH seconds after SPACE is let go: it never hangs on)
    if (this.on && (i.vf < 4 || (!i.handbrake && (Math.abs(slip) < D.exit || this.loose >= D.catch)))) this.on = false;
    const slide = (i.handbrake && i.vf > 3) || this.on;
    if (!slide) {
      this.loose = 0;
      this.yaw *= Math.exp(-12 * dt);
      if (Math.abs(this.yaw) < 1e-3) this.yaw = 0;
      return NONE;
    }
    if (!i.handbrake) {
      // SPACE let go: the back grips again at once. The rotation dies, the tyres take the sideways speed off at the
      // car's own grip (some of it carried on forwards, so it drives out of it rather than bogging down), and it's
      // driving normally again in about a third of a second
      this.loose += dt;
      this.yaw *= Math.exp(-D.catchYaw * dt);
      return { slide: true, yaw: this.yaw, grip: i.grip, keep: D.keepCatch, scrub: 0 };
    }
    this.loose = 0;
    // Rear locked: the wheel swings the back round
    this.yaw += i.steer * 2.6 * sf * dt;
    this.yaw *= Math.exp(-0.9 * dt);
    this.yaw = Math.max(-2.4, Math.min(2.4, this.yaw));
    return { slide: true, yaw: this.yaw, grip: D.gripHand, keep: D.keepHand, scrub: 0 };
  }

  /**
   * After the step's move: the combo. `speed` (m/s); `crashed`: a knock took DRIFT.crash or more off this step. Returns
   * the points banked this step (0 if none), and -1 if a combo was lost.
   */
  score(speed: number, crashed: boolean, t: number, dt: number): number {
    const D = DRIFT;
    // (going round in a donut, past the angle is the point: never SPUN OUT)
    const spun = this.on && Math.abs(this.slip) > D.spun && !this.spinning();
    if ((crashed || spun) && this.combo > 0) {
      this.flash = { score: Math.round(this.combo), lost: crashed ? 'CRASHED' : 'SPUN OUT', at: t };
      this.combo = 0;
      this.comboTime = 0;
      this.calm = 0;
      this.donuts = 0;
      this.chain = 0;
      this.lost++;
      return -1;
    }
    if (this.on && speed > D.scoreSpeed && Math.abs(this.slip) > D.scoreAngle) {
      const deg = (Math.min(Math.abs(this.slip), 1.2) * 180) / Math.PI;
      this.combo += deg * speed * dt * D.per;
      this.comboTime += dt;
      this.calm = 0;
      return 0;
    }
    if (this.combo <= 0) return 0;
    if (this.spinning()) {
      this.calm = 0;
      return 0;
    }
    this.calm += dt;
    if (this.calm < D.bankAfter) return 0;
    const pts = Math.round(this.combo);
    this.total += pts;
    this.best = Math.max(this.best, pts);
    this.banked++;
    this.combo = 0;
    this.comboTime = 0;
    this.calm = 0;
    this.donuts = 0;
    this.flash = { score: pts, lost: null, at: t };
    return pts;
  }

  /** The HUD's view: null when there's nothing to show. */
  view(t: number): DriftView | null {
    const f = this.flash && t - this.flash.at < 3 ? this.flash : null;
    if (this.combo <= 0 && !f) return null;
    return {
      combo: Math.round(this.combo),
      angle: Math.round((Math.abs(this.slip) * 180) / Math.PI),
      donuts: this.donuts,
      total: this.total,
      best: this.best,
      flash: f ? { score: f.score, lost: f.lost } : null,
    };
  }
}
