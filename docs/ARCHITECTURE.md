# Architecture

SysPlay is a static single-page app. Everything, including the simulations, runs in the browser.

## Folder map

| Path              | What lives there                                                             |
| ----------------- | ---------------------------------------------------------------------------- |
| `src/pages/`      | Route-level pages                                                            |
| `src/shell/`      | The frame around every page: header, footer, ambient light, page transitions |
| `src/styles/`     | Global CSS and Tailwind theme tokens                                         |
| `src/sim/`        | Deterministic simulation code: seeded RNG today, clock and event queue next  |
| `src/sim/models/` | One pure state machine per concept (`miniCluster` drives the home page)      |
| `src/render/`     | The fixed-step render loop and canvas hook; shared visual pieces come next   |
| `src/lessons/`    | One folder per lesson plus a single registry (planned)                       |
| `src/ui/`         | Design system: motion tokens, theme, accents and base components             |
| `e2e/`            | Playwright tests, run against the production build                           |
| `scripts/`        | Build and deploy helpers                                                     |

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

## App shell (`src/shell/`)

`App.tsx` wraps the routes in `AppShell`, which draws the ambient light, the sticky header and the
footer around whatever page is open. Pages render only their own `<main>`.

- **Pages as data**: `routes.ts` lists each page's path, nav label and the two accent colors the
  background light takes on. The header nav and the light both read from it.
- **Page transitions**: the page is keyed on its path inside `AnimatePresence mode="wait"`, so the
  old page fades out, the window scrolls to the top, and the new one rises in on the `soft`
  spring. The highlight behind the active nav link is a shared `layoutId` element that glides
  between links.
- **Focus**: after a navigation, focus moves to the new page's `h1` and the document title
  changes, so keyboard and screen reader users land on the new content.

## Simulations and the render loop

A simulation model is a plain object that advances in fixed ticks and hands out immutable
snapshots. `src/sim/models/miniCluster.ts` is the first one: a client, a round-robin load
balancer and three servers with queues. All randomness comes from `createRng(seed)` in
`src/sim/random.ts`, so a seed plus the same inputs always replays the same run.

Drawing is separate. `createFixedStepLoop` (`src/render/fixedStepLoop.ts`) runs on
`requestAnimationFrame`, calls `tick()` as many times as simulated time requires (at most
`MAX_TICKS_PER_FRAME`, so a stall skips ahead rather than bursting) and then `draw(alpha)`, where
`alpha` is how far we are between the last tick and the next. Renderers keep the previous and
current snapshot and blend positions by `alpha`, which is why packets glide at 60 or 120 Hz while
the sim ticks at 20.

`useSimCanvas` (`src/render/useSimCanvas.ts`) wires that loop to a canvas: it sizes the backing
store at the device pixel ratio (capped at 2), uses an sRGB 2D context, and stops the loop when
the canvas scrolls off screen or the tab is hidden.

Canvas colors come from the same CSS variables as the UI; a scene re-reads them when the theme
changes (`subscribeTheme`). Values that should glide rather than jump, like a server fading out or
a queue filling, are eased toward the snapshot each frame with a frame-rate independent
exponential. With reduced motion on, scenes skip the flying packets and breathing, and keep the
calm state changes.

The home page scene (`src/pages/home/`) puts an invisible `<button>` over each server, so the
sim can be played with a keyboard, and a polite live region describes the cluster in one
sentence whenever it changes.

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
