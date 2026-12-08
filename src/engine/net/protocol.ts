/**
 * THE WIRE: what the browser and relay/server.mjs say to each other. JSON text frames, short keys. Keep the two in step.
 *
 * Browser to relay:
 *   { t: 'hello', city, nick }            join a city (the relay puts you in a copy of it with room)
 *   { t: 'pose', p: Pose }                where you are, about ten times a second
 *   { t: 'nick', nick }                   change your name
 * Relay to browser:
 *   { t: 'welcome', id, room }            you're in: your id, the copy's name
 *   { t: 'snap', at, players: Remote[] }  the players near you (within the relay's SEE_M), about ten times a second
 *   { t: 'bye', id }                      a player left
 *   { t: 'error', text }                  something you sent was refused
 */
export const NET_HZ = 10;

/** x, z, feet height (m), heading (rad), speed (m/s), in a car (0/1). */
export type Pose = [x: number, z: number, y: number, heading: number, speed: number, car: 0 | 1];

export interface Remote {
  id: string;
  nick: string;
  p: Pose;
}

export type ToRelay = { t: 'hello'; city: string; nick: string } | { t: 'pose'; p: Pose } | { t: 'nick'; nick: string };

export type FromRelay =
  | { t: 'welcome'; id: string; room: string }
  | { t: 'snap'; at: number; players: Remote[] }
  | { t: 'bye'; id: string }
  | { t: 'error'; text: string };

/** The name rules (the relay cleans them again): letters, digits, space and _ - . only, 2 to 16 long. */
export function cleanNick(s: string): string {
  const n = String(s ?? '')
    .replace(/[^A-Za-z0-9 _.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return n.length >= 2 ? n : 'PLAYER';
}
