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

If the change is something a learner would notice (a new lesson, a fix, a new control), add a
line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md).

## Code style

- Every module starts with a short comment saying what it does and how it fits in. Test files
  and e2e specs too: one to three lines on what the tests prove, so a failing file explains
  itself.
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
`src/lessons/first-system/` is the smallest complete example: copy it, rename things, and work
through the steps below. `src/lessons/cdn-dns/` is the newest full one, with its own model, a
tracker and a narration module, and is a good second read.

### What goes in the folder

| File                 | What it holds                                                              |
| -------------------- | -------------------------------------------------------------------------- |
| `index.ts`           | The registry entry: id, title, accent, keywords, size, and a lazy `load()` |
| `content.ts`         | `defineLesson({ ... })`: story, scene, sandbox, challenges, recap and quiz |
| `challenges.ts`      | The metrics the sandbox reports, and one pure `check()` per challenge      |
| `challenges.test.ts` | Unit tests for the checks, and plays of each challenge on the real model   |
| `Sandbox.tsx`        | The live simulation inside a `SandboxFrame`                                |
| `StoryScene.tsx`     | An SVG that animates between the story steps                               |
| `tracker.ts`         | Optional: turns snapshots into metrics, so tests can play without drawing  |
| `narration.ts`       | Optional: the sentence screen readers hear, built from a snapshot          |

Everything except `index.ts` loads in its own chunk when the lesson opens, so a new lesson
doesn't make the first page any heavier.

### Step by step

1. **Model the concept.** Write a model for the engine in `src/sim/models/` (see
   `miniCluster.ts` for a small one, `edgeNetwork.ts` for a full one) with unit tests, including
   a replay test. Skip this if an existing model already does what you need. A few things that
   are easy to get wrong:
   - Random arrivals: schedule the next one from the exact time of the previous one
     (`ctx.scheduleAt(afterMs + gapMs, ...)`, see `scheduleArrival` in `cache.ts`), not from
     the current tick, or the traffic comes out lower than the slider says.
   - Learner actions go through `sim.send(input)`, so they land in the input log and replay.
   - Snapshots are plain data that the renderer keeps. Never hand out the model's own arrays.

2. **Make the folder** with an `index.ts` that exports the entry:

   ```ts
   import type { LessonEntry } from '../types';

   /** Registry entry. The content loads in its own chunk when the lesson opens. */
   export const myLesson: LessonEntry = {
     id: 'my-lesson', // the URL and the progress key: never rename it later
     title: 'My lesson',
     summary: 'One sentence on what the learner sees and does.',
     accent: 'caching', // networking, storage, messaging, consensus or caching
     minutes: 10,
     keywords: ['words', 'the title leaves out'], // found by the search
     size: { challenges: 2, questions: 3 }, // a test checks these against the content
     load: () => import('./content'),
   };
   ```

3. **Decide the metrics and write the challenges.** In `challenges.ts`, define the numbers your
   sandbox reports, and write each challenge as a pure `check(metrics)` that returns
   `{ progress, done, note }`. Anything that depends on time ("for 10 seconds") goes into the
   metrics, not into the challenge. The second challenge of the first lesson is a whole example:

   ```ts
   /** What the sandbox reports a few times a second. */
   export interface MyMetrics {
     readonly serversUp: number;
     /** Seconds since the last drop or the learner's last change. */
     readonly calmSeconds: number;
   }

   /** How long the cluster has to hold up, in seconds. */
   const HOLD_SECONDS = 10;

   /** Keep two servers going without a drop. */
   export const holdOnTwo: Challenge<MyMetrics> = {
     id: 'hold-on-two', // saved in progress when finished: never rename it either
     title: 'Hold on two',
     goal: `Take one server down and go ${HOLD_SECONDS} seconds without a drop.`,
     check({ serversUp, calmSeconds }) {
       if (serversUp !== 2) return { progress: 0, done: false, note: 'Take one server down.' };
       const held = Math.min(Math.floor(calmSeconds), HOLD_SECONDS);
       return held >= HOLD_SECONDS
         ? { progress: 1, done: true, note: 'Two servers held.' }
         : { progress: held / HOLD_SECONDS, done: false, note: `${held} s without a drop.` };
     },
   };
   ```

   Test the checks on hand-made metrics first (`first-system/challenges.test.ts`). Then play
   each challenge on the real model, over several seeds and warm-up times
   (`caching/challenges.test.ts` has a small `play` helper): the right idea should pass every
   time and the tempting wrong ones fail every time. If a threshold only works on the default
   seed, learners will hit the unlucky cases. Judge things the setup guarantees and the learner
   can see (which keys are cached, the TTL in force when an update went out) rather than a noisy
   average.

4. **Build the sandbox.** `Sandbox.tsx` default-exports a component taking
   `SandboxProps<MyMetrics>`. The parts, in the order they appear in `first-system/Sandbox.tsx`:
   - Create the run once with `createSimRun` (`useState(() => createSimRun(model, hooks))`). The
     run lives outside React; the render loop advances it.
   - Draw with `useSimCanvas` and a scene module under `src/render/scenes/`, built from the pieces
     in `src/render/` and colors from `usePalette`. Lay the scene out in a fixed design space
     (400 x 310 for lessons) and let `fitScene` scale it. Build fonts with `canvasFont` and set
     them through `readableFont` so captions stay legible at 360 px, and draw the key row with `drawLegendRow`.
   - Every few frames, turn the snapshot into metrics and call `report(metrics)` (every 250 ms
     is plenty). Only call `setState` when a readout actually changed.
   - After a button changes the model while paused, refresh what the panel shows straight away
     from `run.frames.current`, so the learner never waits for the next tick.
   - Render a `SandboxFrame` with the canvas as `stage`, the knobs as `panel`, a few `StatTile`s
     as `readouts`, and a `narration` sentence for screen readers. The frame brings the time
     bar, keyboard shortcuts, the challenge HUD, and paces the narration.

5. **Draw the story.** `StoryScene.tsx` default-exports a `StoryScene`: an SVG that takes `step`
   and `reduceMotion` and animates between steps with the motion tokens. Give the SVG a
   `role="img"` and an `aria-label` per step.

6. **Put it together.** `content.ts` default-exports `defineLesson<MyMetrics>({ story,
StoryScene, Sandbox, challenges, recap, quiz })`. Keep story steps to two or three sentences,
   the recap to one sentence per point, and the quiz to three to five questions, each with an
   explanation of the right answer.

7. **Register it.** Import the entry in `src/lessons/registry.ts` and add it to `LESSONS` where
   it belongs in the learning order, then add its id to a chapter in `src/lessons/path.ts`.
   Search and the progress map pick it up by themselves.

8. **Test it end to end.** Add the lesson id and the sandbox's `label` (its accessible name) to
   `SANDBOXES` in `e2e/lesson.spec.ts` for the keyboard checks, and the lesson id to `LESSONS` in
   `e2e/a11y.spec.ts` so axe checks its page in both themes, and to `LESSONS` in
   `e2e/story.spec.ts` so every story label is checked for size on a phone. Keep story labels at
   10 px or more in the scene's own units; the scene shrinks on phones. Add an e2e
   test for anything the learner can break. Remember that e2e runs against `dist/`, so build
   first.

9. **Look at it.** Open `#/learn/my-lesson` in both themes, at 360 px and at 1280 px, with
   reduced motion on and off, and play every challenge to the end.

### Checklist

- [ ] Folder under `src/lessons/` with `index.ts`, `content.ts`, `challenges.ts`, `Sandbox.tsx`,
      `StoryScene.tsx`
- [ ] One line in `LESSONS` in `src/lessons/registry.ts`, and the id in a chapter in
      `src/lessons/path.ts`
- [ ] `size` matches the number of challenges and questions
- [ ] Challenge plays over several seeds in `challenges.test.ts`
- [ ] Sandbox name in `SANDBOXES` (`e2e/lesson.spec.ts`), lesson id in `LESSONS`
      (`e2e/a11y.spec.ts` and `e2e/story.spec.ts`)
- [ ] Header comment on every new module and test file, JSDoc on every export
- [ ] A line under **Unreleased** in `CHANGELOG.md`
- [ ] `npm run lint`, `typecheck`, `test`, `build` and `test:e2e` pass
