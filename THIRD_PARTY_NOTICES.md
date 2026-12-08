# Third-party notices

Planet Engine is under the Open BSV License version 4 (see LICENSE). It contains, or depends on, the following
third-party software, each under its own licence. The notices below must be kept.

## Code included in this repository

### kickoff (football AI)

`src/modules/football/sim.ts` contains a port of kickoff's soccer AI (team and player state machines, regions,
support spots, passing and shooting logic). https://github.com/Mugen87/kickoff. kickoff itself follows the design of
"Simple Soccer" from Mat Buckland's book *Programming Game AI by Example* (2005).

```
MIT License

Copyright (c) 2020 Michael Herzog

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### OpenPitchbox (the defenders' steal)

`src/modules/football/sim.ts` (STEAL_* and `FcMatch.stolen`) is ported from OpenPitchbox's `src/core/match_sim.gd`
and `src/core/consts.gd`. https://github.com/iampopovich/OpenPitchbox

```
MIT License

Copyright (c) 2026 Alex Popov (iampopovich) and OpenPitchbox contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Dependencies (installed by pnpm, not included in this repository)

Each package's full licence text is in its folder under `node_modules` after `pnpm install`.

| Package | Version | Licence | Copyright |
|---|---|---|---|
| three | 0.170.0 | MIT | three.js authors |
| next | 15.5.28 | MIT | Vercel, Inc. |
| react, react-dom | 19.1.0 | MIT | Meta Platforms, Inc. and affiliates |
| ws | 8.18.3 | MIT | Einar Otto Stangvik; Arnout Kazemier and contributors; Luigi Pinca and contributors |
| @bsv/sdk | 2.8.11 | Open BSV License version 6 | BSV Association |

Development only (type checking and linting; not part of what's served):

| Package | Version | Licence |
|---|---|---|
| typescript | 5.9.3 | Apache-2.0 |
| eslint | 9.39.5 | MIT |
| eslint-config-next | 15.5.28 | MIT |
| @eslint/eslintrc | 3.3.7 | MIT |
| @types/node, @types/react, @types/react-dom, @types/three, @types/ws | see package.json | MIT |

Next.js and React pull in further packages of their own, almost all permissive (MIT, ISC, BSD, Apache-2.0). Two to
know about: `caniuse-lite` (browser support data, used at build time) is CC-BY-4.0, and Next.js's optional image
optimiser `sharp` (Apache-2.0) installs a prebuilt `libvips` binary (`@img/sharp-libvips-*`) under LGPL-3.0-or-later.
The engine doesn't use Next.js image optimisation and nothing from either is copied into this repository; if you ship a
build that bundles them, their licences apply to those parts. `pnpm licenses list` prints the full tree.

## Assets

None. Every mesh, texture and animation is generated in code at runtime. No fonts are bundled (the page uses the
system font).
