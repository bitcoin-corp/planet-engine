/**
 * ADAPTIVE QUALITY. The starting tier (High or Lite) is picked once, from the device; this watches the frames as they
 * come and steps down a rung at a time while they're slow (the most expensive, least missed thing first: ambient
 * occlusion, then reflections and half the shadow updates, then the resolution...), and back up one when they've been
 * quick a while. A step back up that makes it slow again is undone, and the next try waits twice as long (up to two
 * minutes), so a machine that can't hold a rung isn't made to stutter on it.
 *
 *   const q = new Adaptive([{ name: 'shadows', set: (on) => (renderer.shadowMap.enabled = on) }, ...])
 *   q.frame(ms)        every frame, its wall time (requestAnimationFrame to requestAnimationFrame)
 *   q.level            how many rungs are off (0: everything on)
 *
 * Slow: a second's frames averaging over `slow` ms (18: missing 60 fps). Quick: under `quick` (holding 60). A frame over
 * HITCH_MS is a hitch (a chunk built, a shader compiled, the tab away), not the steady cost: it isn't counted.
 *
 * DEEP RUNGS. A rung can carry its own `slow` / `quick`: those after the last plain one only go once the frames are
 * really slow (well under 30), so a machine that holds a paced 30 keeps its picture, and a weak GPU still gets the
 * smaller frame it needs. `floor` is the plain rungs all off (pace.ts paces from there), deep or not.
 */
export type Rung = { name: string; set: (on: boolean) => void; slow?: number; quick?: number };

/**
 * A frame over this (ms) is a hitch, not counted. It was 100: a machine whose every frame took over 100 ms (under 10 FPS)
 * never closed a second's window, so the quality never stepped down at all on the machines that needed it most.
 */
export const HITCH_MS = 250;

export class Adaptive {
  level = 0;
  private t = 0;
  private at = 0;
  private sum = 0;
  private n = 0;
  private changed = 0;
  private upAt = -1e9;
  private wait: number;
  /** the last second's average frame (ms) */
  avg = 0;
  private slowFor = 0;

  /** How many rungs are plain (no `slow` of their own): `floor` is these all off. */
  private readonly plain: number;

  constructor(
    private readonly rungs: Rung[],
    private readonly o: { slow: number; quick: number; wait: number; settle: number } = { slow: 18, quick: 17.2, wait: 8, settle: 6 },
  ) {
    this.wait = o.wait;
    const k = rungs.findIndex((r) => r.slow !== undefined);
    this.plain = k < 0 ? rungs.length : k;
  }

  /** The rungs that are off now, by name. */
  off() {
    return this.rungs.slice(0, this.level).map((r) => r.name);
  }

  /** Every plain rung's off: the quality's as low as it goes short of the deep rungs (pace.ts paces the frames only then). */
  get floor() {
    return this.level >= this.plain;
  }

  /** How many rungs there are. */
  get length() {
    return this.rungs.length;
  }

  /** Force a level (tests, and ?quality=N). */
  set(level: number) {
    const k = Math.max(0, Math.min(this.rungs.length, Math.round(level)));
    while (this.level < k) this.rungs[this.level++].set(false);
    while (this.level > k) this.rungs[--this.level].set(true);
    this.changed = this.t;
  }

  frame(ms: number) {
    this.t += Math.min(ms, HITCH_MS) / 1000;
    if (ms > HITCH_MS) return;
    this.sum += ms;
    this.n++;
    if (this.t - this.at < 1) return;
    const avg = (this.avg = this.sum / this.n);
    this.sum = 0;
    this.n = 0;
    this.at = this.t;
    // (the first seconds compile everything and stream the city in: not a fair read)
    if (this.t < this.o.settle) return;
    // (three slow seconds running, not one: a hitch, a tab coming back, a busy moment on the machine isn't the frame's cost)
    // (the next rung down's own idea of slow, and the last one off's of quick: the deep rungs' are further out)
    const slow = this.rungs[this.level]?.slow ?? this.o.slow;
    const quick = this.level > 0 ? (this.rungs[this.level - 1].quick ?? this.o.quick) : this.o.quick;
    this.slowFor = avg > slow ? this.slowFor + 1 : 0;
    if (this.slowFor >= 3 && this.level < this.rungs.length && this.t - this.changed > 1.5) {
      this.slowFor = 0;
      // Slow again just after a step back up: that rung's too much here; wait longer before trying it again
      if (this.t - this.upAt < 6) this.wait = Math.min(120, this.wait * 2);
      this.rungs[this.level++].set(false);
      this.changed = this.t;
    } else if (avg < quick && this.level > 0 && this.t - this.changed > this.wait) {
      this.rungs[--this.level].set(true);
      this.changed = this.upAt = this.t;
    }
  }
}
