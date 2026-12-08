/**
 * The phone's size, CSS px, for a window vw x vh: up to 350 px wide (88% of a narrow screen), and tall enough to use but
 * never past the screen (88% of a desktop's height up to 660 px, 58% of a phone's up to 620, 94% of a short landscape
 * screen). Phone.tsx sizes itself from this.
 */
export function phoneSize(vw: number, vh: number): { w: number; h: number } {
  const w = Math.min(0.88 * vw, 350);
  const short = vh <= 500 && vw < 1024;
  const h = short ? 0.94 * vh : vw >= 640 ? Math.min(0.88 * vh, 660) : Math.min(0.58 * vh, 620);
  return { w, h };
}

/** The phone's shape (width over height) in a window vw x vh. */
export function phoneAspect(vw: number, vh: number): number {
  const s = phoneSize(vw, vh);
  return s.w / s.h;
}
