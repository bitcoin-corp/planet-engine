'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type RefObject } from 'react';

/*
 * A HUD PIECE YOU CAN DRAG (the phone, or any card a city adds). Drag it by its grip; a double-click on the grip puts it
 * back where it started. Where it is, its top left on the screen, is kept in this browser (localStorage
 * `planet:card:<id>`, x and y), kept on the screen while dragging and when it grows, and forgotten on a window resize
 * that would leave it off the screen.
 *  - A press on a button, a slider or a [data-drag-keep] part (the phone's screen) is theirs, not a drag; a
 *    [data-drag-grip] inside one of those (the phone's status bar) is a grip again. `through`: a press on a button may
 *    start a drag too; a press that doesn't move still clicks it, one that drags doesn't.
 *  - A grip's presses stop at it: a drag never turns the camera and never touches the keys (the press is
 *    default-prevented, so nothing is focused).
 *  - Moved, it's placed absolutely (left/top, its centring transform off).
 */

export interface Kept {
  x?: number;
  y?: number;
  folded?: boolean;
}

export const readKept = (id: string): Kept => {
  try {
    const v = JSON.parse(localStorage.getItem(`planet:card:${id}`) ?? '{}') as Kept;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
};
/** What's kept for it, changed by `patch` (an undefined field is dropped). */
export const keepPatch = (id: string, patch: Kept) => {
  try {
    const k: Kept = { ...readKept(id), ...patch };
    for (const f of Object.keys(k) as (keyof Kept)[]) if (k[f] === undefined) delete k[f];
    localStorage.setItem(`planet:card:${id}`, JSON.stringify(k));
  } catch {
    // (no storage: this visit only)
  }
};

/** Inside the screen, a few px in from each edge. */
function clamp(x: number, y: number, w: number, h: number) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  return { x: Math.round(Math.max(4, Math.min(W - w - 4, x))), y: Math.round(Math.max(4, Math.min(H - h - 4, y))) };
}

const KEEP = 'input, select, textarea, label, [data-drag-keep], [data-card-keep], [data-card-fold]';
const PRESS = 'button, a, [role=button]';

/** A press on `t` inside the grip `cur` may drag it. */
function gripOk(t: HTMLElement | null, cur: HTMLElement, through: boolean) {
  if (!t) return false;
  const k = t.closest(through ? KEEP : `${KEEP}, ${PRESS}`);
  if (!k || k === cur || !cur.contains(k)) return true;
  const g = t.closest('[data-drag-grip]');
  return !!g && g !== k && k.contains(g);
}

type Pos = { x: number; y: number };

/*
 * THE LAST ONE TOUCHED ON TOP: whichever draggable piece you last pressed sits over the others, at TOP_Z.
 */
export const TOP_Z = 36;
let topId: string | null = null;
const topSubs = new Set<() => void>();
const raise = (id: string) => {
  if (topId === id) return;
  topId = id;
  for (const f of topSubs) f();
};
const subTop = (f: () => void) => {
  topSubs.add(f);
  return () => {
    topSubs.delete(f);
  };
};

export function useDrag(id: string, el: RefObject<HTMLElement | null>, { off = false, through = false }: { off?: boolean; through?: boolean } = {}) {
  const [pos, setPos] = useState<Pos | null>(null);
  const posRef = useRef<Pos | null>(null);
  posRef.current = pos;
  // (read after mounting: the server's page and the first paint agree, then it goes where it was left)
  useLayoutEffect(() => {
    const k = readKept(id);
    setPos(typeof k.x === 'number' && typeof k.y === 'number' ? { x: k.x, y: k.y } : null);
  }, [id]);
  const moved = !!pos && !off;
  const top = useSyncExternalStore(subTop, () => topId === id, () => false) && !off;
  // (the element itself, looked at after each render: a piece may come and go, and comes back where it was)
  const [node, setNode] = useState<HTMLElement | null>(null);
  // (on purpose after every render, and it only sets state when the element changed: no loop)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (el.current !== node) setNode(el.current);
  });
  const home = useCallback(() => {
    setPos(null);
    keepPatch(id, { x: undefined, y: undefined });
  }, [id]);

  // (its size, not its box: a piece may be scaled for a moment as it opens)
  const size = () => ({ w: el.current?.offsetWidth ?? 0, h: el.current?.offsetHeight ?? 0 });
  // A window resize that leaves it off the screen: back to where it started
  useEffect(() => {
    if (!moved) return;
    const fit = () => {
      const p = posRef.current;
      const { w, h } = size();
      if (p && w && (p.x < 0 || p.y < 0 || p.x + w > window.innerWidth || p.y + h > window.innerHeight)) home();
    };
    // (not on mounting: it may be taller for a moment as it opens; the ResizeObserver below keeps it on the screen then)
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moved, node, home]);
  // It grows where it was put: kept on the screen, moved in as far as it has to
  useEffect(() => {
    const e = node;
    if (!moved || !e || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setPos((p) => {
        if (!p) return p;
        const q = clamp(p.x, p.y, e.offsetWidth, e.offsetHeight);
        return q.x === p.x && q.y === p.y ? p : q;
      });
    });
    ro.observe(e);
    return () => ro.disconnect();
  }, [moved, node]);

  const drag = useRef<{ id: number; x0: number; y0: number; left: number; top: number; went: boolean } | null>(null);
  /** Just dragged: the click that follows the let-go isn't a press on what's under it. */
  const dragged = useRef(false);
  // A tap waits a moment to see it isn't the first of a double-click
  const tapT = useRef(0);
  useEffect(() => () => window.clearTimeout(tapT.current), []);

  const grip = ({ onTap, noTouch = false }: { onTap?: () => void; noTouch?: boolean } = {}) => ({
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      if (off) return;
      // (any press on it, a button's too, brings it to the top)
      raise(id);
      if (e.button !== 0 || (noTouch && e.pointerType === 'touch')) return;
      const t = e.target as HTMLElement;
      if (!gripOk(t, e.currentTarget, through)) return;
      // (on a scrolling part's scrollbar: the scrollbar's)
      if (t.clientWidth && e.nativeEvent.offsetX > t.clientWidth) return;
      e.stopPropagation();
      e.preventDefault();
      const p = posRef.current;
      const r = el.current?.getBoundingClientRect();
      drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, left: moved && p ? p.x : (r?.left ?? 0), top: moved && p ? p.y : (r?.top ?? 0), went: false };
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      e.stopPropagation();
      if (!d.went) {
        if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
        d.went = true;
        // (held from here on, so the world under it never sees the pointer; not before, so a plain click still lands)
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // (the pointer's already gone: the drag just doesn't capture)
        }
      }
      const { w, h } = size();
      setPos(clamp(d.left + e.clientX - d.x0, d.top + e.clientY - d.y0, w, h));
    },
    onPointerUp: (e: RPointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      e.stopPropagation();
      drag.current = null;
      if (d.went) {
        const p = posRef.current;
        if (p) keepPatch(id, { x: p.x, y: p.y });
        dragged.current = true;
        window.setTimeout(() => (dragged.current = false), 0);
      } else if (onTap) {
        window.clearTimeout(tapT.current);
        tapT.current = window.setTimeout(onTap, 250);
      }
    },
    onPointerCancel: (e: RPointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      drag.current = null;
      const p = posRef.current;
      if (d.went && p) keepPatch(id, { x: p.x, y: p.y });
    },
    onClickCapture: (e: RMouseEvent<HTMLElement>) => {
      if (!dragged.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
    onDoubleClick: (e: RMouseEvent<HTMLElement>) => {
      if (off || !gripOk(e.target as HTMLElement, e.currentTarget, through)) return;
      e.stopPropagation();
      window.clearTimeout(tapT.current);
      home();
    },
  });

  // (--drag-y: its top, for a part that sizes itself to the room under it)
  const style: CSSProperties | undefined =
    moved && pos ? ({ position: 'absolute', left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', transform: 'none', translate: 'none', '--drag-y': `${pos.y}px`, ...(top ? { zIndex: TOP_Z } : {}) } as CSSProperties) : top ? { zIndex: TOP_Z } : undefined;
  /** `top`: the last piece touched. */
  return { moved, style, home, grip, top };
}
