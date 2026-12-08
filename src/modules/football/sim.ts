/**
 * FOOTBALL: the engine's worked example of a game module's simulation (src/modules/football/module.ts draws it and plugs
 * it into a city). Pure: no three.js and no DOM, so a renderer, a HUD and a headless test can all read the same numbers.
 *
 *   kickabout   walk onto the pitch: the ball's there. Run into it to dribble (it rolls off your feet, bounces off the
 *               fence), K held and let go to kick: a tap is a pass to whoever you're facing, held longer it's a shot,
 *               aimed at the goal's frame when you're facing it (the longer, the harder and the higher)
 *   five-a-side E on the pitch: HOME (you and four team-mates) against AWAY (five more). Three minutes or first to three;
 *               a kickoff after each goal. K away from the ball calls for it
 *   result      a FcSettled (win, draw or loss, the score, your goals): what a city does with it is up to the city
 *
 * THE AI is a port of kickoff by Michael Herzog (github.com/Mugen87/kickoff), after Mat Buckland's "Simple Soccer": the
 * pitch's 6 x 3 regions and each side's defending and attacking shapes, the team states (ATTACKING, DEFENDING, PREPARE
 * FOR KICKOFF), the field players' (CHASE BALL, DRIBBLE, KICK BALL, RECEIVE BALL, RETURN HOME, SUPPORT ATTACKER, WAIT)
 * and the keeper's (RETURN HOME, TEND GOAL, INTERCEPT BALL, PUT BALL BACK IN PLAY), the messages between them, the
 * support-spot calculator, the safe-pass test, the tangent-point passes and the shot search. Its steering (Yuka's seek,
 * arrive, pursuit) is written out here, small. The numbers are retuned for a 30 x 18 m cage and the city's runners; the
 * human in the side, the ball's bounce and the fence are ours. kickoff's licence:
 *
 *   MIT License
 *
 *   Copyright (c) 2020 Michael Herzog
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all
 *   copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *   SOFTWARE.
 *
 * The defenders' steal on your dribble (STEAL_* and FcMatch.stolen) is ported from OpenPitchbox
 * (github.com/iampopovich/OpenPitchbox, src/core/match_sim.gd and src/core/consts.gd). Its licence: the MIT License
 * above, word for word, with this copyright line:
 *
 *   Copyright (c) 2026 Alex Popov (iampopovich) and OpenPitchbox contributors
 *
 * Changes from the source game: its economy, team names and league were taken out, and the pitch constants that came
 * from its world are defined here.
 *
 * Coordinates here are the pitch's own: x along it (your side defends -x, attacks +x), z across, y up. The numbers are in
 * PITCH UNITS, PITCH_UNIT metres each (a figure about 2.25 units tall): the module scales them into the city's metres.
 * Nothing staked. Your record's kept in this browser (localStorage `planet_football`, every read and write in a
 * try/catch).
 */

/** Metres in one pitch unit (the source game drew a 1.85 m figure 2.25 units tall). */
export const PITCH_UNIT = 1 / 1.216;
/** The cage: half its length and width, and how deep the goals go back. */
const CAGE = { hl: 18.25, hw: 10.95 } as const;
const CAGE_GOAL_D = 1.3;
/** A bigger seven-a-side pitch: half its length and width, its goals' half width. */
const BIG = { hl: 36, hw: 22, gw: 2.22 } as const;

/** A penalty shootout decided (five each, then sudden death): who's won it, or null while it's still open. */
export function pensDecided(us: boolean[], them: boolean[]): 'us' | 'them' | null {
  const a = us.filter(Boolean).length;
  const b = them.filter(Boolean).length;
  const nu = us.length;
  const nt = them.length;
  if (nu <= 5 && nt <= 5) {
    if (a > b + (5 - nt)) return 'us';
    if (b > a + (5 - nu)) return 'them';
    if (nu < 5 || nt < 5) return null;
  }
  if (nu !== nt) return null;
  return a > b ? 'us' : b > a ? 'them' : null;
}

// ── The cage (pitch units) ──────────────────────────────────────────────────────────────────────────────────────────
/** Half the pitch's length and width (the fence is on the lines: the ball's always in play). */
export const HL = CAGE.hl;
export const HW = CAGE.hw;
/** The goals: half the mouth's width (3 m), its height (2 m), its depth back into the fence. */
export const GW = 1.83;
export const GH = 2.43;
export const GD = CAGE_GOAL_D;
/** The fence's height, and the net over the top of the cage. */
export const FENCE_H = 4.86;
export const ROOF = 6.2;
/** The ball's radius: 0.30 m across (a size 5 is 0.22 m, drawn a size up so it
 *  reads at play distance, as the bikes are; it was 0.28 m). */
export const BALL_R = 0.183;

/**
 * A pitch the game's played on (pitch coords, world units): its half length and width (the ball's walls: the cage's
 * fence, the stadium's boards, both on the lines), its goals' half width, and the players a side (five in the cage,
 * seven on the stadium's big pitch). The sim's on one pitch at a time (a match sets it: FcMatch's `pitch`).
 */
export type FcPitch = { hl: number; hw: number; gw: number; n: 5 | 7; /** A small pitch's own name (its board's line: 'THE SANDPIT · FIVE-A-SIDE'). */ name?: string };
export const CAGE_PITCH: FcPitch = { hl: HL, hw: HW, gw: GW, n: 5 };
/** A big pitch: about 59 x 36 m, seven-a-side's goals (3.66 m). */
export const STADIUM_PITCH: FcPitch = { hl: BIG.hl, hw: BIG.hw, gw: BIG.gw, n: 7, name: 'THE BIG PITCH' };

// ── The ball ────────────────────────────────────────────────────────────────────────────────────────────────────────
const GRAVITY = 11.9;
/** A rolling ball slows by this (units/s each second): a pass of PASS runs about PASS^2 / 2 DECEL. */
const DECEL = 4.2;
const BOUNCE = 0.45;
const FENCE_GIVE = 0.55;
const NET_GIVE = 0.15;

// ── The AI's numbers (kickoff's CONFIG, retuned for the cage) ───────────────────────────────────────────────────────
const C = {
  KEEPER_IN_TARGET_RANGE: 1.15,
  KEEPER_INTERCEPT_RANGE: 7.5,
  KEEPER_MIN_PASS_DISTANCE: 4,
  KEEPER_TENDING_DISTANCE: 2.2,
  /** A hard shot (faster than DIVE_SPEED) going by inside DIVE_RANGE of the keeper (and out of his catching range): he
   *  gets a hand to it this often, and it's parried back into play (ours: kickoff's keeper only caught). */
  DIVE_RANGE: 1.9,
  DIVE_SPEED: 9,
  DIVE_CHANCE: 0.8,
  CHANCE_OF_USING_ARRIVE_TYPE_RECEIVE: 0.5,
  /** A speculative shot (kickoff's pot shot, 0.005 a kick there): this likely, from inside POT_RANGE of the goal's
   *  middle, with no clear shot on. Raised (1 shot in 13 s read as passive) so the box sees shots. */
  CHANCE_ATTEMPT_POT_SHOT: 0.3,
  POT_RANGE: 13,
  /** How much of a keeper's reach counts when a shot is tested for safety (kickoff's test gives him an outfield player's):
   *  a little less, so a striker in range with half a sight of goal has a go; the keeper's dive is the answer to it. */
  KEEPER_REACH: 0.9,
  COMFORT_ZONE: 4.5,
  IN_TARGET_RANGE: 0.6,
  KICK_FREQUENCY: 2.4,
  KICKING_RANGE: 1.0,
  DRIBBLE_AND_TURN: 4.2,
  DRIBBLE: 6.6,
  PASS: 15,
  SHOOT: 24,
  MIN_PASS_DISTANCE: 7,
  STRIKE_ATTEMPTS: 5,
  RECEIVING_RANGE: 2,
  PASS_INTERCEPT_SCALE: 0.3,
  PASS_REQUEST_SUCCESS: 0.1,
  PASS_THREAT_RADIUS: 5.5,
  /** How much of an opponent's top speed counts when a pass is tested for safety (kickoff's ball outran its players
   *  seven to one; ours by two, so the test would find no pass safe without this). */
  REACH: 0.55,
  /** No shot from further out than this (the cage is small; kickoff's shot search is unlimited). */
  SHOT_RANGE: 22,
  SLICE_X: 12,
  SLICE_Y: 5,
  SCORE_CAN_PASS: 2,
  SCORE_CAN_SCORE: 1,
  SCORE_DISTANCE: 2,
  OPT_DISTANCE: 9,
  SUPPORT_UPDATE: 1,
  /** The shape moves with the ball (ours, on kickoff's fixed regions): this often the targets are set again. Attacking,
   *  the attackers run RUN_AHEAD in front of the ball (never closer than RUN_MAX to the goal line), the defenders step up
   *  behind it; defending, the block steps up and back with the ball and the next nearest PRESSes, PRESS_GAP goal side. */
  SHAPE_UPDATE: 0.4,
  RUN_AHEAD: 4.5,
  RUN_MAX: 4,
  PRESS_GAP: 2.2,
  SPEED: 6.6,
  SPEED_WITH_BALL: 5.6,
  KEEPER_SPEED: 6.2,
  FORCE: 30,
  RADIUS: 0.45,
} as const;

/** The human's own touch: the reach of a kick, and how the ball comes off a run into it. */
const MY_KICK_R = 1.45;
const MY_TOUCH_R = 0.8;
const CHARGE_T = 0.9;
const PASS_CHARGE = 0.4;
/**
 * THE DRIBBLE: a ball within CARRY_TAKE of your
 * feet, not coming at you faster than CARRY_REL, is yours: it's kept a touch in front of you the way you face, a small
 * touch on it every CARRY_BEAT (and the lads can nick it between touches: their chase waits on your last touch), round
 * with you when you turn. SHIFT: knocked further on, every SPRINT_BEAT, easier to lose. Further than CARRY_LOSE, gone.
 */
const CARRY_TAKE = 1.05;
const CARRY_LOSE = 1.9;
const CARRY_REL = 11;
const CARRY_BEAT = 0.42;
const SPRINT_BEAT = 0.6;
/** YOUR TACKLE: K with their man on the ball within TACKLE_R (and out of your kick's reach): a lunge, the likelier the
 *  closer; won, the ball's at your feet and he's off his stride a moment; missed, you can't go again for TACKLE_WAIT. */
const TACKLE_R = 2.8;
/** Defending, the nearest one goal side of the ball within this steps in to close the man on it down (FcTeam.engager). */
const ENGAGE_R = 7.5;
const TACKLE_WAIT = 0.7;
const STUN_T = 0.9;
/**
 * THEIR STEAL ON YOUR DRIBBLE. Ported from OpenPitchbox (MIT; Copyright (c) 2026 Alex Popov (iampopovich) and
 * OpenPitchbox contributors; github.com/iampopovich/OpenPitchbox, src/core/match_sim.gd _steals and src/core/consts.gd):
 * any of theirs with a foot within STEAL_DIST of the ball you're carrying wins it at STEAL_RATE a second (a chance
 * each frame, 1 - e^(-rate dt)), never in the STEAL_GUARD after you've taken it; then he's clear of you a moment.
 */
const STEAL_DIST = 0.95;
const STEAL_RATE = 2.4 * 0.85;
const STEAL_GUARD = 0.35;

// ── The match ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const MATCH_T = 180;
export const FIRST_TO = 3;
const GOAL_PAUSE = 2.6;
const PREP_MAX = 6;

export const TEAMS = {
  home: { name: 'HOME', color: '#9b5cff', kit: '#7c3cff' },
  away: { name: 'AWAY', color: '#ffd23f', kit: '#f2c200' },
} as const;
export type Side = keyof typeof TEAMS;
/** Who you're playing, if not AWAY: a club of its own (its name and colour). */
export type FcAway = { name: string; color: string };
/** Your side, if not HOME: its name and colour. */
export type FcHome = { name: string; color: string };
/** A match's options: a dry run (nothing kept), who's in the other half, your side, the pitch, where it's played. */
export type FcOpts = {
  dry?: boolean;
  away?: FcAway;
  home?: FcHome;
  pitch?: FcPitch;
  where?: string;
  /** A cup tie: level at full time, penalties. */
  cup?: boolean;
  /** What the match is for, over the score ('THE LEAGUE · ROUND 2 OF 3'). */
  comp?: string;
  /** Counted (not walked off, not a dry run): the city's own reaction to the result (a league table, a prize). */
  onSettled?: (s: FcSettled, m: FcMatch) => void;
};

type Book = { v: 1; played: number; wins: number; draws: number; goals: number; steps: string[] };
const KEY = 'planet_football';
const freshBook = (): Book => ({ v: 1, played: 0, wins: 0, draws: 0, goals: 0, steps: [] });
let book: Book | null = null;
function loadBook(): Book {
  if (book) return book;
  let b = freshBook();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Book | null;
    if (v && v.v === 1) b = { ...freshBook(), ...v, steps: Array.isArray(v.steps) ? v.steps : [] };
  } catch {
    // (no storage) a fresh book this visit
  }
  book = b;
  return b;
}
function saveBook() {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
  } catch {
    // kept for this visit only
  }
}
/** Your record on the pitch. */
export function fcBook(): Readonly<Book> {
  return loadBook();
}
/** (tests) a fresh record. */
export function resetFcBook() {
  book = freshBook();
  saveBook();
}

// ── The pitch's regions (kickoff's Pitch: 6 across its length, 3 across its width; id = col * 3 + row) ──────────────
const COLS = 6;
const ROWS = 3;
type Region = { x: number; z: number; w: number; d: number };
const REGIONS: Region[] = [];
/** The pitch the sim's on now (a match sets it: FcMatch's `pitch`), its half length and width, its goals' half width. */
/** The AI's distances that go with the pitch: the cage's in C; the stadium's longer pitch (seven-a-side) has its own,
 *  so the lads get forward and have a go from a sensible range (fcSimRate on STADIUM_PITCH: its shots a minute). */
type FcReach = { RUN_AHEAD: number; SHOT_RANGE: number; POT_RANGE: number; OPT_DISTANCE: number; MIN_PASS_DISTANCE: number; DRIBBLE: number; POT: number };
const REACH_5: FcReach = { RUN_AHEAD: C.RUN_AHEAD, SHOT_RANGE: C.SHOT_RANGE, POT_RANGE: C.POT_RANGE, OPT_DISTANCE: C.OPT_DISTANCE, MIN_PASS_DISTANCE: C.MIN_PASS_DISTANCE, DRIBBLE: C.DRIBBLE, POT: C.CHANCE_ATTEMPT_POT_SHOT };
// (tuned on fcSimRate over six minutes, four runs: the cage's numbers on the big pitch gave 1.8 shots a
// minute; these about 4.5, near the cage's 5.9, with a shot from 20 m on as it would be in a real seven-a-side)
const REACH_7: FcReach = { RUN_AHEAD: 7, SHOT_RANGE: 28, POT_RANGE: 26, OPT_DISTANCE: 11, MIN_PASS_DISTANCE: 8, DRIBBLE: 7.6, POT: 0.6 };
let R: FcReach = REACH_5;
let pitch: FcPitch = CAGE_PITCH;
let PL: number = HL;
let PW: number = HW;
let PG: number = GW;
function setPitch(p: FcPitch) {
  if (p === pitch && REGIONS.length) return;
  pitch = p;
  R = p.n === 7 ? REACH_7 : REACH_5;
  PL = p.hl;
  PW = p.hw;
  PG = p.gw;
  REGIONS.length = 0;
  for (let col = 0; col < COLS; col++) {
    for (let row = 0; row < ROWS; row++) {
      const w = (2 * PL) / COLS;
      const d = (2 * PW) / ROWS;
      REGIONS.push({ x: -PL + col * w + w / 2, z: -PW + row * d + d / 2, w, d });
    }
  }
}
setPitch(CAGE_PITCH);
/** In a region; `half`: well inside it (kickoff's isInside with its half-size margin), as a field player's home is. */
function inRegion(r: Region, x: number, z: number, half: boolean) {
  const mx = half ? r.w * 0.25 : 0;
  const mz = half ? r.d * 0.25 : 0;
  return x > r.x - r.w / 2 + mx && x < r.x + r.w / 2 - mx && z > r.z - r.d / 2 + mz && z < r.z + r.d / 2 - mz;
}
/** Each side's shape, [keeper, attacker, attacker, defender, defender] (kickoff: blue is ours, at -x; red theirs). A
 *  seven-a-side (the stadium's) is [keeper, three attackers, three at the back]: the attackers across the middle when
 *  defending and across the far half when attacking, the back three stepping up behind them (theirs the mirror). Yours
 *  (k = 1) has the middle, so at a kickoff, you on the spot, nobody's stood between you and the camera behind you. */
const SHAPES: Record<5 | 7, Record<Side, { def: number[]; att: number[] }>> = {
  5: {
    home: { def: [1, 6, 8, 3, 5], att: [1, 12, 14, 4, 8] },
    away: { def: [16, 9, 11, 12, 14], att: [16, 3, 5, 10, 11] },
  },
  7: {
    home: { def: [1, 7, 6, 8, 3, 4, 5], att: [1, 13, 12, 14, 4, 6, 8] },
    away: { def: [16, 9, 10, 11, 12, 13, 14], att: [16, 3, 4, 5, 13, 9, 11] },
  },
};
const shapeOf = (side: Side) => SHAPES[pitch.n][side];
/** Each shirt's job in a side of five or seven (yours: the first attacker, k = 1). */
const ROLES: Record<5 | 7, Role[]> = {
  5: ['keeper', 'attacker', 'attacker', 'defender', 'defender'],
  7: ['keeper', 'attacker', 'attacker', 'attacker', 'defender', 'defender', 'defender'],
};

const d2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) ** 2 + (az - bz) ** 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** How long a ball struck at `speed` takes to roll from a to b (kickoff's Ball.timeToCoverDistance); -1: it stops short. */
export function timeToCover(ax: number, az: number, bx: number, bz: number, speed: number): number {
  const s = Math.sqrt(d2(ax, az, bx, bz));
  const term = speed * speed - 2 * DECEL * s;
  if (term <= 0) return -1;
  return (speed - Math.sqrt(term)) / DECEL;
}

export class FcBall {
  x = 0;
  y = BALL_R;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** In a keeper's hands. */
  held: FcPlayer | null = null;
  /** Who touched it last (the goal's scorer). */
  last: FcPlayer | null = null;
  /** It went over a line into a goal this step: +1 the far end (ours to score in), -1 our own. */
  scored = 0;
  /** It hit the fence this step (a rattle). */
  rattle = 0;
  speed() {
    return Math.hypot(this.vx, this.vz);
  }
  grounded() {
    return this.y <= BALL_R + 0.05 && Math.abs(this.vy) < 0.5;
  }
  kick(dx: number, dz: number, speed: number, lift = 0, by: FcPlayer | null = null) {
    const l = Math.hypot(dx, dz) || 1;
    this.vx = (dx / l) * speed;
    this.vz = (dz / l) * speed;
    this.vy = lift;
    this.held = null;
    if (by) this.last = by;
  }
  placeAt(x: number, z: number) {
    this.x = x;
    this.z = z;
    this.y = BALL_R;
    this.vx = this.vy = this.vz = 0;
    this.held = null;
  }
  trap(by: FcPlayer) {
    this.held = by;
    this.last = by;
    this.vx = this.vy = this.vz = 0;
  }
  step(dt: number) {
    this.scored = 0;
    this.rattle = 0;
    const h = this.held;
    if (h) {
      this.x = h.x + Math.cos(h.heading) * 0.5;
      this.z = h.z + Math.sin(h.heading) * 0.5;
      this.y = 1.25;
      return;
    }
    const sp = Math.hypot(this.vx, this.vy, this.vz);
    const n = Math.min(6, Math.max(1, Math.ceil((sp * dt) / 0.2)));
    const s = dt / n;
    for (let k = 0; k < n; k++) this.sub(s);
  }
  private sub(s: number) {
    const air = this.y > BALL_R + 0.01 || this.vy > 0;
    if (air) {
      this.vy -= GRAVITY * s;
      const drag = 1 - 0.04 * s;
      this.vx *= drag;
      this.vz *= drag;
    } else {
      const v = Math.hypot(this.vx, this.vz);
      if (v > 0) {
        const k = Math.max(0, v - DECEL * s) / v;
        this.vx *= k;
        this.vz *= k;
      }
    }
    const was = Math.abs(this.x) > PL;
    this.x += this.vx * s;
    this.y += this.vy * s;
    this.z += this.vz * s;
    // The ground: a bounce, then it rolls
    if (this.y < BALL_R) {
      this.y = BALL_R;
      if (this.vy < -1.6) {
        this.vy = -this.vy * BOUNCE;
        this.vx *= 0.88;
        this.vz *= 0.88;
      } else this.vy = 0;
    }
    // The net over the cage
    if (this.y > ROOF - BALL_R) {
      this.y = ROOF - BALL_R;
      this.vy = -Math.abs(this.vy) * 0.3;
      this.rattle = Math.max(this.rattle, 1);
    }
    // In a goal (over its line): the net round it, and it stays in
    const inGoal = Math.abs(this.x) > PL;
    if (inGoal) {
      const sx = Math.sign(this.x);
      if (!was && Math.abs(this.z) > PG - BALL_R) {
        // (it met the post or the fence beside the goal, not the mouth: back out)
        this.x = sx * (PL - BALL_R);
        this.vx = -this.vx * FENCE_GIVE;
        this.rattle = Math.max(this.rattle, Math.abs(this.vx));
      } else if (!was && this.y > GH - BALL_R) {
        // (over the bar: the fence above the goal)
        this.x = sx * (PL - BALL_R);
        this.vx = -this.vx * FENCE_GIVE;
        this.rattle = Math.max(this.rattle, Math.abs(this.vx));
      } else {
        if (Math.abs(this.z) > PG - BALL_R) {
          this.z = Math.sign(this.z) * (PG - BALL_R);
          this.vz = -this.vz * NET_GIVE;
        }
        if (Math.abs(this.x) > PL + GD - BALL_R) {
          this.x = sx * (PL + GD - BALL_R);
          this.vx = -this.vx * NET_GIVE;
          this.vz *= 0.5;
        }
        if (this.y > GH - BALL_R) {
          this.y = GH - BALL_R;
          this.vy = -Math.abs(this.vy) * NET_GIVE;
        }
        if (Math.abs(this.x) > PL + BALL_R) this.scored = sx;
      }
    } else if (Math.abs(this.x) > PL - BALL_R && !(Math.abs(this.z) < PG - BALL_R && this.y < GH - BALL_R)) {
      // The end fence (beside the goal, or over it)
      this.x = Math.sign(this.x) * (PL - BALL_R);
      this.vx = -this.vx * FENCE_GIVE;
      this.rattle = Math.max(this.rattle, Math.abs(this.vx));
    }
    // The side fences
    if (Math.abs(this.z) > PW - BALL_R) {
      this.z = Math.sign(this.z) * (PW - BALL_R);
      this.vz = -this.vz * FENCE_GIVE;
      this.rattle = Math.max(this.rattle, Math.abs(this.vz));
    }
  }
}

type FieldState = 'chase' | 'dribble' | 'kick' | 'receive' | 'home' | 'support' | 'wait';
type KeeperState = 'home' | 'tend' | 'intercept' | 'putback';
export type Role = 'keeper' | 'attacker' | 'defender';

export class FcPlayer {
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  heading = 0;
  maxSpeed: number = C.SPEED;
  state: FieldState | KeeperState = 'wait';
  /** Where it's steering (arrive), or chasing (seek), or the ball (pursuit). */
  tx = 0;
  tz = 0;
  seek = false;
  arrive = false;
  pursue = false;
  region: number;
  readonly defaultRegion: number;
  /** When it can kick again (kickoff's kick regulator). */
  nextKick = 0;
  /** Tackled: off his stride till then (your tackle, FcMatch.tackle). */
  stunUntil = 0;
  /** A kick this step (the world plays the kick on the body). */
  kicked = false;
  accuracy = 0.97;
  /** The keeper with the ball: when it caught it. */
  heldAt = 0;
  /** The keeper: no catching before this. His roll out starts at his feet, and without it he caught it again the next
   *  frame, over and over: the match sat in his hands (6 passes and 1 shot in 13 s). */
  catchAfter = 0;
  constructor(
    readonly team: FcTeam,
    readonly k: number,
    readonly role: Role,
    readonly id: string,
    readonly name: string,
    readonly human = false,
  ) {
    this.region = this.defaultRegion = shapeOf(team.side).def[k];
    const r = REGIONS[this.region];
    this.x = r.x;
    this.z = r.z;
    this.heading = team.side === 'home' ? 0 : Math.PI;
    if (role === 'keeper') this.state = 'tend';
  }
  get ball() {
    return this.team.match.ball;
  }
  home(): Region {
    return REGIONS[this.region];
  }
  inHome() {
    return inRegion(this.home(), this.x, this.z, this.role !== 'keeper');
  }
  atTarget() {
    return d2(this.x, this.z, this.tx, this.tz) < C.IN_TARGET_RANGE ** 2;
  }
  ballIn(r: number) {
    const b = this.ball;
    return !b.held && b.y < 1.6 && d2(this.x, this.z, b.x, b.z) < r * r;
  }
  kickingRange() {
    return this.ballIn(C.KICKING_RANGE);
  }
  receivingRange() {
    return this.ballIn(C.RECEIVING_RANGE);
  }
  closestInTeam() {
    return this.team.closest === this;
  }
  closestOnPitch() {
    if (!this.closestInTeam()) return false;
    const o = this.team.opp.closest;
    const b = this.ball;
    return !o || d2(this.x, this.z, b.x, b.z) < d2(o.x, o.z, b.x, b.z);
  }
  controlling() {
    return this.team.controlling === this;
  }
  toGoal(g: { x: number; z: number }) {
    return Math.sqrt(d2(this.x, this.z, g.x, g.z));
  }
  aheadOfAttacker() {
    const c = this.team.controlling;
    return !!c && this.toGoal(this.team.oppGoal) < c.toGoal(this.team.oppGoal);
  }
  inHotRegion() {
    return this.toGoal(this.team.oppGoal) < (2 * PL) / 3;
  }
  inFront(x: number, z: number) {
    return Math.cos(this.heading) * (x - this.x) + Math.sin(this.heading) * (z - this.z) >= 0;
  }
  threatened() {
    for (const o of this.team.opp.players) {
      if (this.inFront(o.x, o.z) && d2(this.x, this.z, o.x, o.z) < C.COMFORT_ZONE ** 2) return true;
    }
    return false;
  }
  /** A kick's target knocked off a little (kickoff's addNoise: the less accurate, the wider). */
  noise(t: { x: number; z: number }) {
    const a = (Math.PI - Math.PI * this.accuracy) * rand(-1, 1);
    const dx = t.x - this.x;
    const dz = t.z - this.z;
    t.x = this.x + dx * Math.cos(a) - dz * Math.sin(a);
    t.z = this.z + dx * Math.sin(a) + dz * Math.cos(a);
    return t;
  }
  readyToKick() {
    const t = this.team.match.t;
    if (t < this.nextKick) return false;
    this.nextKick = t + 1 / C.KICK_FREQUENCY;
    return true;
  }
  setDefaultRegion() {
    this.region = this.defaultRegion;
  }
  /** Keeper: the point on the goal line the ball's in line with (kickoff's getRearInterposeTarget). */
  rearTarget() {
    return { x: this.team.homeGoal.x, z: this.ball.z * (PG * 2) / (PW * 2) };
  }
  rotateTo(x: number, z: number, dt: number) {
    const want = Math.atan2(z - this.z, x - this.x);
    let d = want - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const m = 9 * dt;
    this.heading += clamp(d, -m, m);
  }
}

export class FcTeam {
  players: FcPlayer[] = [];
  goals = 0;
  state: 'attacking' | 'defending' | 'prepare' = 'defending';
  controlling: FcPlayer | null = null;
  supporting: FcPlayer | null = null;
  receiving: FcPlayer | null = null;
  closest: FcPlayer | null = null;
  /** Defending: the one goal side of the ball and near it who steps in to close the man on it down, as well as the chaser
   *  (ours: with kickoff's one chaser the back line stood and watched you run through to the keeper). */
  engager: FcPlayer | null = null;
  /** You called for it (K away from the ball): whoever has it next looks for you first, till `wantsUntil`. */
  wants: FcPlayer | null = null;
  wantsUntil = 0;
  opp!: FcTeam;
  readonly homeGoal: { x: number; z: number };
  readonly oppGoal: { x: number; z: number };
  /** The support spots (kickoff's SupportSpotCalculator) and the best of them. */
  private spots: { x: number; z: number; score: number }[] = [];
  private best: { x: number; z: number; score: number } | null = null;
  private spotAt = -1;
  private shapeAt = -1;
  constructor(
    readonly match: FcMatch,
    readonly side: Side,
  ) {
    const s = side === 'home' ? -1 : 1;
    this.homeGoal = { x: s * PL, z: 0 };
    this.oppGoal = { x: -s * PL, z: 0 };
    const W = 2 * PL;
    const D = 2 * PW;
    const sx = (W * 0.8) / C.SLICE_X;
    const sz = (D * 0.8) / C.SLICE_Y;
    const top = PW - (D - D * 0.8) * 0.5 - sz * 0.5;
    const right = PL - (W - W * 0.8) * 0.5 - sx * 0.5;
    const left = -PL + (W - W * 0.8) * 0.5 + sx * 0.5;
    for (let x = 0; x < C.SLICE_X * 0.5 - 1; x++) {
      for (let y = 0; y < C.SLICE_Y; y++) this.spots.push({ x: side === 'home' ? right - x * sx : left + x * sx, z: top - y * sz, score: 0 });
    }
  }
  get ball() {
    return this.match.ball;
  }
  ai() {
    return this.players.filter((p) => !p.human);
  }
  inControl() {
    return this.controlling !== null;
  }
  setControl(p: FcPlayer) {
    this.controlling = p;
    this.opp.lostControl();
  }
  lostControl() {
    this.controlling = null;
    this.receiving = null;
    this.supporting = null;
  }
  update() {
    let best = Infinity;
    this.closest = null;
    const b = this.ball;
    for (const p of this.players) {
      const d = d2(p.x, p.z, b.x, b.z);
      if (d < best) {
        best = d;
        this.closest = p;
      }
    }
    this.engager = null;
    const on = this.opp.controlling;
    if (this.match.playing && !this.inControl() && on) {
      let near = ENGAGE_R * ENGAGE_R;
      const gx = this.homeGoal.x;
      for (const p of this.players) {
        if (p === this.closest || p.human || p.role === 'keeper') continue;
        // (goal side: between the ball and the goal he's minding)
        if (Math.abs(p.x - gx) > Math.abs(b.x - gx) + 0.5) continue;
        const d = d2(p.x, p.z, b.x, b.z);
        if (d < near) {
          near = d;
          this.engager = p;
        }
      }
    }
    if (this.state === 'attacking') {
      if (!this.inControl()) {
        this.lostControl();
        this.change('defending');
      } else this.bestSupport();
    } else if (this.state === 'defending') {
      if (this.inControl()) this.change('attacking');
    }
    if (this.match.playing && this.match.t - this.shapeAt > C.SHAPE_UPDATE) {
      this.shapeAt = this.match.t;
      this.moveUp();
    }
  }
  /**
   * The shape moved with the ball (C.SHAPE_UPDATE): the field players waiting or heading home get new spots. Attacking,
   * the attackers make their runs ahead of the ball and the defenders step up behind it; defending, the block steps with
   * the ball and the next nearest after the chaser presses, goal side of it. The state machine's untouched: only the
   * targets of WAIT and RETURN HOME move (they arrive there as before).
   */
  private moveUp() {
    const b = this.ball;
    const dir = this.side === 'home' ? 1 : -1;
    const prog = b.x * dir;
    const att = this.state === 'attacking';
    const free = (p: FcPlayer) => !p.human && p.role !== 'keeper' && p !== this.controlling && p !== this.supporting && p !== this.receiving && (p.state === 'wait' || p.state === 'home');
    let press: FcPlayer | null = null;
    if (!att && !this.match.keeperHas) {
      let best = Infinity;
      for (const p of this.players) {
        if (!free(p) || p === this.closest) continue;
        const d = d2(p.x, p.z, b.x, b.z);
        if (d < best) {
          best = d;
          press = p;
        }
      }
    }
    for (const p of this.players) {
      if (!free(p)) continue;
      if (p === press) {
        const gx = this.homeGoal.x - b.x;
        const gz = this.homeGoal.z - b.z;
        const l = Math.hypot(gx, gz) || 1;
        p.tx = clamp(b.x + (gx / l) * C.PRESS_GAP, -PL + 1, PL - 1);
        p.tz = clamp(b.z + (gz / l) * C.PRESS_GAP, -PW + 1, PW - 1);
        p.arrive = true;
        continue;
      }
      const r = p.home();
      const rx = r.x * dir;
      let x: number;
      if (att) x = p.role === 'attacker' ? Math.max(rx, prog + R.RUN_AHEAD) : Math.min(rx + clamp(prog * 0.45 + 1, 0, 5), prog - 1);
      else x = Math.min(rx + clamp(prog * 0.4, -3, 3), prog - 1.5);
      x = clamp(x, -PL + 2.5, PL - C.RUN_MAX);
      p.tx = x * dir;
      // (defending, the block squeezes across towards the ball, so the middle's not left open: ours)
      p.tz = att ? r.z : r.z * 0.55 + clamp(b.z, -PW * 0.6, PW * 0.6) * 0.45;
      p.arrive = true;
    }
  }
  change(s: FcTeam['state']) {
    this.state = s;
    if (s === 'prepare') {
      this.receiving = this.closest = this.controlling = this.supporting = null;
      this.returnHome(true);
      return;
    }
    this.setupPositions();
    this.updateTargets();
  }
  setupPositions() {
    const shape = this.state === 'defending' ? shapeOf(this.side).def : shapeOf(this.side).att;
    this.players.forEach((p, i) => (p.region = shape[i]));
  }
  updateTargets() {
    for (const p of this.players) {
      if (p.role === 'keeper' || p.human) continue;
      if (p.state === 'wait' || p.state === 'home') {
        const r = p.home();
        p.tx = r.x;
        p.tz = r.z;
      }
    }
  }
  allHome() {
    return this.ai().every((p) => p.inHome());
  }
  returnHome(withKeeper = false) {
    for (const p of this.players) if (withKeeper || p.role !== 'keeper') this.match.msgReturnHome(p);
  }
  /** A pass to `to` is safe from every opponent (kickoff's isPassSafeFromAllOpponents). */
  passSafe(sx: number, sz: number, tx: number, tz: number, receiver: FcPlayer | null, speed: number, shot = false) {
    const l = Math.sqrt(d2(sx, sz, tx, tz)) || 1;
    const fx = (tx - sx) / l;
    const fz = (tz - sz) / l;
    for (const o of this.opp.players) {
      // (the opponent in the pass's own frame: `along` it, `across` it)
      const ox = o.x - sx;
      const oz = o.z - sz;
      const along = ox * fx + oz * fz;
      const across = ox * fz - oz * fx;
      if (along < 0) continue;
      if (d2(sx, sz, tx, tz) < d2(sx, sz, o.x, o.z)) {
        if (receiver && d2(tx, tz, o.x, o.z) <= d2(tx, tz, receiver.x, receiver.z)) return false;
        continue;
      }
      const t = timeToCover(0, 0, along, 0, speed);
      const reach = (o.maxSpeed * C.REACH * t + BALL_R + C.RADIUS) * (shot && o.role === 'keeper' ? C.KEEPER_REACH : 1);
      if (reach >= Math.abs(across)) return false;
    }
    return true;
  }
  /** A clear shot from (x, z) at the far goal: its target in `out` (kickoff's canShoot). */
  canShoot(x: number, z: number, speed: number, out: { x: number; z: number }) {
    if (Math.sqrt(d2(x, z, this.oppGoal.x, this.oppGoal.z)) > R.SHOT_RANGE) return false;
    for (let i = 0; i < C.STRIKE_ATTEMPTS; i++) {
      out.x = this.oppGoal.x;
      out.z = rand(-PG + BALL_R * 2, PG - BALL_R * 2);
      if (timeToCover(x, z, out.x, out.z, speed) >= 0 && this.passSafe(x, z, out.x, out.z, null, speed, true)) return true;
    }
    return false;
  }
  /** The best pass to one receiver: at their feet or either side where they can get to it (kickoff's tangent points). */
  passTo(receiver: FcPlayer, speed: number, out: { x: number; z: number }) {
    const b = this.ball;
    const t = timeToCover(b.x, b.z, receiver.x, receiver.z, speed);
    if (t < 0) return false;
    const r = t * receiver.maxSpeed * C.PASS_INTERCEPT_SCALE;
    const cands: { x: number; z: number }[] = [{ x: receiver.x, z: receiver.z }];
    const px = b.x - receiver.x;
    const pz = b.z - receiver.z;
    const sq = px * px + pz * pz;
    if (sq > r * r) {
      const inv = 1 / sq;
      const root = Math.sqrt(sq - r * r);
      cands.push({ x: receiver.x + r * (r * px - pz * root) * inv, z: receiver.z + r * (r * pz + px * root) * inv });
      cands.push({ x: receiver.x + r * (r * px + pz * root) * inv, z: receiver.z + r * (r * pz - px * root) * inv });
    }
    let best = Infinity;
    let ok = false;
    for (const c of cands) {
      const dg = d2(c.x, c.z, this.oppGoal.x, this.oppGoal.z);
      if (dg < best && Math.abs(c.x) < PL - 0.5 && Math.abs(c.z) < PW - 0.5 && this.passSafe(b.x, b.z, c.x, c.z, receiver, speed)) {
        best = dg;
        out.x = c.x;
        out.z = c.z;
        ok = true;
      }
    }
    return ok;
  }
  /** The pass that gets the ball nearest their goal (kickoff's findPass). */
  findPass(passer: FcPlayer, speed: number, minDist: number): { to: FcPlayer; x: number; z: number } | null {
    let best = Infinity;
    let got: { to: FcPlayer; x: number; z: number } | null = null;
    const t = { x: 0, z: 0 };
    for (const p of this.players) {
      if (p === passer || d2(passer.x, passer.z, p.x, p.z) < minDist * minDist) continue;
      if (!this.passTo(p, speed, t)) continue;
      const dg = d2(t.x, t.z, this.oppGoal.x, this.oppGoal.z);
      if (dg < best) {
        best = dg;
        got = { to: p, x: t.x, z: t.z };
      }
    }
    return got;
  }
  /** The support spot to run to (kickoff's SupportSpotCalculator: a pass on, a shot on, the right distance). */
  bestSupport() {
    const t = this.match.t;
    if (this.best && t - this.spotAt < 1 / C.SUPPORT_UPDATE) return this.best;
    this.spotAt = t;
    this.best = null;
    let top = 0;
    const tmp = { x: 0, z: 0 };
    const c = this.controlling;
    for (const s of this.spots) {
      s.score = 0;
      if (c && this.passSafe(c.x, c.z, s.x, s.z, null, C.PASS)) s.score += C.SCORE_CAN_PASS;
      if (this.canShoot(s.x, s.z, C.SHOOT, tmp)) s.score += C.SCORE_CAN_SCORE;
      if (this.supporting && c) {
        const d = Math.sqrt(d2(c.x, c.z, s.x, s.z));
        s.score += d < R.OPT_DISTANCE ? (C.SCORE_DISTANCE * (R.OPT_DISTANCE - d)) / R.OPT_DISTANCE : C.SCORE_DISTANCE;
      }
      if (s.score > top) {
        top = s.score;
        this.best = s;
      }
    }
    return this.best;
  }
  supportSpot() {
    return this.best ?? this.bestSupport() ?? { x: this.oppGoal.x * 0.4, z: 0 };
  }
  private bestSupporter() {
    let best = Infinity;
    let got: FcPlayer | null = null;
    const s = this.supportSpot();
    for (const p of this.players) {
      if (p.role !== 'attacker' || p === this.controlling || p.human) continue;
      const d = d2(p.x, p.z, s.x, s.z);
      if (d < best) {
        best = d;
        got = p;
      }
    }
    return got;
  }
  findSupport() {
    if (!this.supporting) {
      this.supporting = this.bestSupporter();
      if (this.supporting) this.match.msgSupport(this.supporting);
      return;
    }
    const b = this.bestSupporter();
    if (b && b !== this.supporting) {
      this.match.msgReturnHome(this.supporting);
      this.supporting = b;
      this.match.msgSupport(b);
    }
  }
  requestPass(requester: FcPlayer, sure = false) {
    if (!sure && Math.random() > C.PASS_REQUEST_SUCCESS) return;
    const c = this.controlling;
    if (c && c !== requester && (sure || this.passSafe(c.x, c.z, requester.x, requester.z, requester, C.PASS))) this.match.msgPassToMe(c, requester);
  }
}

export type FcPhase = 'kickabout' | 'prep' | 'play' | 'goal' | 'pens' | 'done';
export type FcEvent = { kind: 'kick' | 'goal' | 'whistle' | 'save' | 'rattle' | 'call' | 'final'; text?: string; who?: string; side?: Side; n?: number };
export type FcSettled = {
  result: 'win' | 'draw' | 'loss' | 'quit';
  us: number;
  them: number;
  mine: number;
  lines: string[];
  /** A cup tie settled on penalties: the shootout's score (yours first). */
  pens?: [number, number];
  /** The cup final won: the trophy's lifted (the city's moment). */
  lifted?: boolean;
  /** The cup's final next (the R key plays it), against this side. */
  final?: string;
};
/** A penalty shootout on (a cup tie level at full time): each side's kicks so far (in or not), whose kick, its moment. */
export type FcPens = { us: boolean[]; them: boolean[]; turn: Side; stage: 'set' | 'run' | 'flight' | 'after'; last: 'in' | 'saved' | 'missed' | null };
export type FcView = {
  phase: FcPhase;
  home: { name: string; color: string; goals: number };
  away: { name: string; color: string; goals: number };
  left: number;
  charge: number | null;
  flash: { text: string; n: number; good: boolean } | null;
  call: string | null;
  scorers: { name: string; side: Side; at: number }[];
  settled: FcSettled | null;
  record: { played: number; wins: number; goals: number };
  /** Where it's played: the board's line over the score ('THE CAGE · FIVE-A-SIDE'), and the players a side. */
  ground: string;
  n: 5 | 7;
  /** In the kickabout (the city fills it in): the teams to play for, yours, who you'd play; the league's round and the
   *  cup's next tie. */
  pick?: { teams: { id: string; name: string; color: string }[]; mine: string; member: boolean; vs: string; round?: string; cup?: string };
  /** What it's for (the league's round, the cup's tie), over the score. */
  comp?: string;
  /** The shootout, while it's on (and on the result). */
  pens?: FcPens;
};
/** You, as the world reads you each step: where you are (pitch coords), which way you face, K held. */
export type FcMe = { x: number; z: number; heading: number; kick: boolean; /** SHIFT held: the ball knocked on further. */ sprint?: boolean };

/**
 * A kickabout or a match in the cage. `squad`: the nine other players in the other eight shirts and the two keepers'
 * (four with you, five against; [id, name] each, ordered keeper, attacker, defender, defender for yours and keeper,
 * attacker, attacker, defender, defender for theirs). Null: a kickabout, just you and the ball.
 */
export class FcMatch {
  t = 0;
  phase: FcPhase;
  readonly ball = new FcBall();
  readonly home: FcTeam;
  readonly away: FcTeam;
  readonly me: FcPlayer;
  left = MATCH_T;
  playing = false;
  keeperHas = false;
  events: FcEvent[] = [];
  /** The lads' passes, shots and other kicks this match (the check reads them). */
  readonly stats = { passes: 0, shots: 0, touches: 0, tackles: 0, nicked: 0 };
  scorers: { name: string; side: Side; at: number }[] = [];
  settled: FcSettled | null = null;
  /** Where the world should put you (a kickoff), once. */
  placeMe: { x: number; z: number; heading: number } | null = null;
  private pauseT = 0;
  private prepT = 0;
  private charge: number | null = null;
  private flash: FcView['flash'] = null;
  private flashN = 0;
  private callText: string | null = null;
  private callT = 0;
  private touchT = 0;
  private aiTouchT = 0;
  /** Your last kick (the dribble doesn't take back what you've just struck), your last tackle. */
  private kickT = -1;
  private tackleT = -9;
  /** The ball on your feet (THE DRIBBLE), since when, and its touches so far. */
  carrying = false;
  private carryT = 0;
  private carryBeat = -1;
  private lastMe: { x: number; z: number } | null = null;
  private kickoffBy: Side = 'home';

  /** A dry run (fcSimRate): played out, nothing paid, nothing kept. */
  readonly dry: boolean;
  /** Who's in the other half (AWAY unless the city's put a club there). */
  readonly opp: { name: string; color: string };
  /** Your side (HOME unless the city's put you in another), the pitch, where it's played. */
  readonly own: { name: string; color: string };
  readonly pitch: FcPitch;
  readonly where: string;
  /** A cup tie (level at full time: penalties), what it's for, and what's added in when it's settled. */
  readonly cup: boolean;
  readonly comp: string;
  private readonly onSettled: FcOpts['onSettled'];
  /** The shootout (a cup tie level at full time). */
  pens: FcPens | null = null;
  /** (the checks) the shootout's keepers guess right for one side: 'us' (theirs dives the wrong way, ours the right way). */
  penRig: 'us' | 'them' | null = null;
  private penT = 0;
  private penTaker: FcPlayer | null = null;
  private penKeeper: FcPlayer | null = null;
  private penDive = 0;
  private penReach = 1;
  private penSaved = false;
  private penAim = 0;
  private penSpots = new Map<FcPlayer, { x: number; z: number; h: number }>();
  constructor(squad: { id: string; name: string }[] | null, me: { id: string; name: string }, opts: FcOpts = {}) {
    this.dry = !!opts.dry;
    this.cup = !!opts.cup;
    this.comp = opts.comp ?? '';
    this.onSettled = opts.onSettled;
    this.pitch = opts.pitch ?? CAGE_PITCH;
    setPitch(this.pitch);
    this.where = opts.where ?? 'IN THE CAGE';
    this.own = { name: opts.home?.name ?? TEAMS.home.name, color: opts.home?.color ?? TEAMS.home.color };
    this.opp = { name: opts.away?.name ?? TEAMS.away.name, color: opts.away?.color ?? TEAMS.away.color };
    this.home = new FcTeam(this, 'home');
    this.away = new FcTeam(this, 'away');
    this.home.opp = this.away;
    this.away.opp = this.home;
    const n = this.pitch.n;
    const roles = ROLES[n];
    if (squad) {
      // (yours: the keeper, YOU up front, then the other attacker(s) and the defenders; theirs: all of them. A side of
      // five or seven: `squad` is n - 1 of yours then n of theirs)
      const ours = squad.slice(0, n - 1);
      const theirs = squad.slice(n - 1, 2 * n - 1);
      let j = 0;
      for (let k = 0; k < n; k++) {
        if (k === 1) this.home.players.push(new FcPlayer(this.home, k, roles[k], me.id, me.name, true));
        else {
          const m = ours[j++];
          this.home.players.push(new FcPlayer(this.home, k, roles[k], m.id, m.name));
        }
      }
      for (let k = 0; k < n; k++) this.away.players.push(new FcPlayer(this.away, k, roles[k], theirs[k].id, theirs[k].name));
      for (const p of [...this.home.players, ...this.away.players]) {
        p.accuracy = rand(0.955, 0.985);
        if (p.role === 'keeper') p.maxSpeed = C.KEEPER_SPEED;
      }
      this.me = this.home.players[1];
      this.phase = 'prep';
      this.kickoff('home');
    } else {
      this.me = new FcPlayer(this.home, 1, 'attacker', me.id, me.name, true);
      this.home.players.push(this.me);
      this.phase = 'kickabout';
      this.ball.placeAt(0, 0);
    }
  }

  get squad(): FcPlayer[] {
    return [...this.home.players, ...this.away.players].filter((p) => !p.human);
  }
  isMatch() {
    return this.phase !== 'kickabout';
  }

  // ── Messages (kickoff's telegrams, delivered at once) ──
  msgReturnHome(p: FcPlayer) {
    if (p.human) return;
    p.setDefaultRegion();
    if (p.role === 'keeper') {
      this.keeperEnter(p, 'home');
      return;
    }
    const r = p.home();
    p.tx = r.x;
    p.tz = r.z;
    this.fieldEnter(p, 'home');
  }
  msgPassToMe(p: FcPlayer, requester: FcPlayer) {
    if (p.human || p.role === 'keeper') return;
    const team = p.team;
    if (team.receiving !== null || !p.kickingRange()) return;
    const b = this.ball;
    b.kick(requester.x - b.x, requester.z - b.z, this.passSpeed(b.x, b.z, requester.x, requester.z), 0, p);
    this.kicked(p, 'pass');
    this.msgReceive(requester, requester.x, requester.z, p);
    this.fieldEnter(p, 'wait');
    team.findSupport();
  }
  msgReceive(p: FcPlayer, x: number, z: number, from: FcPlayer | null) {
    if (p.human) {
      if (from) this.call(`${from.name} · TO YOU`);
      return;
    }
    if (p.role === 'keeper') {
      this.keeperEnter(p, 'intercept');
      return;
    }
    p.tx = x;
    p.tz = z;
    this.fieldEnter(p, 'receive');
  }
  msgSupport(p: FcPlayer) {
    if (p.human || p.state === 'support') return;
    const s = p.team.supportSpot();
    p.tx = s.x;
    p.tz = s.z;
    this.fieldEnter(p, 'support');
  }

  /** A pass's speed: enough to get there and arrive at a jog, never more than PASS. */
  private passSpeed(ax: number, az: number, bx: number, bz: number) {
    const d = Math.sqrt(d2(ax, az, bx, bz));
    return Math.min(C.PASS, Math.sqrt(4.5 * 4.5 + 2 * DECEL * d));
  }

  // ── The field players' states (kickoff's FieldPlayerStates) ──
  private fieldEnter(p: FcPlayer, s: FieldState) {
    // (exits)
    if (p.state === 'receive' && p.team.receiving === p) p.team.receiving = null;
    if (p.state === 'support' && s !== 'support' && p.team.supporting === p) p.team.supporting = null;
    p.seek = p.arrive = p.pursue = false;
    p.state = s;
    const team = p.team;
    if (s === 'chase') p.seek = true;
    else if (s === 'dribble' || s === 'kick') team.setControl(p);
    else if (s === 'receive') {
      team.receiving = p;
      team.setControl(p);
      if ((p.inHotRegion() || Math.random() > C.CHANCE_OF_USING_ARRIVE_TYPE_RECEIVE) && this.oppWithin(p, C.PASS_THREAT_RADIUS)) p.pursue = true;
      else p.arrive = true;
    } else if (s === 'home') {
      p.arrive = true;
      if (!inRegion(p.home(), p.tx, p.tz, true)) {
        const r = p.home();
        p.tx = r.x;
        p.tz = r.z;
      }
    } else if (s === 'support') {
      const sp = team.supportSpot();
      p.tx = sp.x;
      p.tz = sp.z;
      p.arrive = true;
    }
    if (s === 'kick' && !p.readyToKick()) this.fieldEnter(p, 'chase');
  }
  private oppWithin(p: FcPlayer, r: number) {
    return p.team.opp.players.some((o) => d2(o.x, o.z, p.x, p.z) <= r * r);
  }
  private field(p: FcPlayer, dt: number) {
    const team = p.team;
    const b = this.ball;
    // (tackled: stood off his stride a moment)
    if (this.t < p.stunUntil) {
      p.seek = p.arrive = p.pursue = false;
      return;
    }
    // (the global state: slower with the ball at your feet)
    p.maxSpeed = p.controlling() && p.receivingRange() ? C.SPEED_WITH_BALL : C.SPEED;
    switch (p.state as FieldState) {
      case 'chase': {
        if (p.kickingRange() && this.t - this.touchT > 0.25 && !this.shielded(p)) return this.fieldEnter(p, 'kick');
        if (p.closestInTeam() || p === team.engager) {
          // (the one stepping in goes where the ball's going, to meet it)
          const lead = p === team.engager && !p.closestInTeam() ? 0.45 : 0;
          p.tx = b.x + b.vx * lead;
          p.tz = b.z + b.vz * lead;
          return;
        }
        return this.fieldEnter(p, 'home');
      }
      case 'dribble': {
        const gx = team.side === 'home' ? 1 : -1;
        if (Math.cos(p.heading) * gx < 0) {
          // (facing their own goal: turn it an eighth round, the shorter way towards the far goal)
          const a1 = p.heading + Math.PI * 0.25;
          const a2 = p.heading - Math.PI * 0.25;
          const a = Math.cos(a1) * gx > Math.cos(a2) * gx ? a1 : a2;
          b.kick(Math.cos(a), Math.sin(a), C.DRIBBLE_AND_TURN, 0, p);
        } else b.kick(gx, 0, R.DRIBBLE, 0, p);
        this.aiTouchT = this.t;
        return this.fieldEnter(p, 'chase');
      }
      case 'kick': {
        const tbx = b.x - p.x;
        const tbz = b.z - p.z;
        const l = Math.hypot(tbx, tbz) || 1;
        const dot = (tbx / l) * Math.cos(p.heading) + (tbz / l) * Math.sin(p.heading);
        if (this.keeperHas || dot < 0 || team.receiving !== null || !p.kickingRange()) return this.fieldEnter(p, 'chase');
        const shot = { x: 0, z: 0 };
        let power = C.SHOOT * Math.max(0.75, dot);
        const pot = Math.sqrt(d2(b.x, b.z, team.oppGoal.x, team.oppGoal.z)) < R.POT_RANGE && Math.random() < R.POT;
        if (team.canShoot(b.x, b.z, power, shot) || pot) {
          if (shot.x === 0) {
            shot.x = team.oppGoal.x;
            shot.z = rand(-PG, PG);
          }
          p.noise(shot);
          b.kick(shot.x - b.x, shot.z - b.z, power, rand(0.5, 3.2), p);
          this.kicked(p, 'shot');
          this.fieldEnter(p, 'wait');
          team.findSupport();
          return;
        }
        power = C.PASS * Math.max(0.6, dot);
        // (you called for it: to you, if it's on)
        const w = team.wants && this.t < team.wantsUntil ? team.wants : null;
        const wt = { x: 0, z: 0 };
        const pass = w && w !== p && team.passTo(w, power, wt) ? { to: w, x: wt.x, z: wt.z } : p.threatened() ? team.findPass(p, power, R.MIN_PASS_DISTANCE) : null;
        if (pass && pass.to === w) team.wants = null;
        if (pass) {
          const tg = p.noise({ x: pass.x, z: pass.z });
          b.kick(tg.x - b.x, tg.z - b.z, Math.min(power, this.passSpeed(b.x, b.z, tg.x, tg.z) + 1.5), 0, p);
          this.kicked(p, 'pass');
          this.msgReceive(pass.to, tg.x, tg.z, p);
          this.fieldEnter(p, 'wait');
          team.findSupport();
        } else {
          this.fieldEnter(p, 'dribble');
          team.findSupport();
        }
        return;
      }
      case 'receive': {
        if (p.receivingRange() || !team.inControl()) return this.fieldEnter(p, 'chase');
        if (p.pursue) {
          p.tx = b.x;
          p.tz = b.z;
        }
        if (p.atTarget()) {
          p.arrive = p.pursue = false;
          p.vx = p.vz = 0;
          p.rotateTo(b.x, b.z, dt);
        }
        return;
      }
      case 'home': {
        if (this.playing && (p.closestInTeam() || p === team.engager) && team.receiving === null && !this.keeperHas) return this.fieldEnter(p, 'chase');
        if (this.playing && p.inHome()) {
          p.tx = p.x;
          p.tz = p.z;
          return this.fieldEnter(p, 'wait');
        }
        if (!this.playing && p.atTarget()) return this.fieldEnter(p, 'wait');
        return;
      }
      case 'support': {
        if (!team.inControl()) return this.fieldEnter(p, 'home');
        if (p.closestInTeam() && team.receiving === null) return this.fieldEnter(p, 'chase');
        const s = team.supportSpot();
        if (s.x !== p.tx || s.z !== p.tz) {
          p.tx = s.x;
          p.tz = s.z;
          p.arrive = true;
        }
        const tmp = { x: 0, z: 0 };
        if (team.canShoot(p.x, p.z, C.SHOOT, tmp)) team.requestPass(p);
        if (p.atTarget()) {
          p.arrive = false;
          p.rotateTo(b.x, b.z, dt);
          p.vx = p.vz = 0;
          if (!p.threatened()) team.requestPass(p);
        }
        return;
      }
      case 'wait': {
        if (!p.atTarget()) p.arrive = true;
        else {
          p.arrive = false;
          p.vx = p.vz = 0;
          p.rotateTo(b.x, b.z, dt);
        }
        if (this.playing) {
          if ((p.closestInTeam() || p === team.engager) && team.receiving === null && !this.keeperHas) return this.fieldEnter(p, 'chase');
          const c = team.controlling;
          if (c && c !== p && p.aheadOfAttacker() && c.role !== 'keeper') team.requestPass(p);
        }
        return;
      }
    }
  }
  /** (THEIR STEAL, OpenPitchbox's: above) one of theirs close in on the ball you're carrying nicks it: it's his. */
  private stolen(p: FcPlayer, dt: number): boolean {
    if (this.t - this.carryT < STEAL_GUARD) return false;
    const b = this.ball;
    const chance = 1 - Math.exp(-STEAL_RATE * dt);
    for (const o of this.away.players) {
      if (o.role === 'keeper' || this.t < o.stunUntil || this.t < o.nextKick) continue;
      if (d2(o.x, o.z, b.x, b.z) > STEAL_DIST * STEAL_DIST || Math.random() >= chance) continue;
      this.carrying = false;
      // (on his feet, away from you)
      const ax = o.x - p.x;
      const az = o.z - p.z;
      const l = Math.hypot(ax, az) || 1;
      b.vx = o.vx + (ax / l) * 2.5;
      b.vz = o.vz + (az / l) * 2.5;
      b.last = o;
      this.aiTouchT = this.t;
      this.touchT = this.t;
      o.nextKick = this.t + 0.25;
      this.home.lostControl();
      o.team.setControl(o);
      this.stats.nicked++;
      this.events.push({ kind: 'kick', who: o.id });
      this.call(`${o.name} NICKED IT`);
      return true;
    }
    return false;
  }
  /** You've the ball close on your feet and you're nearer it than he is: he can't get a foot in (only between touches,
   *  as it rolls off you, or from your side of it). */
  private shielded(p: FcPlayer) {
    if (!this.carrying) return false;
    const b = this.ball;
    const mine = d2(this.me.x, this.me.z, b.x, b.z);
    return mine < 0.75 * 0.75 && mine < d2(p.x, p.z, b.x, b.z);
  }
  private kicked(p: FcPlayer, how: 'pass' | 'shot' | 'touch' = 'touch') {
    p.kicked = true;
    this.aiTouchT = this.t;
    this.events.push({ kind: 'kick', who: p.id });
    this.stats[how === 'pass' ? 'passes' : how === 'shot' ? 'shots' : 'touches']++;
  }

  // ── The keeper's states (kickoff's GoalkeeperStates) ──
  private keeperEnter(p: FcPlayer, s: KeeperState) {
    p.seek = p.arrive = p.pursue = false;
    p.state = s;
    if (s === 'home') {
      const r = p.home();
      p.tx = r.x;
      p.tz = r.z;
      p.arrive = true;
    } else if (s === 'tend') p.arrive = true;
    else if (s === 'intercept') p.pursue = true;
    else if (s === 'putback') {
      p.heldAt = this.t;
      p.team.setControl(p);
      p.team.returnHome();
      p.team.opp.returnHome();
    }
  }
  private keeperRange(p: FcPlayer) {
    const b = this.ball;
    return !b.held && this.t >= p.catchAfter && b.y < GH + 0.3 && d2(p.x, p.z, b.x, b.z) < C.KEEPER_IN_TARGET_RANGE ** 2;
  }
  /** A hard shot going past him, near enough to dive at: a hand to it now and then (C.DIVE_CHANCE), parried out. */
  private dive(p: FcPlayer) {
    const b = this.ball;
    if (b.held || this.t < p.catchAfter || b.y > GH + 0.4 || Math.abs(b.vx) < C.DIVE_SPEED) return false;
    if ((p.team.homeGoal.x - b.x) * b.vx <= 0 || Math.abs(b.x - p.x) > 0.5 || Math.abs(b.z - p.z) > C.DIVE_RANGE) return false;
    // (one go at each shot: win or lose, he's down)
    p.catchAfter = this.t + 0.5;
    if (Math.random() > C.DIVE_CHANCE) return false;
    b.kick(-b.vx * 0.3, rand(-1, 1) * Math.abs(b.vx) * 0.35, Math.abs(b.vx) * 0.4, 2.2, p);
    p.kicked = true;
    this.events.push({ kind: 'save', who: p.id, side: p.team.side });
    this.say(`SAVED BY ${p.name}!`, p.team.side === 'home');
    return true;
  }
  private catchIt(p: FcPlayer) {
    const b = this.ball;
    const hard = b.speed() > 9;
    b.trap(p);
    this.keeperHas = true;
    if (hard) this.events.push({ kind: 'save', who: p.id, side: p.team.side });
    if (hard) this.say(`SAVED BY ${p.name}!`, p.team.side === 'home');
    this.keeperEnter(p, 'putback');
  }
  private keeper(p: FcPlayer, dt: number) {
    const b = this.ball;
    const team = p.team;
    switch (p.state as KeeperState) {
      case 'home':
        if (p.inHome() || !team.inControl()) this.keeperEnter(p, 'tend');
        return;
      case 'tend': {
        const r = p.rearTarget();
        const dx = b.x - r.x;
        const dz = b.z - r.z;
        const l = Math.hypot(dx, dz) || 1;
        p.tx = r.x + (dx / l) * C.KEEPER_TENDING_DISTANCE;
        p.tz = r.z + (dz / l) * C.KEEPER_TENDING_DISTANCE;
        // (a shot coming: across his line to where it'll cross it; ours, kickoff's keeper only stood in line with the ball)
        if ((team.homeGoal.x - b.x) * b.vx > 0 && Math.abs(b.vx) > 6) {
          const at = (p.x - b.x) / b.vx;
          const zc = b.z + b.vz * at;
          if (at > 0 && at < 1.2 && Math.abs(zc) < PG + 0.8) {
            p.tx = p.x;
            p.tz = clamp(zc, -PG, PG);
          }
        }
        if (this.keeperRange(p)) return this.catchIt(p);
        if (this.dive(p)) return;
        if (d2(p.x, p.z, r.x, r.z) > C.KEEPER_INTERCEPT_RANGE ** 2 && team.inControl()) return this.keeperEnter(p, 'home');
        if (d2(team.homeGoal.x, team.homeGoal.z, b.x, b.z) <= C.KEEPER_INTERCEPT_RANGE ** 2 && !team.inControl()) return this.keeperEnter(p, 'intercept');
        p.rotateTo(b.x, b.z, dt);
        return;
      }
      case 'intercept': {
        const r = p.rearTarget();
        if (d2(p.x, p.z, r.x, r.z) > C.KEEPER_INTERCEPT_RANGE ** 2 && !p.closestOnPitch()) return this.keeperEnter(p, 'home');
        if (this.keeperRange(p)) return this.catchIt(p);
        if (this.dive(p)) return;
        p.tx = b.x;
        p.tz = b.z;
        return;
      }
      case 'putback': {
        p.vx = p.vz = 0;
        const held = this.t - p.heldAt;
        if (held < 0.7) return;
        const pass = team.findPass(p, C.PASS, C.KEEPER_MIN_PASS_DISTANCE);
        // (held too long: rolled out to the nearest of the side, whatever)
        const near = !pass && held > 2 ? this.nearestMate(p) : null;
        const rec = pass?.to ?? near;
        if (!rec) return;
        const tx = pass ? pass.x : rec.x;
        const tz = pass ? pass.z : rec.z;
        b.held = null;
        b.y = BALL_R;
        b.kick(tx - b.x, tz - b.z, this.passSpeed(b.x, b.z, tx, tz) + 1, 0, p);
        this.kicked(p, 'pass');
        this.keeperHas = false;
        p.catchAfter = this.t + 0.8;
        this.msgReceive(rec, tx, tz, p);
        this.keeperEnter(p, 'tend');
        return;
      }
    }
  }
  private nearestMate(p: FcPlayer): FcPlayer | null {
    let best = Infinity;
    let got: FcPlayer | null = null;
    for (const q of p.team.players) {
      if (q === p) continue;
      const d = d2(p.x, p.z, q.x, q.z);
      if (d < best) {
        best = d;
        got = q;
      }
    }
    return got;
  }

  // ── Steering (Yuka's seek, arrive and pursuit, and the players kept apart) ──
  private steer(p: FcPlayer, dt: number) {
    let dx = 0;
    let dz = 0;
    const b = this.ball;
    if (p.seek || p.arrive || p.pursue) {
      let tx = p.tx;
      let tz = p.tz;
      if (p.pursue) {
        const d = Math.sqrt(d2(p.x, p.z, b.x, b.z));
        const ahead = d / (p.maxSpeed + b.speed() + 0.01);
        tx = b.x + b.vx * ahead;
        tz = b.z + b.vz * ahead;
      }
      const ox = tx - p.x;
      const oz = tz - p.z;
      const d = Math.hypot(ox, oz);
      if (d > 0.05) {
        const sp = p.arrive && !p.seek && !p.pursue ? Math.min(p.maxSpeed, d * 2.4) : p.maxSpeed;
        dx = (ox / d) * sp;
        dz = (oz / d) * sp;
      }
    }
    // (kept apart: nobody stands in anybody, you included)
    for (const q of [...this.home.players, ...this.away.players]) {
      if (q === p) continue;
      const ox = p.x - q.x;
      const oz = p.z - q.z;
      const d = Math.hypot(ox, oz);
      if (d > 0.01 && d < 1.3) {
        const push = ((1.3 - d) / 1.3) * 6;
        dx += (ox / d) * push;
        dz += (oz / d) * push;
      }
    }
    let fx = dx - p.vx;
    let fz = dz - p.vz;
    const f = Math.hypot(fx, fz);
    if (f > C.FORCE) {
      fx *= C.FORCE / f;
      fz *= C.FORCE / f;
    }
    p.vx += fx * dt;
    p.vz += fz * dt;
    const s = Math.hypot(p.vx, p.vz);
    if (s > p.maxSpeed) {
      p.vx *= p.maxSpeed / s;
      p.vz *= p.maxSpeed / s;
    }
    if (!p.seek && !p.arrive && !p.pursue && dx === 0 && dz === 0) {
      p.vx *= Math.max(0, 1 - 8 * dt);
      p.vz *= Math.max(0, 1 - 8 * dt);
    }
    p.x = clamp(p.x + p.vx * dt, -PL + 0.4, PL - 0.4);
    p.z = clamp(p.z + p.vz * dt, -PW + 0.4, PW - 0.4);
    if (s > 0.6) p.rotateTo(p.x + p.vx, p.z + p.vz, dt);
  }

  // ── You ──
  private stepMe(me: FcMe, dt: number, real: number) {
    const p = this.me;
    const was = this.lastMe;
    p.x = me.x;
    p.z = me.z;
    p.heading = me.heading;
    if (was && real > 0) {
      const vx = (me.x - was.x) / real;
      const vz = (me.z - was.z) / real;
      // (a jump in place, a kickoff's move: no speed from it)
      if (Math.hypot(vx, vz) < 20) {
        // (smoothed: a run's first stride lunges, and a frame's hitch reads as a burst)
        p.vx = p.vx * 0.75 + vx * 0.25;
        p.vz = p.vz * 0.75 + vz * 0.25;
      }
    }
    this.lastMe = { x: me.x, z: me.z };
    const b = this.ball;
    const live = this.phase === 'kickabout' || this.phase === 'play';
    // K held: the charge builds; let go: the kick
    if (me.kick) this.charge = Math.min(1, (this.charge ?? 0) + dt / CHARGE_T);
    else if (this.charge !== null) {
      const c = this.charge;
      this.charge = null;
      p.kicked = true;
      if (live) this.myKick(c);
      else if (this.phase === 'pens') this.penKick(c);
    }
    if (!live || b.held) {
      this.carrying = false;
      return;
    }
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const d = Math.hypot(dx, dz);
    const sp = Math.hypot(p.vx, p.vz);
    // THE DRIBBLE: on your feet (not the moment after your kick, nor after one of the lads has touched it)
    const rel = Math.hypot(b.vx - p.vx, b.vz - p.vz);
    const free = this.t - this.aiTouchT > 0.3 && this.t - this.kickT > 0.3 && b.y < 0.75;
    if (free && (this.carrying ? d < CARRY_LOSE : d < CARRY_TAKE && rel < CARRY_REL)) {
      if (!this.carrying) {
        this.carrying = true;
        this.carryT = this.t;
        this.carryBeat = -1;
        this.touchT = this.t;
        if (this.isMatch()) p.team.setControl(p);
      }
      const ux = Math.cos(p.heading);
      const uz = Math.sin(p.heading);
      const run = sp > 1.2;
      const beat = me.sprint && run ? SPRINT_BEAT : CARRY_BEAT;
      const n = Math.floor((this.t - this.carryT) / beat);
      if (n !== this.carryBeat) {
        // (a touch: yours again if one of theirs had been nearer it)
        this.carryBeat = n;
        if (this.isMatch()) p.team.setControl(p);
      }
      if (this.isMatch() && this.stolen(p, dt)) return;
      const k = Math.sin((Math.PI * (this.t - this.carryT - n * beat)) / beat);
      const off = !run ? 0.52 : me.sprint ? 0.9 + 1.3 * k : 0.56 + 0.32 * k;
      // (pulled to the spot in front of you, at your speed: the ball's own walls and goals still have it)
      const tx = p.x + ux * off;
      const tz = p.z + uz * off;
      let vx = p.vx + (tx - b.x) * 12;
      let vz = p.vz + (tz - b.z) * 12;
      const cap = sp + 7;
      const v = Math.hypot(vx, vz);
      if (v > cap) {
        vx *= cap / v;
        vz *= cap / v;
      }
      b.vx = vx;
      b.vz = vz;
      b.vy = Math.min(b.vy, 0);
      b.last = p;
      return;
    }
    this.carrying = false;
    // Running into it (too fast to take, or just struck): it rolls off your feet the way you're going
    if (d < MY_TOUCH_R && b.y < 0.9 && this.t - this.touchT > 0.12 && this.t - this.aiTouchT > 0.3) {
      if (sp > 1) {
        const ux = p.vx / sp;
        const uz = p.vz / sp;
        const along = b.vx * ux + b.vz * uz;
        // (a touch ahead of you: a stride or two out, never punted off up the cage)
        const v = Math.max(along, Math.min(sp * 1.25, sp + 1.8, 12));
        b.vx = ux * v;
        b.vz = uz * v;
        b.x = p.x + ux * (MY_TOUCH_R + 0.05);
        b.z = p.z + uz * (MY_TOUCH_R + 0.05);
        b.last = p;
        this.touchT = this.t;
        if (this.isMatch()) p.team.setControl(p);
      } else if (d > 0.01) {
        // (stood still: it comes off you)
        const nx = dx / d;
        const nz = dz / d;
        const into = b.vx * nx + b.vz * nz;
        if (into < 0) {
          b.vx -= 1.6 * into * nx;
          b.vz -= 1.6 * into * nz;
          b.vx *= 0.4;
          b.vz *= 0.4;
        }
        b.x = p.x + nx * MY_TOUCH_R;
        b.z = p.z + nz * MY_TOUCH_R;
        b.last = p;
        if (this.isMatch() && b.speed() < 3) p.team.setControl(p);
      }
    }
  }
  /**
   * YOUR TACKLE (K near their man on the ball, out of your kick's reach): a lunge at it. The closer and the squarer you
   * are to it, the likelier: won, the ball's at your feet (the dribble takes it) and he's off his stride a moment;
   * missed, a moment before you can go again. False: no tackle on (nobody of theirs on it, too far, too soon).
   */
  tackle(): boolean {
    const p = this.me;
    const b = this.ball;
    if (!this.isMatch() || !this.playing || b.held || b.y > 1.2 || this.t - this.tackleT < TACKLE_WAIT) return false;
    const d = Math.sqrt(d2(p.x, p.z, b.x, b.z));
    if (d > TACKLE_R) return false;
    // (theirs on it: their man in control, or theirs nearest it)
    const opp = p.team.opp;
    let on = opp.controlling;
    if (!on) {
      let best = 2.2 * 2.2;
      for (const q of opp.players) {
        const e = d2(q.x, q.z, b.x, b.z);
        if (e < best) {
          best = e;
          on = q;
        }
      }
    }
    if (!on || on.role === 'keeper') return false;
    this.tackleT = this.t;
    p.kicked = true;
    const face = (Math.cos(p.heading) * (b.x - p.x) + Math.sin(p.heading) * (b.z - p.z)) / (d || 1);
    const chance = clamp(1.05 - (Math.max(0, d - 1) / (TACKLE_R - 1)) * 0.55, 0.4, 0.95) * (face > 0.2 ? 1 : 0.35);
    if (Math.random() > chance) {
      this.call('MISSED THE TACKLE');
      return true;
    }
    // (won: the ball poked back to your feet, their man off his stride)
    const tx = p.x + Math.cos(p.heading) * 0.6;
    const tz = p.z + Math.sin(p.heading) * 0.6;
    const l = Math.sqrt(d2(b.x, b.z, tx, tz));
    b.kick(tx - b.x, tz - b.z, Math.min(9, 2 + l * 3.2), 0, p);
    on.stunUntil = this.t + STUN_T;
    on.nextKick = this.t + STUN_T;
    on.vx *= 0.2;
    on.vz *= 0.2;
    opp.lostControl();
    p.team.setControl(p);
    this.touchT = this.t;
    this.aiTouchT = -9;
    this.stats.tackles++;
    this.events.push({ kind: 'kick', who: p.id });
    this.call(`WON IT OFF ${on.name}`);
    return true;
  }
  /** Your kick: a tap passes to whoever's in front of you, held longer it's a shot. Away from the ball: CALL FOR IT. */
  private myKick(c: number) {
    const p = this.me;
    const b = this.ball;
    const fx = Math.cos(p.heading);
    const fz = Math.sin(p.heading);
    if (b.held || b.y > 1.7 || d2(p.x, p.z, b.x, b.z) > MY_KICK_R ** 2) {
      if (this.tackle()) return;
      if (this.isMatch() && this.playing && p.team.controlling && p.team.controlling !== p && !p.team.controlling.human) {
        this.call('YOU CALL FOR IT');
        p.team.wants = p;
        p.team.wantsUntil = this.t + 2.5;
        p.team.requestPass(p, true);
      }
      return;
    }
    if (this.isMatch()) p.team.setControl(p);
    b.last = p;
    this.touchT = this.t;
    this.kickT = this.t;
    this.carrying = false;
    this.events.push({ kind: 'kick', who: p.id });
    if (c < PASS_CHARGE && this.isMatch()) {
      // A pass: the teammate nearest the line you're facing, within 55 degrees, led a little
      let best = Infinity;
      let to: FcPlayer | null = null;
      for (const q of p.team.players) {
        if (q === p) continue;
        const ox = q.x - p.x;
        const oz = q.z - p.z;
        const l = Math.hypot(ox, oz) || 1;
        const cos = (ox * fx + oz * fz) / l;
        if (cos < Math.cos((55 * Math.PI) / 180)) continue;
        const score = Math.acos(clamp(cos, -1, 1)) * 10 + l * 0.15;
        if (score < best) {
          best = score;
          to = q;
        }
      }
      if (to) {
        const l = Math.sqrt(d2(b.x, b.z, to.x, to.z));
        const sp = this.passSpeed(b.x, b.z, to.x, to.z) + 1;
        const lead = Math.min(1.2, l / sp);
        const tx = clamp(to.x + to.vx * lead, -PL + 1, PL - 1);
        const tz = clamp(to.z + to.vz * lead, -PW + 1, PW - 1);
        b.kick(tx - b.x, tz - b.z, this.passSpeed(b.x, b.z, tx, tz) + 1, 0.4, p);
        this.msgReceive(to, tx, tz, p);
        return;
      }
      b.kick(fx, fz, 11, 0.4, p);
      return;
    }
    if (c < PASS_CHARGE) {
      // (a kickabout's tap: a short one where you're facing)
      b.kick(fx, fz, 8 + c * 10, 0.3, p);
      return;
    }
    // A shot: the harder, the higher and the wilder; aimed at the frame if you're facing their goal
    const k = (c - PASS_CHARGE) / (1 - PASS_CHARGE);
    const speed = 14 + k * 13;
    const lift = 0.8 + k * 6.0;
    let dx = fx;
    let dz = fz;
    const gx = this.isMatch() ? p.team.oppGoal.x : fx >= 0 ? PL : -PL;
    const ahead = gx - b.x;
    if (Math.abs(ahead) > 1 && Math.sign(ahead) === Math.sign(fx) && Math.abs(ahead) < 32) {
      const zAt = b.z + (fz / fx) * ahead;
      if (Math.abs(zAt) < PG + 4.5) {
        const aim = clamp(zAt, -PG + 0.35, PG - 0.35) + rand(-1, 1) * (0.15 + k * 0.7);
        dx = ahead;
        dz = aim - b.z;
      }
    }
    b.kick(dx, dz, speed, lift, p);
  }

  /** Lines up for a kickoff (`by`: who's conceded, or who starts): the ball on the spot, everyone home. */
  private kickoff(by: Side) {
    this.kickoffBy = by;
    this.ball.placeAt(0, 0);
    this.keeperHas = false;
    this.playing = false;
    this.phase = 'prep';
    this.prepT = 0;
    this.home.change('prepare');
    this.away.change('prepare');
    this.placeMe = by === 'home' ? { x: -1.4, z: 0.4, heading: 0 } : { x: -5.5, z: 1.5, heading: 0 };
  }
  private say(text: string, good: boolean) {
    this.flash = { text, n: ++this.flashN, good };
  }
  private call(text: string) {
    this.callText = text;
    this.callT = this.t;
  }

  /** One step: you (where you are, K held), then the teams, the players, the ball, the goals and the clock. */
  step(dt: number, me: FcMe) {
    // (on this match's pitch: a dry run in between, the check's, may have put the sim on another)
    setPitch(this.pitch);
    // (your speed's from how far you went in the frame's real time; the sim's own step is capped)
    const real = dt;
    dt = Math.min(dt, 1 / 20);
    this.t += dt;
    for (const p of [...this.home.players, ...this.away.players]) p.kicked = false;
    if (this.callText && this.t - this.callT > 2.2) this.callText = null;
    this.stepMe(me, dt, real);
    if (this.phase === 'done') return;
    if (this.phase === 'kickabout') {
      this.ball.step(dt);
      if (this.ball.scored) {
        this.say('GOAL!', true);
        this.events.push({ kind: 'goal', side: 'home' });
        this.ball.placeAt(this.ball.scored * (PL - 6), 0);
      }
      if (this.ball.rattle > 6) this.events.push({ kind: 'rattle', n: this.ball.rattle });
      return;
    }
    if (this.phase === 'pens') {
      this.stepPens(dt);
      return;
    }
    if (this.phase === 'goal') {
      this.pauseT += dt;
      this.ball.step(dt);
      for (const p of this.squad) this.steer(p, dt);
      if (this.pauseT > GOAL_PAUSE) this.kickoff(this.kickoffBy);
      return;
    }
    if (this.phase === 'prep') {
      this.prepT += dt;
      if ((this.home.allHome() && this.away.allHome() && this.prepT > 1.2) || this.prepT > PREP_MAX) {
        this.home.change('defending');
        this.away.change('defending');
        this.playing = true;
        this.phase = 'play';
        this.events.push({ kind: 'whistle' });
        this.say('KICK OFF', true);
      }
    }
    this.home.update();
    this.away.update();
    for (const p of this.squad) {
      if (p.role === 'keeper') this.keeper(p, dt);
      else this.field(p, dt);
      this.steer(p, dt);
    }
    if (this.phase === 'prep') {
      // (the ball stays on the spot till the whistle)
      this.ball.placeAt(0, 0);
      return;
    }
    this.ball.step(dt);
    if (this.ball.rattle > 6) this.events.push({ kind: 'rattle', n: this.ball.rattle });
    if (this.ball.scored) this.goal(this.ball.scored > 0 ? 'home' : 'away');
    if (this.phase !== 'play') return;
    this.left = Math.max(0, this.left - dt);
    if (this.left <= 0) {
      // (a cup tie level at full time: penalties)
      if (this.cup && !this.dry && this.home.goals === this.away.goals) this.startPens();
      else this.end();
    }
  }

  // ── PENALTIES (a cup tie level at full time; fc-league.ts CUP NIGHT): all at the east end, the scoreboard's, five each
  // then a kick each till one side misses. Yours: walk round the ball to aim, hold K and let go (harder, wider: a full
  // BLAST can fly over). Theirs: their takers in turn against your keeper. Each keeper guesses a side as it's struck. ──

  /** The spot: this far out from the goal line. */
  static readonly PEN_D = 10;
  private startPens() {
    this.phase = 'pens';
    this.playing = false;
    this.home.lostControl();
    this.away.lostControl();
    this.pens = { us: [], them: [], turn: 'home', stage: 'set', last: null };
    this.events.push({ kind: 'whistle' });
    this.say('PENALTIES', true);
    this.setPen();
  }
  /** The next kick lined up: the ball on the spot, the taker and the keeper on theirs, everyone else on the halfway line. */
  private setPen() {
    const pn = this.pens!;
    const X = PL - FcMatch.PEN_D;
    this.ball.placeAt(X, 0);
    this.ball.last = null;
    this.penT = 0;
    this.penSaved = false;
    pn.stage = 'set';
    const ours = pn.turn === 'home';
    const takers = this.away.players.filter((q) => q.role !== 'keeper');
    this.penTaker = ours ? this.me : takers[pn.them.length % takers.length];
    this.penKeeper = ours ? this.away.players[0] : this.home.players[0];
    this.penSpots.clear();
    let k = 0;
    for (const q of [...this.home.players, ...this.away.players]) {
      if (q.human) continue;
      if (q === this.penKeeper) this.penSpots.set(q, { x: PL - 0.5, z: 0, h: Math.PI });
      else if (q === this.penTaker) this.penSpots.set(q, { x: X - 2.4, z: 0.9, h: 0 });
      else {
        // (the rest on the halfway line's near side of the spot, arms linked: in a row across)
        const n = this.home.players.length + this.away.players.length - 3;
        this.penSpots.set(q, { x: X - 13, z: (k - (n - 1) / 2) * 1.5, h: 0 });
        k++;
      }
    }
    // (you: behind the ball for yours; stood with the lads for theirs)
    this.placeMe = ours ? { x: X - 1.6, z: 0, heading: 0 } : { x: X - 11, z: 4.5, heading: 0 };
  }
  /** (the checks, and your K) your kick: `c` the charge (0 a side-foot .. 1 a blast); aimed where you face, or at `z`. */
  penKick(c: number, z?: number): boolean {
    const pn = this.pens;
    if (!pn || pn.turn !== 'home' || pn.stage !== 'set') return false;
    const p = this.me;
    const b = this.ball;
    if (z === undefined && d2(p.x, p.z, b.x, b.z) > (MY_KICK_R + 0.6) ** 2) {
      this.call('GET TO THE BALL');
      return false;
    }
    let aim: number;
    if (z !== undefined) aim = z;
    else {
      const fx = Math.cos(p.heading);
      const fz = Math.sin(p.heading);
      // (facing away from the goal: it goes where you face, nowhere near)
      aim = fx > 0.15 ? b.z + (fz / fx) * (PL - b.x) : Math.sign(fz || 1) * (PG + 6);
    }
    aim += rand(-1, 1) * (0.08 + c * 0.55);
    this.strike(p, aim, c);
    return true;
  }
  /** A penalty struck at `aim` (z on the goal line) with charge `c`, the keeper's guess made. */
  private strike(by: FcPlayer, aim: number, c: number) {
    const pn = this.pens!;
    const b = this.ball;
    const speed = 12 + c * 15;
    // (a blast: up and maybe over the bar)
    const lift = 0.6 + c * 4.2 + Math.max(0, c - 0.85) * 30;
    b.kick(PL - b.x, aim - b.z, speed, lift, by);
    by.kicked = true;
    this.penAim = aim;
    this.events.push({ kind: 'kick', who: by.id });
    // The keeper's guess: left, right or stood up (the check's rig: the side it says)
    const g = PG * 0.65;
    const ours = pn.turn === 'home';
    const side = Math.sign(aim) || 1;
    const rig = this.penRig;
    const r = Math.random();
    if (rig) {
      this.penDive = (rig === 'us') === ours ? -side * g : clamp(aim, -PG, PG);
      // (the rig's keeper already there: a slow frame in a check can't beat him or let him get there)
      if (this.penKeeper) this.penKeeper.z = this.penDive;
    } else this.penDive = r < 0.4 ? -g : r < 0.8 ? g : 0;
    this.penReach = 1.05 - 0.45 * c;
    pn.stage = 'flight';
    this.penT = 0;
  }
  private stepPens(dt: number) {
    const pn = this.pens!;
    this.penT += dt;
    // Everyone to their spot, walking (the keeper's dive is his own)
    for (const [q, at] of this.penSpots) {
      if (q === this.penKeeper && pn.stage === 'flight') continue;
      if (q === this.penTaker && pn.stage === 'run') continue;
      const dx = at.x - q.x;
      const dz = at.z - q.z;
      const d = Math.hypot(dx, dz);
      const v = Math.min(d / dt, d > 3 ? 6 : 2.5);
      q.vx = d > 0.05 ? (dx / d) * v : 0;
      q.vz = d > 0.05 ? (dz / d) * v : 0;
      q.x += q.vx * dt;
      q.z += q.vz * dt;
      if (d > 0.3) q.rotateTo(at.x, at.z, dt);
      else q.heading += Math.atan2(Math.sin(at.h - q.heading), Math.cos(at.h - q.heading)) * Math.min(1, 6 * dt);
    }
    const b = this.ball;
    if (pn.stage === 'set') {
      // Theirs: a pause, then the run-up; yours: K (twenty seconds and it's a tap down the middle)
      if (pn.turn === 'away' && this.penT > 1.8) {
        pn.stage = 'run';
        this.penT = 0;
      } else if (pn.turn === 'home' && this.penT > 20) this.penKick(0.3, 0);
      return;
    }
    if (pn.stage === 'run') {
      const q = this.penTaker!;
      const dx = b.x - 0.5 - q.x;
      const dz = b.z - q.z;
      const d = Math.hypot(dx, dz);
      q.vx = (dx / (d || 1)) * 5;
      q.vz = (dz / (d || 1)) * 5;
      q.x += q.vx * dt;
      q.z += q.vz * dt;
      q.rotateTo(b.x, b.z, dt);
      if (d < 0.3 || this.penT > 1.5) {
        // (their aim: a corner or down the middle, now and then wide; the rig: in, and saved)
        const r = Math.random();
        const wide = !this.penRig && Math.random() < 0.08;
        const aim = wide ? (r < 0.5 ? -1 : 1) * (PG + 0.7) : r < 0.42 ? -rand(1.1, PG - 0.25) : r < 0.84 ? rand(1.1, PG - 0.25) : rand(-0.5, 0.5);
        this.strike(q, aim, rand(0.3, 0.85));
        q.vx = q.vz = 0;
      }
      return;
    }
    if (pn.stage === 'flight') {
      // The keeper: a beat, then the dive his guess says
      const k = this.penKeeper!;
      if (this.penT > 0.12) {
        const dz = this.penDive - k.z;
        const step = Math.min(Math.abs(dz), 6.5 * dt);
        k.vz = Math.sign(dz) * (step / dt);
        k.z += Math.sign(dz) * step;
        k.x = PL - 0.5;
        k.vx = 0;
      }
      const wasX = b.x;
      b.step(dt);
      // (the save: the ball reaching his line within his reach, under the bar)
      if (!this.penSaved && wasX < PL - 0.3 && b.x >= PL - 0.9 && Math.abs(b.z - k.z) < this.penReach && b.y < GH + 0.1) {
        this.penSaved = true;
        b.vx = -Math.abs(b.vx) * 0.3;
        b.vz = b.vz * 0.4 + (b.z - k.z) * 2;
        b.vy = Math.abs(b.vy) * 0.3 + 1.5;
        b.x = PL - 0.95;
        k.kicked = true;
        this.events.push({ kind: 'save' });
      }
      const scored = b.scored > 0 && !this.penSaved;
      const over = this.penT > 2.4 || (this.penT > 0.9 && b.speed() < 0.6) || (this.penSaved && this.penT > 0.9) || (!this.penSaved && b.x < PL - 0.9 && this.penT > 1.2 && b.vx <= 0);
      if (scored || over) {
        const inn = scored;
        const ours = pn.turn === 'home';
        (ours ? pn.us : pn.them).push(inn);
        pn.last = inn ? 'in' : this.penSaved ? 'saved' : 'missed';
        const who = this.penTaker!.human ? 'YOU' : this.penTaker!.name;
        this.say(inn ? (ours ? `${who} SCORE${who === 'YOU' ? '' : 'S'}!` : `${who} SCORES`) : this.penSaved ? (ours ? 'SAVED!' : 'SAVED! WHAT A STOP!') : ours ? 'MISSED!' : `${who} MISSES!`, inn === ours);
        if (inn) this.events.push({ kind: 'goal', side: ours ? 'home' : 'away', who: this.penTaker!.id, text: who });
        pn.stage = 'after';
        this.penT = 0;
        b.vx *= 0.3;
        b.vz *= 0.3;
      }
      return;
    }
    // 'after': the ball dies, then the next kick (or the end)
    b.step(dt);
    if (this.penT < 1.6) return;
    const won = pensDecided(pn.us, pn.them);
    // (a hundred kicks level: yours, as a coin would)
    if (won || pn.us.length >= 50) {
      this.end();
      return;
    }
    pn.turn = pn.turn === 'home' ? 'away' : 'home';
    this.setPen();
  }
  /** The shootout's score (yours first), once it's on. */
  pensScore(): [number, number] | null {
    const pn = this.pens;
    return pn ? [pn.us.filter(Boolean).length, pn.them.filter(Boolean).length] : null;
  }

  private goal(side: Side) {
    const team = side === 'home' ? this.home : this.away;
    team.goals++;
    const by = this.ball.last;
    const own = !!by && by.team !== team;
    const name = by ? by.name : team.side === 'home' ? this.own.name : this.opp.name;
    this.scorers.push({ name: own ? `${name} (OG)` : name, side, at: MATCH_T - this.left });
    this.events.push({ kind: 'goal', side, who: by?.id, text: name });
    this.say(own ? `OWN GOAL · ${name}` : by?.human ? 'GOAL! YOU SCORED!' : `GOAL! ${name}`, side === 'home');
    this.playing = false;
    this.phase = 'goal';
    this.pauseT = 0;
    this.home.lostControl();
    this.away.lostControl();
    this.kickoffBy = side === 'home' ? 'away' : 'home';
    for (const p of this.squad) {
      p.seek = p.arrive = p.pursue = false;
      p.state = p.role === 'keeper' ? 'tend' : 'wait';
    }
    if (team.goals >= FIRST_TO) this.end();
  }

  /** Full time (or the third goal). `quit`: you walked off (nothing counted). */
  end(quit = false) {
    if (this.phase === 'done' || this.phase === 'kickabout') return;
    this.phase = 'done';
    this.playing = false;
    this.events.push({ kind: 'final' });
    this.settled = settle(this, quit || this.dry);
  }

  view(): FcView {
    const b = loadBook();
    return {
      phase: this.phase,
      home: { name: this.own.name, color: this.own.color, goals: this.home.goals },
      away: { name: this.opp.name, color: this.opp.color, goals: this.away.goals },
      left: this.left,
      charge: this.charge,
      flash: this.flash,
      call: this.callText,
      scorers: this.scorers.slice(),
      settled: this.settled,
      record: { played: b.played, wins: b.wins, goals: b.goals },
      ground: this.pitch.name ? `${this.pitch.name} · ${this.pitch.n === 7 ? 'SEVEN' : 'FIVE'}-A-SIDE` : 'THE CAGE · FIVE-A-SIDE',
      n: this.pitch.n,
      comp: this.comp || undefined,
      pens: this.pens ? { ...this.pens, us: this.pens.us.slice(), them: this.pens.them.slice() } : undefined,
    };
  }
  /** (settle) the city's own reaction to the result. */
  settledBy(s: FcSettled) {
    this.onSettled?.(s, this);
  }
  /** Your goals this match. */
  mine() {
    return this.scorers.filter((s) => s.side === 'home' && s.name === this.me.name).length;
  }
}

/**
 * The AI's liveliness, measured: `minutes` of play of the nine (thirteen on the stadium's pitch: `on`) with you stood
 * off the ball by the side fence, run dry
 * (nothing kept), the goals played on (no first to three); the lads' shots, passes and goals a minute of play.
 */
export function fcSimRate(minutes = 6, squad?: { id: string; name: string }[], on: FcPitch = CAGE_PITCH) {
  const lads = squad ?? Array.from({ length: 2 * on.n - 1 }, (_, k) => ({ id: `lad${k}`, name: `LAD ${k}` }));
  const dt = 1 / 60;
  let shots = 0;
  let passes = 0;
  let goals = 0;
  let play = 0;
  while (play < minutes * 60) {
    const m = new FcMatch(lads, { id: 'you', name: 'YOU' }, { dry: true, pitch: on });
    const me: FcMe = { x: -2, z: PW - 2, heading: 0, kick: false };
    while (m.left > 0.1 && play < minutes * 60) {
      if (m.placeMe) {
        me.x = m.placeMe.x;
        me.z = PW - 2;
        m.placeMe = null;
      }
      const was = m.home.goals + m.away.goals;
      m.step(dt, me);
      if (m.phase === 'play') play += dt;
      if (m.home.goals + m.away.goals > was) {
        goals++;
        m.home.goals = m.away.goals = 0;
      }
      m.events.length = 0;
    }
    shots += m.stats.shots;
    passes += m.stats.passes;
  }
  const per = (n: number) => +((n * 60) / play).toFixed(2);
  return { minutes: +(play / 60).toFixed(1), shotsPerMin: per(shots), passesPerMin: per(passes), goalsPerMin: per(goals) };
}

export const clock = (s: number) => `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;

function settle(m: FcMatch, quit: boolean): FcSettled {
  const us = m.home.goals;
  const them = m.away.goals;
  const mine = m.mine();
  if (quit) return { result: 'quit', us, them, mine, lines: ['WALKED OFF'] };
  const b = loadBook();
  // (a cup tie level: the shootout settles it)
  const pens = us === them ? m.pensScore() : null;
  const pensLine = pens ? ` (${pens[0]}-${pens[1]} PENS)` : '';
  const result = us > them || (pens && pens[0] > pens[1]) ? 'win' : us === them && !pens ? 'draw' : 'loss';
  b.played++;
  b.goals += mine;
  if (result === 'win') b.wins++;
  else if (result === 'draw') b.draws++;
  const lines = [`${m.own.name} · ${result === 'win' ? 'WON' : result === 'draw' ? 'DREW' : 'LOST'} ${us}-${them}${pensLine}`];
  if (mine > 0) lines.push(mine === 1 ? 'ON THE SCORESHEET' : `${mine} GOALS`);
  saveBook();
  const s: FcSettled = { result, us, them, mine, lines, ...(pens ? { pens } : {}) };
  m.settledBy(s);
  return s;
}
