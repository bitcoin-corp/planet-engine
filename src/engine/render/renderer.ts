import * as THREE from 'three';
import type { CityLook } from '../world/city';
import { Adaptive } from './adaptive';
import { Pace } from './pace';
import { Perf } from './perf';

/**
 * THE RENDERER: one WebGLRenderer set up the way a street wants it (ACES tone mapping, sRGB out, soft shadows from one
 * sun that follows the player), the city's sky, fog and light, and the quality ladder (adaptive.ts) wired to the things
 * that cost the most. URL switches: ?quality=N forces N rungs off, ?perf=1 times the frame's parts (window.__perf()).
 *
 * The rungs, cheapest to lose first: the pixel ratio over 1.5, half the shadow map, the shadows, and (only when the
 * frames are really slow) a smaller frame than the screen.
 */
const SHADOW_SPAN = 60;

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  readonly ambient: THREE.HemisphereLight;
  readonly adaptive: Adaptive;
  readonly pace = new Pace();
  readonly perf: Perf;
  private maxRatio = 2;
  private scale = 1;
  private w = 1;
  private h = 1;

  constructor(canvas: HTMLCanvasElement, look: CityLook) {
    const lite = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(look.sky);
    this.scene.fog = new THREE.FogExp2(look.fog, look.fogDensity);
    this.ambient = new THREE.HemisphereLight(look.sky, look.ambient, look.ambientIntensity);
    this.scene.add(this.ambient);
    this.sun = new THREE.DirectionalLight(look.sun, look.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -SHADOW_SPAN;
    c.right = c.top = SHADOW_SPAN;
    c.near = 1;
    c.far = 260;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.maxRatio = lite ? 1.5 : 2;
    const shadowSize = (n: number) => {
      this.sun.shadow.mapSize.set(n, n);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    };
    this.adaptive = new Adaptive([
      { name: 'ratio', set: (on) => this.setRatio(on ? (lite ? 1.5 : 2) : 1.25) },
      { name: 'shadow-size', set: (on) => shadowSize(on ? 2048 : 1024) },
      { name: 'shadows', set: (on) => (this.sun.castShadow = on) },
      { name: 'small-frame', set: (on) => this.setScale(on ? 1 : 0.75), slow: 40, quick: 26 },
    ]);
    const params = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
    const q = params?.get('quality');
    if (q !== null && q !== undefined && Number.isFinite(Number(q))) this.adaptive.set(Number(q));
    this.perf = new Perf(params?.get('perf') === '1');
    if (this.perf.on && typeof window !== 'undefined') (window as unknown as { __perf: () => unknown }).__perf = () => this.perf.report();
  }

  private setRatio(r: number) {
    this.maxRatio = r;
    this.apply();
  }

  private setScale(s: number) {
    this.scale = s;
    this.apply();
  }

  private apply() {
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(dpr, this.maxRatio) * this.scale);
    this.renderer.setSize(this.w, this.h, false);
  }

  resize(w: number, h: number, camera: THREE.PerspectiveCamera) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.apply();
    camera.aspect = this.w / this.h;
    camera.updateProjectionMatrix();
  }

  /** Keep the sun's shadow box round (x, z), snapped to its texels so the shadows don't crawl as you move. */
  follow(x: number, z: number) {
    const step = (SHADOW_SPAN * 2) / this.sun.shadow.mapSize.x;
    const sx = Math.round(x / step) * step;
    const sz = Math.round(z / step) * step;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + 60, 110, sz + 40);
  }

  render(camera: THREE.Camera) {
    this.renderer.render(this.scene, camera);
  }

  dispose() {
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
  }
}
