# Contributing

Thanks for wanting to help. This guide covers the local setup, the checks every change has to
pass, and (once the lesson framework lands) how to add a new lesson.

## Setup

```sh
npm install
npx playwright install chromium
npm run dev
```

## Before you open a pull request

All of these must pass. CI runs the same commands.

```sh
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

`npm run format` fixes formatting.

## Code style

- Every module starts with a short comment saying what it does and how it fits in.
- Exported functions, components, hooks and types get a JSDoc comment.
- Comments explain why, not what. Name magic numbers as constants.
- The simulation code in `src/sim/` never imports React or touches the DOM, and never calls
  `Math.random`: use the engine's `ctx.rng` so runs replay exactly.
- New simulations are models for the engine (`createSimulation` in `src/sim/engine.ts`). Learner
  actions go through `sim.send(input)` rather than mutating state directly, so they end up in the
  input log and replay works. Add a test that replays a session and gets the same snapshot.
- Use the motion tokens in `src/ui/motion.ts` for any animation instead of new numbers, and pass
  the reduced-motion preference through `motionFor`.
- Canvas scenes draw with the pieces in `src/render/` (nodes, links, packets, queues, gauges,
  charts) and colors from `usePalette`, rather than their own drawing code. If a scene needs
  something new, add it there as a small function with a style object so other lessons can use it.
- Use theme colors (`text-ink`, `bg-surface`, `border-line`, topic accents) rather than raw hex
  values, so both themes keep working. Check UI changes on `#/kit` in dark and light.

## Adding a page

Add the page component under `src/pages/`, a `<Route>` in `src/App.tsx`, and an entry in
`src/shell/routes.ts` (nav label and background light colors). The page renders its own `<main>`
with one `h1`; the shell supplies the header, footer and transitions.

## Adding a new lesson

The step-by-step guide will live here once the lesson framework is in place. In short: a lesson is
one folder under `src/lessons/` with a typed definition, plus one line in the lesson registry.
