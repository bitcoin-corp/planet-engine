/**
 * WHERE A FRAME'S TIME GOES. A stopwatch over the engine's own parts: `lap(name)` adds the time since the last mark to
 * that part's total for this frame; `frame(ms)` closes the frame (its wall time, rAF to rAF) and keeps the last few
 * seconds of every part, so a perf check or a ?perf=1 panel can read medians and the 95th percentile. Off (the default)
 * it costs a branch a call.
 *
 *   p.mark();  stepTraffic();  p.lap('traffic');  stepModules();  p.lap('modules');  ...  p.frame(wallMs)
 */
const KEEP = 600;

class Ring {
  readonly v = new Float32Array(KEEP);
  n = 0;
  i = 0;
  push(x: number) {
    this.v[this.i] = x;
    this.i = (this.i + 1) % KEEP;
    if (this.n < KEEP) this.n++;
  }
  sorted() {
    return Array.from(this.v.subarray(0, this.n)).sort((a, b) => a - b);
  }
}

const q = (s: number[], k: number) => (s.length ? s[Math.min(s.length - 1, Math.floor(k * s.length))] : 0);
const r2 = (x: number) => Math.round(x * 100) / 100;

export class Perf {
  on: boolean;
  private t = 0;
  private readonly now = new Map<string, number>();
  private readonly hist = new Map<string, Ring>();
  private readonly wall = new Ring();
  private readonly cpu = new Ring();
  private frameStart = 0;

  constructor(on: boolean) {
    this.on = on;
  }

  /** Start timing from here. */
  mark() {
    if (this.on) this.t = performance.now();
  }

  /** The time since the last mark (or lap) goes to `name`; the clock starts again from now. */
  lap(name: string) {
    if (!this.on) return;
    const n = performance.now();
    this.now.set(name, (this.now.get(name) ?? 0) + n - this.t);
    this.t = n;
  }

  /** `ms` to `name` without moving the clock (a part timed inside another's lap: it's counted in both). */
  add(name: string, ms: number) {
    if (this.on) this.now.set(name, (this.now.get(name) ?? 0) + ms);
  }

  /** A count for this frame (a pass's draw calls): the last frame's is reported. */
  count(name: string, n: number) {
    if (this.on) this.counts.set(name, (this.counts.get(name) ?? 0) + n);
  }
  private readonly counts = new Map<string, number>();
  private lastCounts: Record<string, number> = {};

  /** A per-frame number that isn't ms (the fixed steps the frame ran): its average and p95 over the frames kept. */
  tally(name: string, n: number) {
    if (!this.on) return;
    let h = this.tallies.get(name);
    if (!h) this.tallies.set(name, (h = new Ring()));
    h.push(n);
  }
  private readonly tallies = new Map<string, Ring>();

  /** The frame's CPU work begins (the rAF callback's top). */
  begin() {
    if (!this.on) return;
    this.frameStart = performance.now();
    this.t = this.frameStart;
  }

  /** The frame's done: `wallMs` is rAF to rAF (the GPU's share included, as the player sees it). */
  frame(wallMs: number) {
    if (!this.on) return;
    const cpu = performance.now() - this.frameStart;
    // (the frame straight after a reset: its start was before the reset, and it holds whatever ran between, the perf
    // check's own calls into the page: not a frame of the game's)
    if (this.skipOne) {
      this.skipOne = false;
      this.skipped = r2(cpu);
      for (const k of this.now.keys()) this.now.set(k, 0);
      this.counts.clear();
      return;
    }
    this.cpu.push(cpu);
    if (wallMs > 0 && wallMs < 1000) this.wall.push(wallMs);
    // (the slowest frame's CPU, part by part: where a hitch went)
    if (cpu > this.worst.cpu) {
      const parts: Record<string, number> = {};
      let named = 0;
      for (const [k, v] of this.now) {
        named += v;
        if (v >= 0.5) parts[k] = r2(v);
      }
      // (what no part of the frame's own accounts for: the page's other work between two frames, a model's parse, a GC)
      if (cpu - named >= 0.5) parts['(between frames)'] = r2(cpu - named);
      this.worst = { cpu: r2(cpu), parts };
    }
    if (this.counts.size) {
      this.lastCounts = Object.fromEntries(this.counts);
      this.counts.clear();
    }
    for (const [k, v] of this.now) {
      let h = this.hist.get(k);
      if (!h) this.hist.set(k, (h = new Ring()));
      h.push(v);
      this.now.set(k, 0);
    }
  }

  private worst: { cpu: number; parts: Record<string, number> } = { cpu: 0, parts: {} };

  private skipOne = false;
  /** The frame left out after the last reset: how long it ran (ms). */
  private skipped = 0;

  reset() {
    this.skipOne = true;
    this.worst = { cpu: 0, parts: {} };
    this.hist.clear();
    this.tallies.clear();
    this.now.clear();
    this.wall.n = this.wall.i = 0;
    this.cpu.n = this.cpu.i = 0;
  }

  /** Medians and 95th percentiles (ms) over the frames kept (up to 600). */
  report() {
    const w = this.wall.sorted();
    const c = this.cpu.sorted();
    const parts: Record<string, { avg: number; p95: number; max: number }> = {};
    for (const [k, h] of this.hist) {
      const s = h.sorted();
      // (max: a part's single dearest frame, what a hitch was made of)
      parts[k] = { avg: r2(s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)), p95: r2(q(s, 0.95)), max: r2(s[s.length - 1] ?? 0) };
    }
    const tallies: Record<string, { avg: number; p95: number }> = {};
    for (const [k, h] of this.tallies) {
      const s = h.sorted();
      tallies[k] = { avg: r2(s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)), p95: r2(q(s, 0.95)) };
    }
    return {
      frames: w.length,
      tallies,
      ms: { median: r2(q(w, 0.5)), p95: r2(q(w, 0.95)), worst: r2(w[w.length - 1] ?? 0) },
      cpu: { median: r2(q(c, 0.5)), p95: r2(q(c, 0.95)) },
      passCalls: this.lastCounts,
      worstFrame: this.worst,
      skippedAfterReset: this.skipped,
      parts: Object.fromEntries(Object.entries(parts).sort((a, b) => b[1].avg - a[1].avg)),
    };
  }
}

