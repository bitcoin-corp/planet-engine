import { cleanNick, NET_HZ, type FromRelay, type Pose, type Remote, type ToRelay } from './protocol';

/**
 * THE NET CLIENT: one WebSocket to the relay (NEXT_PUBLIC_RELAY_URL). No URL set: single player, nothing's opened.
 *
 * It sends your pose NET_HZ times a second and keeps the others' last two snapshots, so `remotes(now)` can draw each
 * of them a snapshot behind, eased between the two (the usual entity interpolation: smooth at 10 Hz, ~100 ms behind).
 * A dropped line is tried again with a growing wait (1 s, 2 s, 4 s... up to 30 s).
 */
interface Track {
  id: string;
  nick: string;
  a: Pose;
  b: Pose;
  ta: number;
  tb: number;
}

export type NetStatus = 'off' | 'connecting' | 'online' | 'retrying';

export class NetClient {
  status: NetStatus = 'off';
  id: string | null = null;
  room: string | null = null;
  private ws: WebSocket | null = null;
  private readonly tracks = new Map<string, Track>();
  private sendAt = 0;
  private retry = 1000;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly city: string,
    private nick: string,
  ) {
    if (url) this.open();
  }

  private open() {
    if (this.closed) return;
    this.status = this.status === 'off' ? 'connecting' : 'retrying';
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.later();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 1000;
      this.send({ t: 'hello', city: this.city, nick: cleanNick(this.nick) });
    };
    ws.onmessage = (e) => {
      let m: FromRelay;
      try {
        m = JSON.parse(String(e.data)) as FromRelay;
      } catch {
        return;
      }
      this.receive(m);
    };
    ws.onclose = () => {
      this.ws = null;
      this.id = null;
      this.tracks.clear();
      this.later();
    };
    ws.onerror = () => ws.close();
  }

  private later() {
    if (this.closed) return;
    this.status = 'retrying';
    this.timer = setTimeout(() => this.open(), this.retry);
    this.retry = Math.min(30000, this.retry * 2);
  }

  private receive(m: FromRelay) {
    if (m.t === 'welcome') {
      this.id = m.id;
      this.room = m.room;
      this.status = 'online';
    } else if (m.t === 'snap') {
      const now = performance.now();
      const seen = new Set<string>();
      for (const r of m.players) {
        if (r.id === this.id) continue;
        seen.add(r.id);
        const t = this.tracks.get(r.id);
        if (t) {
          t.a = t.b;
          t.ta = t.tb;
          t.b = r.p;
          t.tb = now;
          t.nick = r.nick;
        } else this.tracks.set(r.id, { id: r.id, nick: r.nick, a: r.p, b: r.p, ta: now - 1000 / NET_HZ, tb: now });
      }
      // (out of range now: the relay stopped sending them)
      for (const id of this.tracks.keys()) if (!seen.has(id)) this.tracks.delete(id);
    } else if (m.t === 'bye') this.tracks.delete(m.id);
  }

  private send(m: ToRelay) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Every frame: sends your pose when it's due. */
  tick(now: number, p: Pose) {
    if (this.status !== 'online' || now - this.sendAt < 1000 / NET_HZ) return;
    this.sendAt = now;
    this.send({ t: 'pose', p: p.map((v, i) => (i < 5 ? Math.round(v * 100) / 100 : v)) as Pose });
  }

  setNick(nick: string) {
    this.nick = nick;
    this.send({ t: 'nick', nick: cleanNick(nick) });
  }

  /** The other players, eased a snapshot behind. */
  remotes(now: number): Remote[] {
    const out: Remote[] = [];
    const delay = 1000 / NET_HZ;
    for (const t of this.tracks.values()) {
      const span = Math.max(1, t.tb - t.ta);
      const k = Math.max(0, Math.min(1, (now - delay - t.ta) / span));
      const dh = Math.atan2(Math.sin(t.b[3] - t.a[3]), Math.cos(t.b[3] - t.a[3]));
      out.push({
        id: t.id,
        nick: t.nick,
        p: [t.a[0] + (t.b[0] - t.a[0]) * k, t.a[1] + (t.b[1] - t.a[1]) * k, t.a[2] + (t.b[2] - t.a[2]) * k, t.a[3] + dh * k, t.b[4], t.b[5]],
      });
    }
    return out;
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
    this.status = 'off';
  }
}
