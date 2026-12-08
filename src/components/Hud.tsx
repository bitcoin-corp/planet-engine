'use client';

import type { EngineHud } from '@/engine/engine';

/** The on-screen HUD: speed, the hint for E, a module's panel, the drift combo, a toast and the frame rate. */
export function Hud({ h }: { h: EngineHud | null }) {
  if (!h) return null;
  return (
    <div className="hud">
      <div className="hud-corner">
        <div>{h.fps} FPS{h.quality.length ? ` · low: ${h.quality.join(', ')}` : ''}</div>
        <div>
          {h.net === 'off' ? 'single player' : h.net === 'online' ? `online · ${h.others} near` : h.net} · {h.chunks} chunks
        </div>
      </div>
      {h.module && (
        <div className="hud-module">
          <div className="hud-title">{h.module.title}</div>
          {h.module.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
          {h.module.hint && <div className="hud-hint">{h.module.hint}</div>}
        </div>
      )}
      {h.drift && (
        <div className="hud-drift">
          {h.drift.flash ? (h.drift.flash.lost ? `${h.drift.flash.lost} · ${h.drift.flash.score}` : `+${h.drift.flash.score}`) : `DRIFT ${h.drift.combo} · ${h.drift.angle}°`}
        </div>
      )}
      {h.toast && <div className="hud-toast">{h.toast}</div>}
      <div className="hud-bottom">
        {h.driving ? `${h.speed} km/h · WASD drive · SPACE handbrake · E get out` : h.nearCar ? 'E  GET IN' : 'WASD move · SHIFT sprint · SPACE jump · drag to look · P phone'}
      </div>
    </div>
  );
}
