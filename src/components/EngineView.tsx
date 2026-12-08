'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Engine, type EngineHud } from '@/engine/engine';
import type { City } from '@/engine/world/city';
import { Hud } from './Hud';
import { Phone, type PhoneApp } from './phone/Phone';
import { WalletApp } from './WalletApp';

/**
 * A city on the page: the canvas, the engine running it, the HUD and the phone. `apps`: the city's own phone apps, after
 * the engine's. The relay comes from NEXT_PUBLIC_RELAY_URL (empty: single player).
 */
export function EngineView({ city, apps = [] }: { city: City; apps?: PhoneApp[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const [hud, setHud] = useState<EngineHud | null>(null);
  const [phone, setPhone] = useState(false);
  const [nick, setNick] = useState('PLAYER');

  useEffect(() => {
    if (!canvas.current) return;
    // (?at=x,z,heading: start somewhere else, for checking a spot)
    const at = new URLSearchParams(window.location.search).get('at')?.split(',').map(Number);
    const start = at && at.length >= 2 && at.every(Number.isFinite) ? { x: at[0], z: at[1], heading: at[2] ?? 0 } : undefined;
    const e = new Engine(canvas.current, city, { relayUrl: process.env.NEXT_PUBLIC_RELAY_URL ?? '', nick: 'PLAYER', at: start, onHud: setHud });
    engine.current = e;
    const onKey = (k: KeyboardEvent) => {
      const t = k.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (k.code === 'KeyP') setPhone((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      e.dispose();
      engine.current = null;
    };
  }, [city]);

  const all = useMemo<PhoneApp[]>(
    () => [
      {
        id: 'online',
        name: 'Online',
        glyph: 'ON',
        color: '#2e7d32',
        render: () => (
          <div className="app-pad">
            <p>{process.env.NEXT_PUBLIC_RELAY_URL ? 'Your name, as other players see it:' : 'Single player: set NEXT_PUBLIC_RELAY_URL and run the relay to play together.'}</p>
            <input
              className="app-input"
              value={nick}
              maxLength={16}
              onChange={(ev) => setNick(ev.target.value)}
              onBlur={() => engine.current?.setNick(nick)}
            />
          </div>
        ),
      },
      { id: 'wallet', name: 'Wallet', glyph: 'W', color: '#f9a825', render: () => <WalletApp originator={typeof window === 'undefined' ? undefined : window.location.host} /> },
      {
        id: 'about',
        name: 'About',
        glyph: 'i',
        color: '#455a64',
        render: () => (
          <div className="app-pad">
            <p>
              {city.name} on Planet Engine. Open BSV License: free to use, modify and sell on the BSV blockchain. See LICENSE and
              THIRD_PARTY_NOTICES.md.
            </p>
          </div>
        ),
      },
      ...apps,
    ],
    [apps, city.name, nick],
  );

  return (
    <div className="stage">
      <canvas ref={canvas} className="stage-canvas" />
      <Hud h={hud} />
      <Phone apps={all} open={phone} onClose={() => setPhone(false)} />
    </div>
  );
}
