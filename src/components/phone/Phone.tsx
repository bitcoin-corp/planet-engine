'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { phoneSize } from './phone-size';
import { useDrag } from './useDrag';

/**
 * THE PHONE: the engine's in-game phone, a frame and a home screen of apps, with nothing in it of its own. The engine
 * gives it a few apps (online, wallet, settings); a city adds its own by passing them in (a map, a mission list, a shop).
 * Drag it by its status bar; double-click the bar to put it back. P opens and closes it.
 */
export interface PhoneApp {
  id: string;
  name: string;
  /** One or two letters on the icon. */
  glyph: string;
  color: string;
  render: () => ReactNode;
}

export function Phone({ apps, open, onClose }: { apps: PhoneApp[]; open: boolean; onClose: () => void }) {
  const [app, setApp] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 320, h: 600 });
  const el = useRef<HTMLDivElement>(null);
  const { style, grip } = useDrag('phone', el);
  useEffect(() => {
    const fit = () => setSize(phoneSize(window.innerWidth, window.innerHeight));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  if (!open) return null;
  const cur = apps.find((a) => a.id === app) ?? null;
  return (
    <div ref={el} className="phone" style={{ width: size.w, height: size.h, ...style }} {...grip()}>
      <div className="phone-bar" data-drag-grip>
        <span>{cur ? cur.name : 'HOME'}</span>
        <span className="phone-bar-buttons">
          {cur && (
            <button type="button" onClick={() => setApp(null)} aria-label="Home">
              ◂
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close the phone">
            ×
          </button>
        </span>
      </div>
      <div className="phone-screen" data-drag-keep>
        {cur ? (
          cur.render()
        ) : (
          <div className="phone-grid">
            {apps.map((a) => (
              <button type="button" key={a.id} className="phone-app" onClick={() => setApp(a.id)}>
                <span className="phone-icon" style={{ background: a.color }}>
                  {a.glyph}
                </span>
                <span>{a.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
