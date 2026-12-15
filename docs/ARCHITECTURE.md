# Architecture

SysPlay is a static single-page app. Everything, including the simulations, runs in the browser.

## Folder map

| Path              | What lives there                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `src/pages/`      | Route-level pages                                                                          |
| `src/styles/`     | Global CSS and Tailwind theme tokens                                                       |
| `src/sim/`        | Deterministic simulation engine: seeded RNG, simulated clock, events (planned)             |
| `src/sim/models/` | One pure state machine per concept, built on the engine (planned)                          |
| `src/render/`     | Shared visual pieces (nodes, links, packets, queues, charts) and the render loop (planned) |
| `src/lessons/`    | One folder per lesson plus a single registry (planned)                                     |
| `src/ui/`         | Design system components and motion tokens (planned)                                       |
| `e2e/`            | Playwright tests, run against the production build                                         |
| `scripts/`        | Build and deploy helpers                                                                   |

## Boundaries

- `src/sim/` is plain TypeScript: no React, no DOM. Given the same seed and inputs, a simulation
  always replays the same way, which makes it easy to unit test.
- The UI talks to simulations only through their typed public interfaces.
- The render loop runs at the display refresh rate and interpolates between simulation ticks, so
  motion stays smooth even when the simulation ticks slowly.

## Routing and deploys

The app uses a `HashRouter` because GitHub Pages can't rewrite deep links to `index.html`. Vite
builds with `base: '/sysplay/'`.

Each deploy replaces the whole Pages site. To keep tabs that were opened before a deploy working,
`scripts/carry-assets.ts` keeps the hashed assets of the last five builds (stored in the workflow
cache) and copies them back into `dist/assets` before upload.

## Testing

- **Unit tests** (Vitest + Testing Library) sit next to the code as `*.test.ts(x)`.
- **End-to-end tests** (Playwright) in `e2e/` run on the built site at 1280 px and 360 px wide.
  They also check that the page makes no requests to other hosts.
