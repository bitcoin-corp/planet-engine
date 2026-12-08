# Planet Engine

An open 3D city engine for the browser, for building cities and games on the BSV planet. One engine, many cities: each
city is a small TypeScript module that says what its streets look like; each game inside a city (a football pitch, a
race, a shop) is a module of its own that anyone can fork.

It runs a demo city out of the box: an endless grid of procedural blocks, a player who walks, runs and jumps, a car to
drive and drift, a five-a-side football cage with AI team-mates and opponents, a draggable in-game phone, wallet
sign-in through any BRC-100 wallet, and optional multiplayer through a small relay.

Everything you see is made in code: there are no model, texture, animation or audio files in this repository.

## Run it

```bash
pnpm install
pnpm dev            # http://localhost:3010
```

Keys: **WASD** or arrows to move, **SHIFT** to sprint, **SPACE** to jump, **E** to get in or out of a car (in a car,
**SPACE** is the handbrake), **P** for the phone. Drag to look round, scroll to zoom. At the football cage, **E** starts
a match and **K** kicks (hold it to hit the ball harder).

URL switches: `?at=x,z,heading` starts you somewhere else, `?quality=N` forces N quality rungs off, `?perf=1` times
the frame's parts (`window.__perf()` in the console), `?pace=0` turns frame pacing off.

### Multiplayer

```bash
cp .env.example .env.local
# in .env.local: NEXT_PUBLIC_RELAY_URL=ws://127.0.0.1:8787
pnpm relay          # in a second terminal
pnpm dev
```

Open two browser windows: each player sees the others walking and driving. The relay only accepts pages from
`RELAY_ORIGINS` (empty means `http://localhost:*` and `http://127.0.0.1:*` only). For a public relay, put it behind a
TLS reverse proxy that sets `X-Real-IP`, set `RELAY_ORIGINS` to your site's origin, and point `NEXT_PUBLIC_RELAY_URL`
at it (`wss://...`). Every setting is in `.env.example`, all empty by default.

Other checks: `pnpm typecheck`, `pnpm lint`.

## What's in it

```
src/
  engine/
    engine.ts              the loop: fixed 1/60 s steps, streaming, player, cars, modules, network, HUD data
    render/                renderer setup, adaptive quality ladder, frame pacing, perf timing, culling and texture helpers
    world/                 the City interface, chunk streaming, the walls grid (solids)
    character/             the on-foot controller, a procedural mannequin, a procedural walk/run cycle
    vehicle/               arcade car physics (throttle, brake, reverse, steering wind-on, grip), drifting, a primitive car
    camera/                the follow camera (drag to orbit, wheel to zoom, eases behind you)
    input/                 the keyboard
    modules/               the GameModule interface and the host that runs a city's modules
    net/                   the wire protocol and the WebSocket client (interpolated remote players)
    wallet/                BRC-100 sign-in (identity key, nonce signing), client side only
  modules/football/        the example game module: a pure football sim (sim.ts) and its 3D module (module.ts)
  cities/demo/             the demo city
  components/              the page: EngineView, the HUD, the phone shell and its draggable frame, the wallet app
  app/                     the Next.js page
relay/                     the multiplayer relay (node relay/server.mjs)
```

## Write a city

A city is an object that implements `City` (`src/engine/world/city.ts`). The engine asks it for chunks as the player
comes near and throws them away as they leave; your job is to build one chunk quickly.

```ts
import * as THREE from 'three';
import type { City } from '@/engine/world/city';

export const myCity: City = {
  id: 'my-city',                 // the relay rooms players by this
  name: 'MY CITY',
  chunkSize: 64,                 // metres
  viewChunks: 3,                 // chunks kept built round the player in each direction
  look: { sky: '#9cc3e6', fog: '#b9cde0', fogDensity: 0.006, sun: '#fff1dc', sunIntensity: 2.4, ambient: '#4a4338', ambientIntensity: 1.1 },
  spawn: () => ({ x: 0, z: 0, heading: 0 }),
  buildChunk(cx, cz) {
    const object = new THREE.Group();
    // ...add meshes for the square [cx, cx+1) x [cz, cz+1) times chunkSize...
    return { object, solids: [/* { x0, z0, x1, z1, h } boxes nobody walks or drives through */] };
  },
  vehicles: () => [{ x: 10, z: 4, heading: 0, color: '#d6322b' }],
  modules: () => [],             // your game modules
};
```

Then render it: `<EngineView city={myCity} />` (see `src/app/page.tsx`). Units are metres, y is up, headings are radians
with forward = (cos a, sin a) in x z. Mark geometry and materials that every chunk shares with `userData.shared = true`
so the streamer doesn't dispose them. `src/cities/demo/city.ts` is a complete, short example to copy.

### Real map data

The engine doesn't ship map data, but a city can make its chunks from it. OpenStreetMap is the usual source: fetch the
roads and building footprints for your area from the Overpass API (or cut your own extract with osmium), turn them into
chunk meshes and solids in `buildChunk`, and keep the data out of your repo or under its own licence. OpenStreetMap data
is under the Open Database License (ODbL 1.0): credit "© OpenStreetMap contributors" where players can see it, and
share any database you derive from it under the ODbL.

## Write a game module

A module is a game at a place in the city (`src/engine/modules/types.ts`):

```ts
import type { GameModule, ModuleContext } from '@/engine/modules/types';

export class Coin implements GameModule {
  readonly id = 'coin';
  readonly name = 'THE COIN';
  readonly anchor = { x: 40, z: 40, radius: 12 };   // the player inside this circle is "at" the module
  private got = false;
  init(ctx: ModuleContext) { /* build meshes under ctx.root, walls with ctx.solids.add(this.id, boxes) */ }
  step(ctx: ModuleContext, dt: number) {           // every 1/60 s while the player is inside the radius
    if (!this.got && ctx.keys.pressed('KeyE')) { this.got = true; ctx.toast('GOT IT'); }
  }
  hud() { return { title: this.name, lines: [this.got ? 'Done.' : 'Press E.'] }; }
  dispose(ctx: ModuleContext) { /* dispose what init made */ }
}
```

Return it from your city's `modules()`. A module can move the player (`ctx.placePlayer`), read the keys (`ctx.keys`),
show a toast, and draw smoothly every frame with an optional `frame()`. `src/modules/football/module.ts` is a full
example: a fenced pitch with walls, nine AI players drawn as mannequins, a ball, kickoffs that move the player, and a
HUD with the score and clock. Its sim (`sim.ts`) has no three.js or DOM in it, so it can be tested headless.

## Phone apps

The phone (`src/components/phone/Phone.tsx`) is a frame and a home screen. The engine adds Online, Wallet and About; a
city adds its own by passing `apps` to `EngineView`:

```tsx
<EngineView city={myCity} apps={[{ id: 'map', name: 'Map', glyph: 'M', color: '#1565c0', render: () => <MyMap /> }]} />
```

## Wallet sign-in

`src/engine/wallet/brc100.ts` talks to whatever BRC-100 wallet the player has, through `@bsv/sdk`'s `WalletClient`. It
asks for the identity key (`signIn`) and can sign a nonce (`signNonce`). It never sees a private key and never spends.

**Proving a wallet to your server:** have your server issue a random nonce, call `signNonce(cityId, nonce)` in the
browser, send `{ identityKey, nonce, signature }` back, and verify the signature on the server with `@bsv/sdk`
(`ProtoWallet` / `verifySignature` with the same protocol id, key id and counterparty). The engine has no server code:
that part, and anything involving payments or tokens, is the city's.

## Characters and animation

The player and the football players are a procedural mannequin (`character/mannequin.ts`) driven by a procedural gait
(`character/walk-cycle.ts`), so the repository has no model or animation files. To use rigged characters instead, load
a glTF with three.js's `GLTFLoader` and drive it with an `AnimationMixer`; use characters and animations whose licence
allows redistribution (CC0 packs, or your own). Animation libraries that forbid redistributing the files can't go in
an open repository.

## What's next

Not in this first cut, and good places to help:

- a skate park module (the second example module), races, more sports
- touch and gamepad controls
- traffic and pedestrians
- batching a chunk's buildings into fewer draw calls, instanced street furniture, level-of-detail
- a map app and a minimap
- crews (invite codes) and voice in the relay
- loading rigged glTF characters
- tests for the football sim and the car model

## Licence

Planet Engine is released under the **Open BSV License version 4**, copyright (c) 2026 The Bitcoin Corporation Ltd
(company number 16735102). See [LICENSE](LICENSE).

In plain words: you're free to use it, copy it, change it and sell what you make with it, **but only on the BSV
blockchain** (as LICENSE defines it), and you must **keep the copyright notice and the licence** in every copy or
substantial part. This summary isn't the licence: LICENSE is.

Some code in it comes from other open-source projects under their own licences (MIT); their notices are kept in the
source and listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

- Built by The Bitcoin Corporation Ltd. It started life as the engine under Scam City, the first city on the planet.
- The football AI is a port of [kickoff](https://github.com/Mugen87/kickoff) by Michael Herzog (MIT), after Mat
  Buckland's "Simple Soccer"; the defenders' steal is ported from
  [OpenPitchbox](https://github.com/iampopovich/OpenPitchbox) (MIT).
- Built on [three.js](https://threejs.org), [Next.js](https://nextjs.org), [React](https://react.dev),
  [ws](https://github.com/websockets/ws) and the [BSV TypeScript SDK](https://github.com/bsv-blockchain/ts-sdk).
