import * as THREE from 'three';
import { DEFAULT_LOOK, Mannequin } from '../../engine/character/mannequin';
import { Gait } from '../../engine/character/walk-cycle';
import type { GameModule, ModuleContext, ModuleHud } from '../../engine/modules/types';
import type { Box } from '../../engine/world/solids';
import { BALL_R, clock, FcMatch, type FcPlayer, GD, GH, GW, HL, HW, PITCH_UNIT, TEAMS } from './sim';

/**
 * THE FOOTBALL MODULE: a fenced five-a-side cage in the city, on the football sim (sim.ts). Walk in and there's a ball to
 * knock about; E starts a match (you up front for HOME, four team-mates and five opponents run by the sim's AI), first to
 * three or three minutes. K kicks (hold it to strike harder), SHIFT sprints with the ball.
 *
 * The sim works in its own pitch units; this module maps them to metres (PITCH_UNIT) round its anchor, with the pitch's
 * length along world x. Everything else (the players' brains, the ball's physics, the rules) is the sim's.
 *
 *   new FootballModule({ x: 0, z: 120 })   // in a City's modules()
 */
const U = PITCH_UNIT;
/** The other nine in a match: plain made-up first names, nobody in particular. */
const SQUAD = ['ASH', 'JUNO', 'REMY', 'KAI', 'NOVA', 'ROWAN', 'QUINN', 'SKY', 'RIVER'].map((name, i) => ({ id: `p${i}`, name }));
const GATE = 1.6;

export class FootballModule implements GameModule {
  readonly id = 'football';
  readonly name = 'THE CAGE';
  readonly anchor: { x: number; z: number; radius: number };
  private match = new FcMatch(null, { id: 'me', name: 'YOU' });
  private readonly bodies = new Map<FcPlayer, { m: Mannequin; gait: Gait }>();
  private ball: THREE.Mesh | null = null;
  private root: THREE.Group | null = null;
  private kickHeld = false;

  constructor(at: { x: number; z: number }) {
    // (the cage's half-diagonal and a little: the module's "at the pitch")
    this.anchor = { x: at.x, z: at.z, radius: Math.hypot((HL + GD) * U, HW * U) + 6 };
  }

  private w(px: number, pz: number): [number, number] {
    return [this.anchor.x + px * U, this.anchor.z + pz * U];
  }

  init(ctx: ModuleContext) {
    this.root = ctx.root;
    const g = ctx.ground(this.anchor.x, this.anchor.z);
    ctx.root.position.set(this.anchor.x, g, this.anchor.z);
    const L = HL * U;
    const W = HW * U;
    const D = GD * U;
    // The turf and its lines
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(2 * (L + D) + 2, 2 * W + 2), new THREE.MeshStandardMaterial({ color: '#2f8f3a', roughness: 0.95 }));
    turf.rotation.x = -Math.PI / 2;
    turf.position.y = 0.02;
    turf.receiveShadow = true;
    ctx.root.add(turf);
    const line = new THREE.MeshBasicMaterial({ color: '#f4f4f4' });
    const strip = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), line);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.03, z);
      ctx.root!.add(m);
    };
    const t = 0.08;
    strip(0, W, 2 * L, t);
    strip(0, -W, 2 * L, t);
    strip(L, 0, t, 2 * W);
    strip(-L, 0, t, 2 * W);
    strip(0, 0, t, 2 * W);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.4 + t, 48), line);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    ctx.root.add(ring);
    for (const s of [-1, 1]) {
      strip(s * (L - 3), 0, t, 6);
      strip(s * (L - 1.5), 3, 3, t);
      strip(s * (L - 1.5), -3, 3, t);
    }
    // The goals: posts, bar and a net
    const post = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
    const net = new THREE.MeshBasicMaterial({ color: '#dddddd', wireframe: true, transparent: true, opacity: 0.5 });
    const gw = GW * U;
    const gh = GH * U;
    for (const s of [-1, 1]) {
      for (const z of [-gw, gw]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, gh, 10), post);
        p.position.set(s * L, gh / 2, z);
        p.castShadow = true;
        ctx.root.add(p);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2 * gw, 10), post);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(s * L, gh, 0);
      ctx.root.add(bar);
      const box = new THREE.Mesh(new THREE.BoxGeometry(D, gh, 2 * gw, 3, 3, 6), net);
      box.position.set(s * (L + D / 2), gh / 2, 0);
      ctx.root.add(box);
    }
    // The cage: a see-through fence round it, with a gate in the near side
    const fence = new THREE.MeshStandardMaterial({ color: '#9aa4ad', metalness: 0.6, roughness: 0.5, transparent: true, opacity: 0.28, side: THREE.DoubleSide });
    const H = 4;
    const panel = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), fence);
      m.position.set(x, H / 2, z);
      ctx.root!.add(m);
    };
    const X = L + D;
    const half = (X - GATE) / 2;
    panel(0, W + 0.1, 2 * X, 0.08);
    panel(-(GATE + half), -W - 0.1, 2 * half, 0.08);
    panel(GATE + half, -W - 0.1, 2 * half, 0.08);
    panel(X + 0.1, 0, 0.08, 2 * W);
    panel(-X - 0.1, 0, 0.08, 2 * W);
    const ax = this.anchor.x;
    const az = this.anchor.z;
    const boxes: Box[] = [
      { x0: ax - X, z0: az + W, x1: ax + X, z1: az + W + 0.25, h: H },
      { x0: ax - X, z0: az - W - 0.25, x1: ax - GATE, z1: az - W, h: H },
      { x0: ax + GATE, z0: az - W - 0.25, x1: ax + X, z1: az - W, h: H },
      { x0: ax + X, z0: az - W, x1: ax + X + 0.25, z1: az + W, h: H },
      { x0: ax - X - 0.25, z0: az - W, x1: ax - X, z1: az + W, h: H },
    ];
    ctx.solids.add(this.id, boxes);
    this.ball = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R * U * 1.6, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, flatShading: true }));
    this.ball.castShadow = true;
    ctx.root.add(this.ball);
    this.sync();
  }

  /** Bodies for every sim player but you (you're the engine's own player). */
  private sync() {
    const live = new Set<FcPlayer>();
    for (const team of [this.match.home, this.match.away]) {
      const kit = TEAMS[team.side];
      for (const p of team.players) {
        if (p === this.match.me) continue;
        live.add(p);
        if (!this.bodies.has(p)) {
          const m = new Mannequin({ ...DEFAULT_LOOK, top: p.role === 'keeper' ? '#222222' : kit.kit, pants: '#f0f0f0', accent: kit.color, head: 'bald' });
          this.root!.add(m.root);
          this.bodies.set(p, { m, gait: new Gait() });
        }
      }
    }
    for (const [p, b] of this.bodies) {
      if (live.has(p)) continue;
      this.root!.remove(b.m.root);
      b.m.dispose();
      this.bodies.delete(p);
    }
  }

  private start(squad: boolean) {
    this.match = new FcMatch(squad ? SQUAD : null, { id: 'me', name: 'YOU' });
    this.sync();
  }

  step(ctx: ModuleContext, dt: number) {
    const p = ctx.player;
    if (p.driving) return;
    const m = this.match;
    if (ctx.keys.pressed('KeyE')) {
      if (m.phase === 'kickabout') this.start(true);
      else if (m.phase === 'done') this.start(false);
    }
    const kick = ctx.keys.down('KeyK');
    this.kickHeld = kick;
    m.step(dt, {
      x: (p.x - this.anchor.x) / U,
      z: (p.z - this.anchor.z) / U,
      heading: p.heading,
      kick,
      sprint: ctx.keys.down('ShiftLeft', 'ShiftRight'),
    });
    if (m.placeMe) {
      const [x, z] = this.w(m.placeMe.x, m.placeMe.z);
      ctx.placePlayer(x, z, m.placeMe.heading);
      m.placeMe = null;
    }
    for (const e of m.events) if (e.kind === 'goal' && m.phase !== 'kickabout') ctx.toast(e.side === 'home' ? 'GOAL!' : 'THEY SCORE');
    m.events.length = 0;
  }

  frame(_ctx: ModuleContext, dt: number) {
    const m = this.match;
    if (this.ball) this.ball.position.set(m.ball.x * U, m.ball.y * U, m.ball.z * U);
    for (const [p, b] of this.bodies) {
      const speed = Math.hypot(p.vx, p.vz) * U;
      b.m.apply(b.gait.step(speed, dt), Math.min(1, dt * 14));
      b.m.tilt = b.gait.tilt;
      b.m.place(p.x * U, 0, p.z * U, p.heading);
    }
  }

  leave() {
    // (walked off mid-match: it's abandoned, back to a kickabout)
    if (this.match.phase !== 'kickabout') {
      this.match.end(true);
      this.start(false);
    }
  }

  hud(): ModuleHud | null {
    const v = this.match.view();
    if (v.phase === 'kickabout') return { title: v.ground, lines: ['A ball to knock about.'], hint: 'E  START A FIVE-A-SIDE · K  KICK (HOLD = HARDER) · SHIFT  SPRINT' };
    const lines = [`${v.home.name} ${v.home.goals} - ${v.away.goals} ${v.away.name}`, clock(v.left)];
    if (v.flash) lines.push(v.flash.text);
    else if (v.call) lines.push(v.call);
    if (v.phase === 'done') return { title: 'FULL TIME', lines: [lines[0], ...(v.settled?.lines ?? [])], hint: 'E  BACK TO THE KICKABOUT' };
    return { title: v.ground, lines, hint: this.kickHeld && v.charge !== null ? `POWER ${Math.round(v.charge * 100)}%` : 'K  KICK / TACKLE · SHIFT  SPRINT' };
  }

  dispose(ctx: ModuleContext) {
    for (const b of this.bodies.values()) b.m.dispose();
    this.bodies.clear();
    ctx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | undefined;
      mat?.dispose();
    });
  }
}
