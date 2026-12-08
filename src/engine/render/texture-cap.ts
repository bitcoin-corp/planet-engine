import * as THREE from 'three';

/**
 * TEXTURE MEMORY ON PHONES. A phone tab is killed for memory long before a desktop's is. Here an image texture bigger
 * than `max` on a side is drawn down to it once (the same picture shared by many textures, drawn once) before it goes to
 * the GPU: a sixteenth of the memory for a 2048 px picture at 512. Only pictures (an <img> or an ImageBitmap): canvases
 * (signs, screens, the map) are drawn by the game and left as they are.
 */
const small = new WeakMap<object, HTMLCanvasElement>();
const done = new WeakSet<THREE.Texture>();

const isPicture = (im: unknown): im is HTMLImageElement | ImageBitmap =>
  (typeof HTMLImageElement !== 'undefined' && im instanceof HTMLImageElement) || (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap);

/** Cap one texture's picture at `max` px a side. True if it was drawn down. */
export function capTexture(t: THREE.Texture, max: number): boolean {
  if (done.has(t)) return false;
  const im = t.image as unknown;
  if (!isPicture(im)) return false;
  const w = (im as HTMLImageElement).naturalWidth || im.width;
  const h = (im as HTMLImageElement).naturalHeight || im.height;
  // (an <img> not loaded yet: looked at again next time)
  if (!w || !h) return false;
  done.add(t);
  if (w <= max && h <= max) return false;
  let c = small.get(im);
  if (!c) {
    const k = max / Math.max(w, h);
    c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(w * k));
    c.height = Math.max(1, Math.floor(h * k));
    const g = c.getContext('2d');
    if (!g) return false;
    g.imageSmoothingQuality = 'high';
    g.drawImage(im, 0, 0, c.width, c.height);
    // (whose picture it was, for a texture-memory breakdown)
    const src = (im as HTMLImageElement).src;
    if (src) c.dataset.src = src.split('/').slice(-2).join('/');
    small.set(im, c);
  }
  // (an ImageBitmap ignores flipY, so it was uploaded as it is: the canvas must be too)
  if (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap) t.flipY = false;
  // (already up on the GPU at its full size? Let that go first: a smaller picture uploaded into the old storage lands in
  // its corner, with a shrunken copy over the rest)
  t.dispose();
  t.image = c;
  t.needsUpdate = true;
  return true;
}

/** Every material's textures under `root` capped (see above). How many were drawn down. */
export function capTextures(root: THREE.Object3D, max: number): number {
  let n = 0;
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mt of Array.isArray(m) ? m : [m])
      for (const v of Object.values(mt)) if (v && (v as THREE.Texture).isTexture && capTexture(v as THREE.Texture, max)) n++;
  });
  return n;
}
