# Morphospace

A GPU-powered visual evolution laboratory for exploring complex behavior from simple local rules.

## Simulation kernels

- **Cyclic cellular automata** — successor states chase one another across a toroidal grid, producing spirals, fronts, and territorial waves.
- **Physarum** — thousands of agents sense and reinforce a diffusing trail field, forming veins and transport networks.
- **Particle Life** — six species interact through a seeded, asymmetric attraction matrix to form colonies, orbits, and pursuit patterns.

All three simulations run on the same WebGL2 canvas with GPU-side double buffering.

## Features

- Live rule and palette controls
- Seeded, reproducible simulations
- Manual mutation and a nine-second automatic evolution loop
- Pointer interaction for disturbing the active field
- Pause, single-step, restart, and keyboard controls
- Local specimen gallery with captured thumbnails
- Reloadable saved seeds and PNG export
- Responsive desktop and mobile layouts

Saved specimens remain in the browser's local storage; no backend or account is required.

## Run locally

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev
```

Then open the local URL printed in the terminal.

## Validation

```bash
npm run build
npm run lint
npm test
npx tsc --noEmit
```

## Technology

React 19, TypeScript, vinext, Vite, WebGL2, and GPU ping-pong buffers implemented with GLSL ES shaders.
