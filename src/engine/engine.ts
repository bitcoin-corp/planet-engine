import { FollowCamera } from './camera/follow-camera';
import { Walker } from './character/controller';
import { DEFAULT_LOOK, Mannequin, type Look } from './character/mannequin';
import { Gait } from './character/walk-cycle';
import { Keys } from './input/keys';
import { ModuleHost } from './modules/host';
import type { ModuleHud, PlayerView } from './modules/types';
import { NetClient, type NetStatus } from './net/client';
import { HITCH_MS } from './render/adaptive';
import { Renderer } from './render/renderer';
import { CarMesh } from './vehicle/car-mesh';
import type { DriftView } from './vehicle/drift';
import { Vehicle } from './vehicle/vehicle';
import type { City } from './world/city';
import { Solids } from './world/solids';
import { Streamer } from './world/streamer';

/**
 * THE ENGINE: one running city. It owns the loop (fixed 1/60 s steps under a paced, adaptive frame), the renderer, the
 * chunk streaming, the player (on foot or in a car), the city's cars, its game modules and the network.
 *
 *   const engine = new Engine(canvas, city, { relayUrl, nick, onHud })
 *   engine.dispose()   when the page goes
 *
 * Keys: WASD / arrows move or drive, SHIFT sprints, SPACE jumps (handbrake in a car), E gets in and out of a car.
 * Drag to look round, wheel to zoom. Modules add their own keys (shown on the HUD).
 */
export interface EngineOptions {
  /** The relay's WebSocket URL. Empty: single player. */
  relayUrl?: string;
  nick?: string;
  look?: Look;
  /** Start here instead of the city's spawn (EngineView reads ?at=x,z,heading for checks). */
  at?: { x: number; z: number; heading: number };
  /** About ten times a second: what the HUD shows. */
  onHud?: (h: EngineHud) => void;
}

export interface EngineHud {
  fps: number;
  quality: string[];
  driving: boolean;
  /** km/h in a car, on foot m/s x 3.6 as well. */
  speed: number;
  /** A car near enough to get in. */
  nearCar: boolean;
  drift: DriftView | null;
  module: (ModuleHud & { id: string }) | null;
  net: NetStatus;
  others: number;
  toast: string | null;
  chunks: number;
}

const STEP = 1 / 60;
const MAX_STEPS = 8;
const ENTER_M = 3.6;

interface Car {
  v: Vehicle;
  mesh: CarMesh;
}

interface Other {
  body: Mannequin;
  gait: Gait;
  car: CarMesh | null;
}

export class Engine {
  readonly r: Renderer;
  readonly solids = new Solids();
  readonly keys = new Keys();
  readonly walker: Walker;
  readonly body: Mannequin;
  readonly cam: FollowCamera;
  readonly cars: Car[] = [];
  private readonly gait = new Gait();
  private readonly streamer: Streamer;
  private readonly modules: ModuleHost;
  private readonly net: NetClient;
  private readonly others = new Map<string, Other>();
  private readonly ground: (x: number, z: number) => number;
  private readonly player: PlayerView = { x: 0, z: 0, y: 0, heading: 0, speed: 0, driving: false };
  private driving: Car | null = null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private hudAt = 0;
  private frames = 0;
  private fpsAt = 0;
  private fps = 0;
  private toastText: string | null = null;
  private toastUntil = 0;
  private readonly onResize: () => void;
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    readonly city: City,
    private readonly opts: EngineOptions = {},
  ) {
    this.r = new Renderer(canvas, city.look);
    this.ground = city.ground ? (x, z) => city.ground!(x, z) : () => 0;
    this.walker = new Walker(this.solids, this.ground);
    this.body = new Mannequin(opts.look ?? DEFAULT_LOOK);
    this.r.scene.add(this.body.root);
    this.cam = new FollowCamera(canvas, 1);
    this.streamer = new Streamer(city, this.r.scene, this.solids);
    const s = opts.at ?? city.spawn();
    this.walker.place(s.x, s.z, s.heading);
    this.syncPlayer();
    // (the first chunks before the first frame: the player isn't stood in the void)
    this.streamer.budget = 64;
    this.streamer.update(s.x, s.z);
    this.streamer.budget = 2;
    for (const c of city.vehicles?.() ?? []) {
      const v = new Vehicle(undefined, this.solids);
      v.place(c.x, c.z, c.heading);
      const mesh = new CarMesh(c.color);
      this.r.scene.add(mesh.root);
      this.cars.push({ v, mesh });
    }
    this.modules = new ModuleHost(city.modules?.() ?? [], {
      scene: this.r.scene,
      solids: this.solids,
      keys: this.keys,
      player: this.player,
      placePlayer: (x, z, h) => {
        if (this.driving) this.leaveCar();
        this.walker.place(x, z, h);
        this.syncPlayer();
      },
      ground: this.ground,
      toast: (t) => this.toast(t),
    });
    this.net = new NetClient(opts.relayUrl ?? '', city.id, opts.nick ?? 'PLAYER');
    this.cam.snap(s.x, this.walker.feet, s.z, s.heading);
    this.onResize = () => this.r.resize(canvas.clientWidth, canvas.clientHeight, this.cam.camera);
    window.addEventListener('resize', this.onResize);
    this.onResize();
    this.raf = requestAnimationFrame(this.loop);
  }

  toast(text: string, s = 2.5) {
    this.toastText = text;
    this.toastUntil = performance.now() + s * 1000;
  }

  setNick(nick: string) {
    this.net.setNick(nick);
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (!this.r.pace.raf(now)) return;
    const wall = this.last ? now - this.last : 1000 / 60;
    this.last = now;
    this.r.perf.begin();
    if (wall < HITCH_MS) this.r.adaptive.frame(wall);
    this.r.pace.drawn(wall, this.r.adaptive.floor, now);
    const dt = Math.min(0.25, this.r.pace.dt(wall) / 1000);
    this.acc += dt;
    let n = 0;
    while (this.acc >= STEP && n < MAX_STEPS) {
      this.step(STEP);
      this.keys.endFrame();
      this.acc -= STEP;
      n++;
    }
    // (too far behind, a hitch or the tab away: drop the rest, don't spiral)
    if (n === MAX_STEPS) this.acc = 0;
    this.r.perf.lap('step');
    this.frame(dt, now);
    this.r.perf.lap('frame');
    this.r.render(this.cam.camera);
    this.r.perf.lap('render');
    this.r.perf.frame(wall);
    this.frames++;
    if (now - this.fpsAt > 1000) {
      this.fps = Math.round((this.frames * 1000) / (now - this.fpsAt));
      this.frames = 0;
      this.fpsAt = now;
    }
    if (now - this.hudAt > 100) {
      this.hudAt = now;
      this.emitHud(now);
    }
  };

  private nearestCar(): Car | null {
    let best: Car | null = null;
    let bd = ENTER_M;
    for (const c of this.cars) {
      const d = Math.hypot(c.v.x - this.walker.x, c.v.z - this.walker.z);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  private leaveCar() {
    const c = this.driving;
    if (!c) return;
    this.driving = null;
    // (out of the driver's door, the car's left: -r)
    const lx = Math.sin(c.v.a) * 1.6;
    const lz = -Math.cos(c.v.a) * 1.6;
    this.walker.place(c.v.x + lx, c.v.z + lz, c.v.a);
    this.cam.distance = 6.5;
  }

  private step(dt: number) {
    const k = this.keys;
    const mv = k.move();
    if (k.pressed('KeyE')) {
      if (this.driving) this.leaveCar();
      else {
        const c = this.nearestCar();
        if (c) {
          this.driving = c;
          this.cam.distance = 9;
        }
      }
    }
    for (const c of this.cars) {
      const mine = c === this.driving;
      c.v.step(mine ? { throttle: mv.y, steer: mv.x, handbrake: k.down('Space') } : { throttle: 0, steer: 0, handbrake: c.v.speed < 0.5 }, dt);
    }
    if (!this.driving) this.walker.step({ x: mv.x, y: mv.y, sprint: k.down('ShiftLeft', 'ShiftRight'), jump: k.pressed('Space') }, this.cam.yaw, dt);
    this.syncPlayer();
    this.modules.step(dt);
  }

  private syncPlayer() {
    const p = this.player;
    const c = this.driving;
    if (c) {
      p.x = c.v.x;
      p.z = c.v.z;
      p.y = this.ground(c.v.x, c.v.z);
      p.heading = c.v.a;
      p.speed = c.v.speed;
      p.driving = true;
      this.walker.x = c.v.x;
      this.walker.z = c.v.z;
    } else {
      p.x = this.walker.x;
      p.z = this.walker.z;
      p.y = this.walker.feet;
      p.heading = this.walker.heading;
      p.speed = this.walker.speed;
      p.driving = false;
    }
  }

  private frame(dt: number, now: number) {
    const p = this.player;
    this.streamer.update(p.x, p.z);
    for (const c of this.cars) c.mesh.update(c.v, this.ground(c.v.x, c.v.z), dt);
    this.body.root.visible = !this.driving;
    if (!this.driving) {
      this.body.apply(this.gait.step(this.walker.speed, dt), Math.min(1, dt * 14));
      this.body.tilt = this.gait.tilt;
      this.body.place(p.x, p.y, p.z, p.heading);
    }
    this.modules.frame(dt);
    this.cam.update(p.x, p.y, p.z, p.heading, p.speed, dt);
    this.r.follow(p.x, p.z);
    this.net.tick(now, [p.x, p.z, p.y - this.ground(p.x, p.z), p.heading, p.speed, p.driving ? 1 : 0]);
    this.drawOthers(now, dt);
  }

  private drawOthers(now: number, dt: number) {
    const seen = new Set<string>();
    for (const r of this.net.remotes(now)) {
      seen.add(r.id);
      let o = this.others.get(r.id);
      if (!o) {
        const hue = parseInt(r.id.slice(0, 6), 16) % 360;
        const body = new Mannequin({ ...DEFAULT_LOOK, top: `hsl(${hue} 70% 50%)`, head: 'beanie' });
        this.r.scene.add(body.root);
        o = { body, gait: new Gait(), car: null };
        this.others.set(r.id, o);
      }
      const [x, z, y, h, speed, car] = r.p;
      const g = this.ground(x, z);
      if (car) {
        if (!o.car) {
          o.car = new CarMesh('#8a8f98');
          this.r.scene.add(o.car.root);
        }
        o.car.root.visible = true;
        o.car.update({ x, z, a: h, roll: 0, pitch: 0, forward: speed, steerNow: 0 }, g, dt);
        o.body.root.visible = false;
      } else {
        if (o.car) o.car.root.visible = false;
        o.body.root.visible = true;
        o.body.apply(o.gait.step(speed, dt), Math.min(1, dt * 14));
        o.body.place(x, g + y, z, h);
      }
    }
    for (const [id, o] of this.others) {
      if (seen.has(id)) continue;
      this.r.scene.remove(o.body.root);
      o.body.dispose();
      if (o.car) {
        this.r.scene.remove(o.car.root);
        o.car.dispose();
      }
      this.others.delete(id);
    }
  }

  private emitHud(now: number) {
    if (!this.opts.onHud) return;
    if (this.toastText && now > this.toastUntil) this.toastText = null;
    const c = this.driving;
    this.opts.onHud({
      fps: this.fps,
      quality: this.r.adaptive.off(),
      driving: !!c,
      speed: Math.round((c ? Math.abs(c.v.forward) : this.walker.speed) * 3.6),
      nearCar: !c && !!this.nearestCar(),
      drift: c ? c.v.driftView() : null,
      module: this.modules.hud(),
      net: this.net.status,
      others: this.others.size,
      toast: this.toastText,
      chunks: this.streamer.count,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.net.close();
    this.modules.dispose();
    this.streamer.clear();
    for (const c of this.cars) c.mesh.dispose();
    for (const o of this.others.values()) {
      o.body.dispose();
      o.car?.dispose();
    }
    this.body.dispose();
    this.cam.dispose();
    this.keys.dispose();
    this.r.dispose();
  }
}
