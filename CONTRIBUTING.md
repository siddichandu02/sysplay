# Contributing

Thanks for wanting to help. This guide covers the local setup, the checks every change has to
pass, and how to add a new lesson.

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

Add the page component under `src/pages/`, a `<Route>` in `src/App.tsx` (wrap the import in
`lazyPage()` like the other pages there, and add it to `PRELOAD_ORDER`), and an entry in
`src/shell/routes.ts` (nav label and background light colors). The page renders its own `<main>`
with one `h1`; the shell supplies the header, footer and transitions. Pages that stay out of the
header nav (like the learning path) get a constant in `routes.ts` and an entry in
`EXTRA_PAGES` in `src/shell/paletteItems.ts`, so search can still find them.

## Adding a new lesson

A lesson is one folder under `src/lessons/` plus one line in `src/lessons/registry.ts`.
`src/lessons/first-system/` is the smallest complete example; copy it and change things.
`src/lessons/load-balancing/`, `src/lessons/caching/`, `src/lessons/rate-limiting/`,
`src/lessons/queues/`, `src/lessons/database-indexes/`, `src/lessons/lsm-trees/`,
`src/lessons/replication/`, `src/lessons/sharding/`, `src/lessons/kafka-basics/`,
`src/lessons/kafka-delivery/` and `src/lessons/raft-log/` are fuller ones, with their own models and a tracker that turns snapshots into metrics (`tracker.ts`, unit tested).

1. **Model the concept.** Write a model for the engine in `src/sim/models/` (see
   `miniCluster.ts` or `loadBalancer.ts`) with unit tests, including a replay test. Skip this if an existing model
   already does what you need.

2. **Make the folder.** `src/lessons/my-lesson/` with an `index.ts` that exports the entry:

   ```ts
   import type { LessonEntry } from '../types';

   export const myLesson: LessonEntry = {
     id: 'my-lesson', // the URL and the progress key: never rename it later
     title: 'My lesson',
     summary: 'One sentence on what the learner sees and does.',
     accent: 'caching', // networking, storage, messaging, consensus or caching
     minutes: 10,
     keywords: ['words', 'the title leaves out'], // found by the search
     size: { challenges: 3, questions: 4 }, // a test checks these against the content
     load: () => import('./content'),
   };
   ```

3. **Decide the metrics.** In `challenges.ts`, define the numbers your sandbox reports (say
   `p99Ms`, `hitRate`, `calmSeconds`) and write each challenge as a pure `check(metrics)` that
   returns `{ progress, done, note }`. Anything that depends on time ("for 10 seconds") goes into
   the metrics, not into the challenge. Unit test the checks.

   Then play each challenge on the real model in a test, over several seeds and warm-up times
   (`src/lessons/caching/challenges.test.ts` has a small `play` helper): the right idea should
   pass every time and the wrong one fail every time. If a threshold only works on the default
   seed, the learner will hit the unlucky cases. Prefer checking the mechanism the learner can
   see (which keys are cached, how often a key was fetched twice) over a noisy average.

4. **Build the sandbox.** `Sandbox.tsx` default-exports a component taking
   `SandboxProps<YourMetrics>`. Create the run once with `createSimRun` (`useState(() => ...)`),
   draw with `useSimCanvas` and the pieces in `src/render/`, and render a `SandboxFrame` with your
   canvas as `stage`, knobs as `panel`, a few `StatTile`s as `readouts`, and a one-sentence
   `narration` for screen readers. Call `report(metrics)` every 250 ms or so. The frame handles
   the time bar, shortcuts and the challenge HUD, and slows the narration down to a listening
   pace. Add the sandbox's name to `SANDBOXES` in `e2e/lesson.spec.ts` to get the keyboard checks,
   and the lesson's id to `LESSONS` in `e2e/a11y.spec.ts` so axe checks its page.

5. **Draw the story.** `StoryScene.tsx` default-exports a `StoryScene`: an SVG that takes `step`
   and `reduceMotion` and animates between steps with the motion tokens. Give the SVG a
   `role="img"` and an `aria-label` per step.

6. **Put it together.** `content.ts` default-exports `defineLesson<YourMetrics>({ story,
StoryScene, Sandbox, challenges, recap, quiz })`. Keep story steps to two or three sentences,
   the recap to one sentence per point, and the quiz to three to five questions, each with an
   explanation.

7. **Register it.** Import the entry in `src/lessons/registry.ts` and add it to `LESSONS` where
   it belongs in the learning order, and add its id to a chapter in `src/lessons/path.ts` (a test
   fails until you do). Search picks it up by itself.

8. **Check it.** `npm run test` runs the registry test, which loads your lesson and checks its
   shape. Open `#/learn/my-lesson` in both themes and at phone width, try every challenge, and add
   an e2e test for anything the learner can break.
