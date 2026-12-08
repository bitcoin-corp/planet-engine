/**
 * EVEN FRAMES. A machine that draws the street in 28-40 ms misses the 16.7 ms a 60 Hz refresh gives it, so frames land
 * whenever they're done (33, 50, 33, 17 ms...) and the fixed 1/60 steps run 1, 3, 2, 1 a frame: everything stutters.
 *
 * Two things, both standard:
 *   - PACING: a machine that can't hold the screen's rate draws on every 2nd (3rd, 4th) refresh, evenly: a steady 30 on a
 *     60 Hz screen, not a ragged 25-40. It's only taken once the quality's as low as it goes (Adaptive at its floor)
 *     and the frames are still slow; every PROBE_S it lets go for a moment to see if the machine can do better now.
 *   - SNAPPED TIME: a frame's time is counted in whole refreshes (33.3 ms, not 32.9 or 33.8), so every frame of a steady
 *     30 runs exactly two 1/60 steps and everything moves the same distance each frame.
 *
 *   const pace = new Pace()
 *   pace.raf(now)              every requestAnimationFrame: false = skip this one (no step, no draw)
 *   pace.drawn(ms, floor, now) a frame was drawn, `ms` since the last drawn one; floor: the quality's at its lowest
 *   pace.dt(ms)                the frame's time for the game (ms), snapped to whole refreshes
 *
 * ?pace=0 turns it off, ?pace=2 holds every 2nd refresh (for checks).
 */
const RATES = [240, 165, 144, 120, 100, 90, 75, 60, 50, 30];
/** How many drawn frames each read of the frame times takes. */
const WINDOW = 90;
/** How often (s) a paced machine is let go for a moment, to see if it can hold more now; and for how many frames. */
const PROBE_S = 20;
const PROBE_FRAMES = 45;

export class Pace {
  /** The screen's refresh (ms), read from the gaps between requestAnimationFrame calls. */
  refresh = 1000 / 60;
  /** Drawn on every this many refreshes (1: every one). */
  every = 1;
  private readonly forced: number | null;
  private lastRaf = 0;
  private lastDraw = 0;
  private readonly gaps: number[] = [];
  private readonly drawnU: number[] = [];
  private probeLeft = 0;
  private pacedAt = 0;

  constructor(param: string | null = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('pace')) {
    const n = Number(param);
    this.forced = param === null || !Number.isFinite(n) ? null : Math.max(0, Math.min(4, Math.round(n)));
    if (this.forced) this.every = this.forced;
  }

  /** Off (?pace=0): every frame drawn as it comes, as before. */
  get off() {
    return this.forced === 0;
  }

  /** Every requestAnimationFrame. False: skip this one, it's between the paced frames. */
  raf(now: number): boolean {
    if (this.lastRaf) this.gap(now - this.lastRaf);
    this.lastRaf = now;
    if (this.off || this.every <= 1 || !this.lastDraw) return true;
    // (a little early is fine: the call for the refresh we want comes a hair before it)
    return now - this.lastDraw >= this.every * this.refresh - this.refresh * 0.35;
  }

  /** A frame was drawn: `ms` since the last drawn frame; `floor`, the quality's as low as it goes. */
  drawn(ms: number, floor: boolean, now: number) {
    this.lastDraw = now;
    if (this.off || this.forced) return;
    // (a hitch, a tab coming back: not the frame's steady cost)
    if (ms > 150) return;
    this.drawnU.push(ms / this.refresh);
    if (this.drawnU.length > WINDOW) this.drawnU.shift();
    if (this.probeLeft > 0 && --this.probeLeft > 0) return;
    if (this.drawnU.length < WINDOW) return;
    const s = [...this.drawnU].sort((a, b) => a - b);
    // (the slow end of the frames, a little in from the slowest: what the machine reliably manages)
    const p80 = s[Math.floor(s.length * 0.8)];
    const want = floor ? Math.max(1, Math.min(4, Math.ceil(p80 - 0.15))) : 1;
    if (want !== this.every) {
      this.every = want;
      this.drawnU.length = 0;
      if (want > 1) this.pacedAt = now;
      return;
    }
    // (paced a while: let go for a moment and read the frames again)
    if (this.every > 1 && now - this.pacedAt > PROBE_S * 1000) {
      this.every = 1;
      this.probeLeft = PROBE_FRAMES;
      this.drawnU.length = 0;
      this.pacedAt = now;
    }
  }

  /** The frame's time for the game (ms): whole refreshes when it's near them, as it is. */
  dt(ms: number): number {
    if (this.off) return ms;
    const u = Math.round(ms / this.refresh);
    return u >= 1 && Math.abs(ms - u * this.refresh) < this.refresh * 0.25 ? u * this.refresh : ms;
  }

  /** The screen's refresh from the shortest steady gaps between calls, snapped to a usual rate. */
  private gap(ms: number) {
    if (ms < 3 || ms > 120) return;
    this.gaps.push(ms);
    if (this.gaps.length > 240) this.gaps.shift();
    if (this.gaps.length < 30 || this.gaps.length % 30) return;
    const s = [...this.gaps].sort((a, b) => a - b);
    const low = s[Math.floor(s.length * 0.1)];
    const rate = RATES.reduce((b, r) => (Math.abs(1000 / r - low) < Math.abs(1000 / b - low) ? r : b), 60);
    if (Math.abs(1000 / rate - low) < (1000 / rate) * 0.12) this.refresh = 1000 / rate;
  }

  /** For the checks. */
  info() {
    return { refresh: +this.refresh.toFixed(2), every: this.every, forced: this.forced, probing: this.probeLeft > 0 };
  }
}
