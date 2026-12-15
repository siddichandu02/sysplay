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
| `src/ui/`         | Design system: motion tokens, theme, accents and base components                           |
| `e2e/`            | Playwright tests, run against the production build                                         |
| `scripts/`        | Build and deploy helpers                                                                   |

## Design system (`src/ui/`)

- **Colors** are CSS variables in `src/styles/index.css`, one set per theme under
  `html[data-theme]`. Tailwind maps onto them with `@theme inline`, so `bg-surface` or
  `text-storage` follow the active theme without `dark:` variants. Light mode deepens the topic
  accents to keep text contrast at AA.
- **Type**: Bricolage Grotesque (display, with an optical-size axis) and Figtree (body), both
  self-hosted through `@fontsource-variable`. The type scale (`text-body` up to `text-display`)
  lives in the same CSS file.
- **Motion** comes from `motion.ts`: three springs (`soft`, `gentle`, `snappy`), durations and
  easings. Components call `motionFor(name, reduceMotion)`, which swaps the spring for a short
  crossfade when the visitor prefers reduced motion. Pointer effects (magnetic buttons, tilting
  cards) are in `usePointerMotion.ts` and only react to a mouse.
- **Theme** (`theme.ts`) is a tiny store outside React, so canvases can read it too. An inline
  script in `index.html` applies the saved theme before first paint. Switching uses a view
  transition that grows the new theme out of the toggle as a circle.
- **Toasts** (`toast.ts`) are also a plain store: anything can call `showToast`, and the one
  `<Toaster />` in `App.tsx` renders them. `newVersion.ts` uses this to offer a reload when a
  stale lazy chunk fails to load after a deploy.
- **Components**: `Button`, `Card`, `Slider`, `Toggle`, `Tooltip`, `ThemeToggle`. Controls are
  built on native elements (`<button>`, `<input type="range">`, `role="switch"`), so keyboard and
  screen reader support comes from the browser. `#/kit` shows all of them together.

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
