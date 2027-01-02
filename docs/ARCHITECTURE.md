# Architecture

SysPlay is a static single-page app. Everything, including the simulations, runs in the browser.

## Folder map

| Path                 | What lives there                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/pages/`         | Route-level pages; bigger ones keep their parts in a folder of their own (`build/`, `home/`, `path/`, `progress/`, `kit/`)                                                                                                                                                      |
| `src/shell/`         | The frame around every page: header, footer, ambient light, page transitions, search, shortcuts, offline                                                                                                                                                                        |
| `src/styles/`        | Global CSS and Tailwind theme tokens                                                                                                                                                                                                                                            |
| `src/sim/`           | The simulation engine (seeded RNG, clock, event queue, replay, time controls) and the design board's pure logic                                                                                                                                                                 |
| `src/sim/models/`    | One pure state machine per concept (`miniCluster`, `loadBalancer`, `cache`, `rateLimiter`, `workQueue`, `indexedTable`, `lsmTree`, `replicaSet`, `shardRing`, `kafkaTopic`, `consumerGroup`, `raft`, `raftLog`, `ticketOffices`, `tripBooking`, `edgeNetwork`, `designTraffic`) |
| `src/render/`        | Render loop, canvas hook and shared drawing: nodes, links, packets, queues, gauges, charts                                                                                                                                                                                      |
| `src/render/scenes/` | One canvas scene per simulation, plus a `*Run.ts` where a scene needs more than a plain run (a chart series, say)                                                                                                                                                               |
| `src/lessons/`       | Lesson format, registry, learning path, saved progress, achievements, and one folder per lesson                                                                                                                                                                                 |
| `src/lessons/page/`  | The lesson page: story, challenge cards, quiz, chapter rail, and the loader for a lesson's chunk                                                                                                                                                                                |
| `src/ui/`            | Design system: motion tokens, theme, accents and base components                                                                                                                                                                                                                |
| `src/test/`          | Shared Vitest setup (DOM matchers and the few browser APIs jsdom lacks)                                                                                                                                                                                                         |
| `e2e/`               | Playwright tests, run against the production build                                                                                                                                                                                                                              |
| `scripts/`           | Build and deploy helpers: `carry-assets.ts` keeps recent hashed files on Pages, `service-worker.ts` writes `sw.js`                                                                                                                                                              |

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
- **Glass**: only surfaces that float over moving content blur what is behind them (the header,
  dialogs, tooltips, toasts and popovers, with `backdrop-blur`). Panels, cards and buttons in the
  page flow sit on the ambient light, which is already a soft gradient, so a blur there looks the
  same but has to be redone every frame while the light drifts or a scene runs. Without a GPU it
  cost a running lesson two thirds of its frames.
- **Theme** (`theme.ts`) is a tiny store outside React, so canvases can read it too. An inline
  script in `index.html` applies the saved theme before first paint. Switching uses a view
  transition that grows the new theme out of the toggle as a circle. A theme picked in another
  open tab is followed at once (`otherTabs.ts`), without saving it a second time.
- **Toasts** (`toast.ts`) are also a plain store: anything can call `showToast`, and the one
  `<Toaster />` in `App.tsx` renders them. `newVersion.ts` uses this to offer a reload when a
  stale lazy chunk fails to load after a deploy.
- **Words**: `words.ts` has `plural(count, noun)` ("1 read", "3 reads") for the text that
  challenges, narration and scenes build from live numbers. Use it instead of a local copy.
- **Components**: `Button`, `Card`, `Slider`, `Toggle`, `ChoiceGroup`, `Tooltip`, `ThemeToggle`,
  `StatTile`, `Dialog` (focus trap, Escape, focus back on close), `ShortcutHint`, `Kbd` (the one key cap
  used by every bit of keyboard help), and the smaller
  motion pieces: `NumberTicker` (numbers that count to their new value), `ProgressRing`, `Burst`
  (the sparks of a finished challenge), `AutoHeight` (a box that springs to its content's height)
  and `TimeControlCluster`. Controls are built on native elements (`<button>`, `<input type="range">`,
  `role="switch"`, `role="radiogroup"` with arrow keys), so keyboard and
  screen reader support comes from the browser. `#/kit` shows all of them together.

## App shell (`src/shell/`)

`App.tsx` wraps the routes in `AppShell`, which draws the ambient light, the sticky header and the
footer around whatever page is open. Pages render only their own `<main>`.

- **Pages as data**: `routes.ts` lists each page's path, nav label and the two accent colors the
  background light takes on. The header nav and the light both read from it.
- **Not found**: an address that matches no page shows `NotFound.tsx` ("Nothing here", a link
  home) with no nav item marked; an unknown lesson or scenario uses the same component with a
  link to the lesson list or the design board. Mistyped or outdated links always say so instead of showing another page.
- **Page transitions**: the page is keyed on its path inside `AnimatePresence mode="wait"`, so the
  old page fades out, the window scrolls to the top, and the new one rises in on the `soft`
  spring. The highlight behind the active nav link is a shared `layoutId` element that glides
  between links.
- **Focus**: after a navigation, focus moves to the new page's `h1` and the document title
  changes, so keyboard and screen reader users land on the new content. `SkipLink` is the first
  Tab stop on every page and jumps to the same heading (`focusPage.ts`). It is a button, because
  with hash routing an `href="#main"` would be read as a route. A page that is still loading has
  no heading yet, so the focus step waits for it to appear.
- **Tab titles**: `pageTitle.ts` has the one format ("Learning path | SysPlay"). The shell sets it
  for pages in `routes.ts`; a page below one of them (a lesson, a scenario, the learning path)
  calls `usePageTitle` with its own name.
- **Lazy pages**: home and the lesson list ship with the first download; every other page is a
  `lazyPage()` (`lazyPage.tsx`) with its own chunk. About a second and a half after start-up the
  chunks are fetched one by one while the browser is idle, so later clicks rarely wait. A wait that
  is noticeable shows a soft skeleton (it fades in after 0.3 s, so quick loads never flash; it is a
  screen tall, so the footer never shows up early and then jumps down), and a chunk that fails shows "This page didn't load" with a Reload button (`PageFallbacks.tsx`)
  instead of a blank page. React, React Router and Framer Motion are split into `react` and
  `motion` chunks in `vite.config.ts`; they change rarely, so returning visitors keep them cached
  across deploys.
- **Search**: `CommandPalette` opens with Ctrl+K (Cmd+K), `/` or the header button. Its entries
  come from `paletteItems.ts`, which builds them from the lesson registry, the scenarios and the
  routes, so new lessons are searchable without extra work. `search.ts` is a plain scored scan:
  every query word must match the title, a lesson's `keywords` or the detail line, with word starts
  counting most. It is pure and unit tested.
- **Sheets**: `sheets.ts` is a tiny store for which site-wide sheet is open (the palette or the
  shortcuts sheet), so only one is open at a time. Both use `Dialog` from `src/ui/`, which traps
  Tab, closes on Escape or a backdrop click and hands focus back the moment it starts closing.
  `globalKeys.ts` holds the keys that open them; `shortcutGroups.ts` lists every key on the site
  for the shortcuts sheet, reading the sandbox keys from `timeShortcuts.ts`.

## Simulation engine (`src/sim/`)

Every simulation is a **model** run by one engine (`engine.ts`). The model says what its state
is and how it reacts; the engine owns the rest:

- **Clock**: time moves in fixed ticks of `model.tickMs`. `step()` advances one tick, `run(n)` and
  `runFor(ms)` advance several.
- **Event queue** (`eventQueue.ts`): a binary heap ordered by time, with ties broken by the order
  events were scheduled, so two events at the same moment always fire the same way round. Models
  schedule with `ctx.schedule(delayMs, event)` or `ctx.scheduleAt(atMs, event)` and can cancel.
  `scheduleAt` lets a model chain events at exact times (Poisson arrivals, say) instead of rounding
  each one up to a tick.
- **Randomness**: the engine gives the model `ctx.rng`, a seeded generator (`random.ts`). Nothing
  in `src/sim/` calls `Math.random`.
- **Shared helpers**: `math.ts` has `clamp`, which models use to keep learner settings in range, and `clampWhole` for settings that are counts. Scenes and pages use `clamp` too, so there is one bound check everywhere.
  The sim can't import `src/render/geometry.ts`, so small number helpers live here instead.
- **Inputs**: learner actions ("kill server 2", "double traffic") go through `sim.send(input)`.
  They apply between ticks and are logged with the tick they landed on.
- **Replay**: `replay(model, seed, inputs, untilTick)` rebuilds a run from its seed and input log,
  exactly. That is the basis for rewind, shareable scenarios and many of the tests.

Each tick runs in a fixed order: the clock moves forward, every event due by the new time fires,
then the model's `onTick` runs. A model that keeps scheduling events for "now" would hang the page,
so the engine throws after `MAX_EVENTS_PER_TICK` events in one tick.

A model looks like this:

```ts
const model: SimModel<State, Event, Input, Snapshot> = {
  tickMs: 50,
  init(ctx) {}, // build the state, schedule the first events
  onEvent(state, event, ctx) {}, // a scheduled event fired
  onTick(state, ctx) {}, // once per tick, after the events
  onInput(state, input, ctx) {}, // the learner did something
  snapshot(state, ctx) {}, // an immutable view for the renderer
};
const sim = createSimulation(model, seed);
```

`src/sim/models/miniCluster.ts` is the first model: a client, a round-robin load balancer and
three servers with queues. Arrivals are scheduled events; packets move and servers work in
`onTick`. `createMiniCluster()` wraps the simulation with friendly methods (`setTraffic`,
`setServerUp`) and exposes `sim` for time controls and replay.

`src/sim/models/loadBalancer.ts` drives the load balancing lesson: four servers (the last one three
times as fast), requests that are sometimes heavy, and three strategies (round robin, least
connections, smooth weighted round robin). Servers can be killed or slowed down; a slowed server
keeps its weight, which is exactly why weighted round robin struggles with it. Each finished
request's latency goes into a sliding window from `src/sim/stats.ts` (nearest-rank `percentile`,
`createLatencyWindow`), and the snapshot carries p50 and p99 over the last few seconds.

`src/sim/models/cache.ts` drives the caching lesson: 24 keys with Zipf-like popularity in front of
a cache of a few slots and a database with two workers and a bounded queue. Reads hit or miss;
misses fetch from the database and fill a slot, evicting by LRU or LFU (ties broken by recency).
Entries can expire (TTL), writes are write-through or write-back (dirty entries are saved when
they leave and lost on a restart), and misses for the same key can be coalesced behind one fetch.
The learner can also start a batch scan (one-off keys that wait their turn at the database),
shift which keys are popular, and restart the cache. Besides hit rate and database load, the
snapshot counts what the challenges judge: duplicate fetches, lost writes, and which key sits in
which slot, so a lesson can check the mechanism itself rather than a noisy average.

`src/sim/models/rateLimiter.ts` drives the rate limiting lesson: a limiter in front of a server
with two workers and a two-place queue, so a burst handed to it all at once spills over. The
limiter runs one of four algorithms at `limit` a second: a fixed window (a counter that resets on
whole seconds), a sliding window (an exact log of the last second), a token bucket (tokens refill
continuously up to `burst`) or a leaky bucket (a line of `burst` places that lets one request out
every `1/limit` seconds). Requests reach the limiter on tick boundaries, which keeps every
decision exact and replayable. The learner can send a burst, burst on both sides of the next
window edge, or switch on spiky traffic. The snapshot keeps the last five seconds of decisions;
`busiestSecond()` turns them into "the most let through in any one second", which is what the
scene, the readouts and the challenges all judge.

`src/sim/models/workQueue.ts` drives the queues lesson: a producer, a line of messages and up to
six consumers that each take a fixed time per message. The policy decides what happens when more
comes in than goes out: keep everything (the line grows until the broker runs out of memory,
loses it all and restarts), drop what does not fit, or block, which pauses the producer until
there is room. Under back-pressure, messages on their way count against the room left, so nothing
sent is ever refused, and a paused producer makes no new messages. Consumers move before arrivals
in each tick and work takes a whole number of ticks, so the longest wait in a bounded queue is
exactly `capacity / drainRate` (Little's law); `expectedWaitMs()` and `longestWaitMs()` are the
two sides of that sum.

`src/sim/models/indexedTable.ts` drives the database indexes lesson: a table of three-row pages in
arrival order, with a B-tree on one column. Each query is a race between a full scan (every page)
and the index (one page per level, the leaves in range, then the table page of each match). Both
pay the same time per read, so the whole plan is worked out when the race starts and progress is
just elapsed time over `readMs`. Inserts and changed settings cut a race short, so the tree never
changes under one. The tree itself is `src/sim/btree.ts`, plain code with no clock: `insertKey`
does an insert at once, while `pathTo`, `placeKey`, `findOverfull` and `splitNode` let the model
play the same insert a step at a time. Snapshots reuse the same `pages` and `levels` objects until
something changes, which tells the scene when to lay the tree out again.

`src/sim/models/lsmTree.ts` drives the LSM trees lesson: writes collect in memory (and in a log),
full memory is flushed as a sorted table, and lookups check memory and then every table from newest
to oldest until they find the key. Merging is size-tiered with two tiers, so a merge always takes
neighbours by age and its result can take their place without changing which copy is newest. Keys
come from a fixed set of 48, which keeps updates common and the size bounded. At `MAX_TABLES`
writes stall until a merge makes room. A finished merge waits for the running lookup before it
swaps tables, so a lookup's steps can be planned when it starts. Bloom filters are faked by
`canSkip`, which hashes the table and key into a small chance of a wrong "maybe". `writeCost` counts
values written to tables per value taken in; the log is left out of it.

`src/sim/models/replicaSet.ts` drives the replication lesson: three servers with an append-only log
each, one of them the leader. Copies are sent in log order and arrive after the delay of the link
(double for server C), so a follower's log is always a prefix of the leader's. A write is saved
once `waitFor` is met, and every save makes its writer read it back, every other time right away.
A crash of the leader also cuts off the copies still on their way. After `detectMs` the follower
with the longest log is promoted, and `matchLeader` cuts every other log back to what it shares
with the new leader's. Only one server can be down at a time, so there is always one to promote.

`src/sim/models/shardRing.ts` drives the sharding lesson: 120 keys, up to six servers, and a rule that
gives every key a server (the remainder of its hash, or the next point on a hash ring). Hashes come
from `src/sim/hash.ts` and depend only on names, so the layout is the same for every seed; the names
were picked to give typical shares, not lucky ones. Each key has an `owner` (who holds it now) and a
`target` (who should). A change only sets targets and counts the difference; `moveKeys` then copies
keys over a few at a time, the old owner answers until its copy lands, and a server that was removed
stays until its last key is gone. Load is worked out from the keys a server holds instead of being
measured, so it doesn't jitter, and exactly the share above `SHARD_LIMIT` is turned away.

`src/sim/models/kafkaTopic.ts` drives the Kafka lesson: up to six partitions, each an array that only
grows, so an offset is simply an index. Every order sends four messages close together, and the
producer puts each in a random partition or in the one its key hashes to. A group is its consumers
plus one bookmark per partition. `assign` deals the partitions out in neighbouring runs, a consumer
handles one message at a time, and its bookmark moves when the message is done, so a change of the
team only makes the message under way start over. `handledSteps` remembers which steps of an order
the shipping team has seen; a step that comes before an earlier one is a mix-up. Reading something
again never counts as one. The reports team is a second group and shares nothing but the logs.

`src/sim/models/consumerGroup.ts` drives the Kafka delivery lesson, which is about what `kafkaTopic`
leaves out: saved offsets, crashes and handovers. A partition has a `position` (where its consumer is)
and a `saved` offset, and whoever takes over after a crash starts at `saved`. A payment counts how
often it was charged, so being charged twice or missed is a fact in the log and not a flag. A crash
or freeze is asked for first and strikes at the worst moment, between the charge and the save, which
makes it behave the same for every seed. It is noticed after `timeoutMs`; then `startHandover` pauses
partitions (all of them, or only those `plan` gives to somebody else) and `finishHandover` deals them
out. A partition is `lost` when its consumer was given up on: that consumer may still finish what it
had in hand once it wakes up, but its save is refused. While anything is going on the group isn't
`calm` and ignores further starts, stops, crashes and freezes.

`src/sim/models/raft.ts` drives the Raft election lesson. Each server only acts on its own term, vote,
timer and the messages it gets; `leaderOf` (the running leader of the latest term) is for the snapshot
and the bookkeeping, and no server ever looks at it to decide anything. Every message takes `MESSAGE_MS`, so
without a random extra all timers end in the same instant and votes stay split. A leader that is
crashed or frozen sends one last round of heartbeats first: that makes the others take as long as they
can to notice, and one crash comparable to the next. A crash keeps the term and the vote, as if they were
on disk. An `Outage` collects what happened without a leader (split votes, too few servers) and
becomes `lastOutage` when somebody wins. A quick replacement only counts once the new leader has held on
for `SETTLE_MS`, or timers shorter than a heartbeat could win by luck. There is no log, so a vote
never depends on how much a candidate has seen; that is in `raftLog.ts`.

`src/sim/models/raftLog.ts` drives the Raft log lesson. It is a model of its own rather than more of
`raft.ts`, so each stays readable: elections follow the same rules here, but with fixed timers and
without the bookkeeping about split votes. New writes travel with the heartbeat, at most `BATCH` per
message. A leader tracks a `Peer` per follower (`next` to send, `match` it surely has), and a follower
whose log doesn't fit answers `mismatch` with the place to try again, skipping a whole term at once.
A leader only counts copies of writes from its own term; older ones are confirmed along with them. A
cut is a set of servers on the smaller side: messages across it are marked `lost`, also those that were
already on their way. Clients write to every running leader, so both sides of a cut fill up.
`confirmed` is the list of writes some client was told are safe, and a test plays random crashes and
cuts to prove that none of them ever changes. `checkAbsence` judges how clients fared while servers
were missing, for the challenge about it.

`src/sim/models/ticketOffices.ts` drives the CAP lesson: two offices, each with its own copy of one seat
plan. A sale needs a yes from the other office, and only then is it copied over. A cut marks every
message and copy on its way as `lost`. The office never learns about the cut; its customer's timeout fires, and
`decideAlone` applies the rule (`refuse`, `sell` or `share`). After a cut the phase is `merging`: seats
that differ are compared one by one, the earlier sale wins, and the result stays up for `AGREED_MS` before the offices
open again. `record` holds what the latest cut did to the customers, and the challenges only read that.
Customers want one of the few best seats, so both offices go for the same ones and doubles don't depend on
luck. While the line works, `wishFor` avoids seats the other office is busy with, which leaves out ties.

`src/sim/models/tripBooking.ts` drives the distributed transactions lesson: a travel desk books trips with
three services, as two-phase commit or as a saga, and each trip keeps the plan it started with. A service
does one thing at a time. After a yes to two-phase commit it stays `busy` until `hearDecision`, and that is
the lock; walk-in customers queue behind it. `crash` only asks for a crash. It strikes in `isWorstMoment`:
after the last vote, or between two steps of a saga. Replies wait in the `inbox` while the desk is down, and
`restart` calls off every trip without a decision before it reads them. `work` is the history of what every
service did, `finished` lists the latest trips and `outage` holds what the latest crash did to the walk-ins.
The challenges read only those two.

`src/sim/models/edgeNetwork.ts` drives the CDN and DNS lesson: one origin, three edges and three cities
on a 1000 x 500 map (`PLACES`). Every message travels at the same speed, so `travelMs` is just distance.
A city keeps its DNS answer for the DNS TTL and asks again on its own when it runs out (an `expire`
event), so the time to move off a broken edge does not depend on traffic. `breakEdge` only asks for a
break: the cities sent to that edge ask DNS at once, and the edge breaks as their answer arrives, which
is the worst moment. Copies carry the version they were fetched with; a copy the origin sent before a
purge left is not kept. With `coalesce` on, an edge keeps one fetch per file in `fetchFor` and lets later
misses join it. `failover`, `update` and `launch` record what the latest break, update and launch did,
and the challenges read only those.

`createSimRun` (`src/render/simRun.ts`) listens to `sim.onInput` and takes a fresh snapshot after
every input, so a change made while paused shows at once.

**Time controls** (`timeControls.ts`) are a small store: play, pause, toggle, step (pauses, then
moves one tick), speed (`SPEEDS`, from ¼× to 4×) and reset. The store doesn't know about the
model; its owner passes `step` and `reset` callbacks. The render loop reads `controls.rate()` every
frame (0 while paused), React components read it through `useTimeState`, and
`TimeControlCluster` (`src/ui/`) is the play/step/speed pill any sandbox can drop in.

## Render loop

Drawing is separate. `createFixedStepLoop` (`src/render/fixedStepLoop.ts`) runs on
`requestAnimationFrame`, calls `tick()` as many times as simulated time requires (at most
`MAX_TICKS_PER_FRAME`, so a stall skips ahead rather than bursting) and then `draw(alpha)`, where
`alpha` is how far we are between the last tick and the next. Renderers keep the previous and
current snapshot and blend positions by `alpha`, which is why packets glide at 60 or 120 Hz while
the sim ticks at 20.

`useSimCanvas` (`src/render/useSimCanvas.ts`) wires that loop to a canvas: it sizes the backing
store at the device pixel ratio (capped at 2), uses an sRGB 2D context, and stops the loop when
the canvas scrolls off screen or the tab is hidden. Its `speed` option takes `controls.rate`, so
pausing holds the sim still while drawing (and easing) carries on.

Canvas colors come from the same CSS variables as the UI; a scene re-reads them when the theme
changes (`subscribeTheme`). Values that should glide rather than jump, like a server fading out or
a queue filling, are eased toward the snapshot each frame with a frame-rate independent
exponential. With reduced motion on, scenes skip the flying packets and breathing, and keep the
calm state changes.

### Drawing pieces

Scenes are built from small drawing functions in `src/render/`, each taking the 2D context and a
plain style object. A scene decides where things go and what state they show; the pieces decide
how they look, so every lesson shares one visual language.

| Module           | What it draws                                                                   |
| ---------------- | ------------------------------------------------------------------------------- |
| `geometry.ts`    | No drawing: points, the S-shaped `linkCurve`, easings, `easeToward`, `fitScene` |
| `palette.ts`     | Reads the theme's colors into a `RenderPalette`; `usePalette` keeps it current  |
| `text.ts`        | No drawing: `readableFont` grows small text on a shrunken canvas to 8 css px    |
| `fonts.ts`       | No drawing: `canvasFont(weight, size, family)` in the site's two typefaces      |
| `legend.ts`      | The key row under a scene: your marks, spaced by measured text and centered     |
| `node.ts`        | Breathing nodes, load glow, hover ring, and the crack on a dying node           |
| `link.ts`        | Curved links that fade when the node they lead to dies                          |
| `packet.ts`      | Glowing packets with a trail, served rings, dropped packets sinking away        |
| `queue.ts`       | A tube that fills like liquid and warms as it gets full                         |
| `gauge.ts`       | An arc dial with a lit tip, a readout and an optional target notch              |
| `series.ts`      | No drawing: a rolling window of samples and `niceCeiling` for chart axes        |
| `rateSampler.ts` | No drawing: turns a running total into smoothed per-second samples              |
| `chart.ts`       | A live line chart that scrolls smoothly between samples, with a threshold line  |

Scene text is set in design pixels, so a scene fitted to a phone shrinks its captions with it. Build
font strings with `canvasFont` (body face by default, `DISPLAY_FAMILY` for titles) and set them
with `ctx.font = readableFont(ctx, FONT)`: it reads the fit scale from the context (the
pixel ratio is recorded by `useSimCanvas`) and raises the size only when the text would land under
`MIN_TEXT_CSS_PX`, so wide screens draw exactly as designed. Because text can grow, don't place
labels side by side at fixed x positions: the key row under a scene goes through `drawLegendRow`,
which measures each word and spaces the items evenly.

The chart deserves a note. Samples arrive every few ticks, but the chart has to move every frame.
Each point is drawn one slot to the right of its resting place and slides left as the sampler's
`scroll` goes from 0 to 1, with the newest segment clipped at the right edge. The bead at "now"
glides from the previous value to the newest one and lands just as the next sample arrives, so
nothing ever jumps; the price is that the chart shows data one sample late.

Every piece takes an `animate` flag or a value the caller can hold still, which is how reduced
motion works: no packets, no breathing, no sloshing, and a chart that steps a sample at a time.
The kit page (`#/kit`) has a live gauge and chart fed by a real mini cluster, for checking changes
to these pieces in both themes.

Every live scene starts from `createSimRun` (`src/render/simRun.ts`): it bundles a model, its time
controls and the two snapshots the renderer blends between, with hooks for every tick (to sample a
chart from sim time, so pausing and speeding up chart correctly) and for reset. Charts sample on
the shared clock in `chartClock.ts` (`isChartSampleTick`, `chartScroll`), so every strip chart
moves at the same rhythm.

Scenes live in `src/render/scenes/`. The mini cluster scene is shared by the home hero and the
first lesson (`createMiniClusterRun`, `describeCluster`). The balancer scene draws the load
balancing lesson, with heavy requests as bigger dots, a turning dashed ring on a slowed server
and a p99 strip along the bottom (`createBalancerRun` owns the p99 series). `ServerHotspots` puts
an invisible `<button>` over each server of either layout, so the sim can be played with a
keyboard.

The cache scene draws the caching lesson around a tray of key chips: each chip is one cached key,
tinted warmer the more popular it is, glowing on a hit, popping into its slot when filled and
shrinking away when evicted. The entry the policy would evict next wears a dashed outline, a TTL
drains a thin bar, and unsaved write-back entries carry a violet dot. Requests waiting on a
coalesced fetch circle the tray's exit; a hit rate strip runs along the bottom (`createCacheRun`).

The limiter scene draws the rate limiting lesson. The limiter's insides follow the algorithm:
windows are a row of pips, one per request counted (a fixed window's fade out together on the
second, a sliding window's each drain away a second after they lit); the token bucket fills with
coins from a dripping tap; the leaky bucket holds the waiting requests, which ease down into
their places and drip out of a hole. Instead of a chart, a timeline along the bottom puts every
decision on an allowed or turned-away lane and shades the busiest second, red when it is over
the limit. No series is needed, so `createLimiterRun` is a plain `SimRun`.

The queue scene draws the queues lesson as a line you can see. Messages enter by the producer,
ease into place and snake toward the exit, shuffling up as consumers take the next one, and warm
from blue to amber to red the longer they wait. A bounded queue shows its free places; a full one
slides its door shut, and a paused producer stacks up the messages it is holding. Running out of
memory cracks the panel and drops everyone in line. Below, the length of the line is charted
(`createQueueRun`) under the live sum that turns it into a wait.

The index scene draws the database indexes lesson. Every row is a bar as tall as its value, so the
table is a jagged skyline and the leaves of the index a staircase. Pages and bars are tracked by
identity and eased to where `layoutIndex` puts them, which is all the animation a split or a
rebuild needs: a new page opens around its bars wherever they are coming from, and a new signpost
starts at the leaf bar it is a copy of. Along the bottom, the race puts one pip per page read on
two lanes, with the index's trips to the table in a warmer color.

The LSM scene draws the LSM trees lesson as layers of sediment: memory on top, then the tables on
disk with the newest first. Every key has its own column through all the layers, so a lookup is a
shaft down one column and its depth is its cost, and a merge is bars dropping straight down into
one layer behind a sweeping line. Memory already carries the id its table will have on disk, so a
flush is the same bars gliding to a new place. Copies that a newer layer hides are drawn faint.

The replica scene draws the replication lesson as one row per server, with the logs lined up by
position so that lag is a visible gap. Copies fall from the leader's row into the place they will
take, and reads rise to the place their write should be in. A write's color says how safe it is:
hollow until saved, amber with one copy, mint with two, red once a failover has lost it. The leader
is always the top row, so a failover is two rows trading places. The room per position follows the
settings rather than the current gap, or the picture would zoom with every write.

The shard scene draws the sharding lesson as a ring of keys beside one load bar per server. A key's dot
never moves, because its hash never changes; only its color does, when a new server gets it. Points
that join the ring grow their stretch out of their marker, over the stretches that stay, and points
that leave shrink back into it. Colors aren't the only clue: servers are named on the ring while they
have few points, and always in their row.

The topic scene draws the Kafka lesson as one column per partition that fills from the top. Nothing
leaves a column when it is read; a bookmark moves up beside it, one side for each team. Consumers are
bars under the columns, exactly as wide as the partitions they read, so a change of the team is bars
splitting and merging, and an idle consumer visibly has no column. Tiles are colored by order and
carry its number and step; in narrow columns four pips replace the word. Mix-ups are dashed as well
as red.

The group scene draws the Kafka delivery lesson as a tape deck. Every partition is a tape running to
the left under a read head that never moves, so what waits is always right of it. The bookmark is
pinned to the tape, and the stretch between pin and head is tinted: behind the head a crash would
repeat it, ahead of it a crash would skip it. A takeover winds the tape to the pin. Tapes and links
wear the color of their consumer, and links swing over when a partition changes hands.

The Raft scene seats five servers around a ring of ballots with the term in its middle. Every server has
the segment in front of it and fills it with the color of whoever it votes for, so a majority is three
segments of one color. Timers are rings around the servers; the leader has none and is filled instead.
`raftLink` bends every link around the ballots. The lesson's accent is coral, but red still means trouble in
the scene, so no server wears it.

The Raft log scene lines up five logs by position. Writes wear the color and number of their term, are
hollow while they wait and solid once their server knows they are confirmed. One line runs through all
rows at that point: it bends while the news travels and tears when the network is cut, when
`logRowYs` moves the smaller side to the bottom. `logPitchFor` zooms out to keep everything in view that
still waits on a running server. Thrown away writes turn red and sink slowly behind their replacements.

The ticket scene draws one round theatre in which each half is the whole plan of one office, mirrored in
the middle. Plans that agree look symmetric, so a difference shows without any label. `seatSpot` keeps the
two halves mirrored however far the tear has opened, and every copy flies straight across. West sells
round seats and East square ones, so they differ by more than color.

The trip scene is a roll of paper that moves to the left, with one line per service. A bar is as long as
the service was taken, so two-phase commit looks like a chord, a saga like a staircase, and a lock that
nobody lifts like a striped bar without an end. `paperX` turns a moment into a place, and it uses the time
blended between two ticks, so the paper never stutters. `fadePaper` wipes the old end with
`destination-out`, so it has to run before anything that isn't on the paper is drawn.

The edge scene is a small night map: land is a field of faint dots, cities are clusters of warm lights,
and every trip is an arc that bows upward like a flight path (`arcBetween`, symmetric so a reply uses
the same arc backwards). `toScene` maps the model's map into the design space, so the length of an arc
is the time a trip takes. Each edge wears a ring with one notch per file that shrinks as the copy ages
and turns amber when the origin has something newer, and each city has a ring for how long its DNS
answer is still good. The line from a city to its edge glides over when DNS names another one.

## Lessons (`src/lessons/`)

Every lesson has the same four parts: a stepped **story**, a live **sandbox**, **challenges**, and
a **recap and quiz**. The format is plain typed data in `types.ts`:

- `LessonEntry` is what the registry holds: id, title, summary, accent, minutes, `keywords` for
  the search, `size` (how many challenges and questions, so lists can say it without loading the
  lesson; a test keeps it honest), and a `load()` that imports the rest. Vite splits each lesson's content into its own chunk, so the lessons
  list never loads a simulation.
- `LessonContent` is the rest: story steps and a `StoryScene` component that animates between
  them, the `Sandbox` component, the challenges, the recap and the quiz. `defineLesson<M>()`
  checks the sandbox and challenges against the same metrics type `M`.
- Story scenes are SVG with Framer Motion. `LoopingDot` is the shared request dot that loops
  along a path of points.

`registry.ts` is the only list of lessons. The lessons page, the routes, "next lesson" links,
search, the learning path and the progress map all read from it.

Inside a lesson folder, `challenges.ts` holds the metrics type and the checks, and most lessons
have a `tracker.ts` that turns snapshots into those metrics. Keeping the tracker out of the
sandbox component is what lets `challenges.test.ts` play a challenge on the real model, over many
seeds, without drawing anything. The page itself lives in `page/`: `LessonPage.tsx` lays out the
four parts and owns the running challenge, and `useLessonContent.ts` loads the lesson's chunk and
reports a failed load instead of spinning forever.

### How a challenge runs

```
Sandbox ──report(metrics)──▶ LessonPage ──challenge.check(metrics)──▶ status
   ▲                              │
   └── SandboxFrame ◀── ChallengeContext (title, progress, note) ──┘
```

A sandbox reports a few numbers a few times a second (`report`). The page runs the active
challenge's `check`, which is a pure function from metrics to `{ progress, done, note }`, and
shares the result through `ChallengeContext`. `SandboxFrame` shows it on a card above the
scene with a progress ring; when `done` turns true the ring closes, sparks burst, a toast appears and the
result is saved. Starting a challenge remounts the sandbox, so every attempt starts from the same
seeded run. Because `check` is pure, challenges are unit tested without any drawing.

### Sandbox frame and time controls

`SandboxFrame` is the shared layout: stage (canvas) on the left with the time bar, the shortcuts
card and the readouts under it, knobs on the right. On wide screens the stage column sticks below
the header while a long panel scrolls past, so the learner always sees what a knob did (the
section uses `overflow: clip` rather than `hidden` so sticky still works). On phones it stacks:
stage, knobs, then readouts. It wires the time
shortcuts (Space play/pause, `.` step, `[` `]` speed, `R` reset; see `src/ui/timeShortcuts.ts`)
while focus is inside the sandbox, or on the page itself since there is one sandbox per lesson.
Shortcuts never fire while typing in a field or while a sheet (any modal dialog) is open, and
Space on a button still presses the button.

### Accessibility

The shared pieces carry most of it, so a new lesson gets it for free:

- **Reading out:** the canvas is hidden from screen readers; `narration` and the challenge note go
  to a live region instead. `useCalmText` slows it down: a new sentence is read soon, one whose
  numbers merely moved waits 15 seconds.
- **Focus:** starting a challenge focuses the sandbox, jumping to a part focuses its heading, and
  the quiz moves on to each new question. `Button` uses `aria-disabled`, so a button that switches
  itself off keeps its focus.
- **Reduced motion:** scenes get `animate: false` and leave out everything that flies, while
  counts, colors and charts keep up.
- **Names:** a control's accessible name contains the words it shows (the speed button says
  "normal speed, 1×"), so voice control users can say what they see. Where a label changes with
  the screen size, only one version is displayed at a time and that one is the name.
- **Contrast:** light mode accents are dark enough for 4.5:1 both as text on the page and under
  white text on a button. A disabled slider fades its track, not its words.
- **Checked by axe:** `e2e/a11y.spec.ts` runs axe on every page in both themes and both sizes,
  plus open sheets, a running challenge and an answered quiz. Most checks run with reduced motion;
  a few pages full of controls run with motion on too, because Framer Motion adds attributes of its
  own (`whileTap` gives an element a tab stop, which is why the `Toggle` knob sets `tabIndex={-1}`).

### Saved progress

`progress.ts` keeps, per lesson, the furthest story step, finished challenge ids and the best
quiz score in localStorage (`sysplay.progress`). Reads are defensive: anything malformed is
dropped, and if storage refuses writes the progress still holds for the visit. Progress saved in
another open tab is picked up at once (`watchOtherTabs` in `src/ui/otherTabs.ts`), so two tabs never
write over each other. Components read it through `useLessonProgress`.

## The design board (`#/build`)

"Design a system" lets learners put a system together themselves. It is split so that each piece can
be read, and tested, without the others:

- **The design** (`src/sim/design.ts`) is plain data: components on an 8 x 5 grid and one-way links.
  Every edit is a pure function that returns a new design, or the same object if nothing changed.
  `KIND_INFO` holds everything that differs between kinds, including who may send requests to whom.
  `linkProblem` puts a refusal into words, and it never allows a circle, so every request comes to an
  end. `parseDesign` replays a saved design through the same rules.
- **Geometry** (`src/render/boardGeometry.ts`) places cells and shapes cables. It works along and across
  the way requests travel and swaps the axes on narrow screens, which is how the board turns to
  portrait without anything else knowing. `cableBow` bends a cable around components in its way.
- **State** (`src/pages/build/designStore.ts`) keeps a design with undo and redo. The free design is
  saved under `sysplay.design`, and every scenario has its own next to it (`sysplay.design.<id>`).
  An edit made in another open tab arrives as one more undo step, so the tabs never save over
  each other.
- **Behaviour** (`src/pages/build/useDesignBoard.ts`) turns gestures and keys into edits and into the
  sentence that is read out. Undo and redo read out what they changed, worked out by `describeEdit`
  from the designs before and after. The components around it only draw.
- **Movement** (`src/pages/build/boardMotion.ts`) holds the position of every component as motion
  values. Parts and cables read the same ones, so they stay joined, and dragging never re-renders
  React. The middle of a cable follows on a looser spring, which makes it swing.

- **Traffic rules** (`src/sim/trafficRoutes.ts`) say what each kind can handle, what it costs, and which
  calls it makes for one read or write. Components of the same kind share the work; different kinds
  each have their own job.
- **Traffic** (`src/sim/models/designTraffic.ts`) applies those rules in three ways. Streams push whole
  amounts of requests through the design each tick and decide who is overloaded, without randomness.
  Probes walk single requests through the result for the answer times and errors. Dots are the few
  requests slow enough to watch, and influence nothing. An edit swaps the design while traffic runs.
- **The report** (`src/sim/trafficReport.ts`) names the bottleneck in one sentence.
- **Drawing traffic**: `useBoardTraffic.ts` runs the model outside React. `TrafficCanvas` draws dots on
  the cables' live curves (`boardMotion.cables`) and moves the liquid in the components every frame,
  while text reads a snapshot four times a second through `useTrafficValue`.

A component wakes up once a client's requests can reach it (`liveParts`), in the order they get there.
To add a kind of component, extend `PartKind` and `KIND_INFO`, give it numbers in `PART_SPECS` and a
case in `callsFor`, then a color in `kindColors.ts` and a shape in `PartGlyph.tsx`; the compiler points
at all of them.

### Scenarios (`#/build/:id`)

A scenario puts the same designer to work: a product, a budget, an answer time to reach and a launch.

- **The data** (`src/sim/scenarios.ts`) lists the phases of the launch (traffic, and what breaks) and
  what is on the board at the start. `checkGoals` judges a snapshot, `launchProblem` says why a design
  can't be launched yet.
- **The launch** (`src/sim/launch.ts`) plays the phases next to the traffic model, one call per tick,
  using only inputs a learner has too. It begins with a reset, so a design always gets the same
  result. After a failure it plays on, so there is something to see. Changing the system, the traffic
  or a broken part on the way calls it off.
- **The page**: `useLaunchDay.ts` ties a launch to the running board, `LaunchPanel` shows the goals and
  the verdict, and `LaunchTrack` draws the traffic as a hill (`src/render/launchProfile.ts`).

To add a scenario, add an entry to `SCENARIOS`, then a design that should get through and the
tempting ones that shouldn't to `scenarios.test.ts`. It plays them all with several seeds.

## Progress map and achievements (`#/learn/progress`)

Finished scenarios are saved like challenges, under the id `build` in the lesson progress. The map
(`src/pages/progress/`) turns the saved progress into stops (`mapStops`) and lays them out on one
winding cable (`mapLayout`). Achievements (`src/lessons/achievements.ts`) are never saved: each one is
a question about the progress, so adding one to the list is all it takes. `AchievementNews` compares
before and after every change and shows a toast for new ones.

## Learning path (`#/learn/path`)

`src/lessons/path.ts` groups the lessons into chapters and lists the answers to "what do you know
already?", each pointing at a chapter. `learningPath` combines that with the saved progress: the
chapters before the chosen start may be skipped, and "next up" is the first unfinished lesson from
there on. A test checks that the chapters hold every lesson once, in registry order. The page
(`src/pages/PathPage.tsx` and `src/pages/path/`) draws them as one trail and remembers the chosen
start in `sysplay.pathStart`.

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

### Offline

After the first visit the whole site works without a network. `scripts/service-worker.ts` is a
small Vite plugin plus the worker itself: at build time it writes `dist/sw.js` with the list of
every built file and a version hashed from their names and contents. `src/shell/offline.ts`
registers it after the page has loaded (production builds only) and shows a one-time "works
offline" toast. The worker:

- downloads every file when it installs (about 1.5 MB before gzip; the site is small enough that
  picking and choosing is not worth it),
- answers page loads from the network first, so a deploy shows up at once, and from the saved
  page when offline,
- answers hashed assets from the cache (with `ignoreVary`, because servers send `Vary: Origin`
  and module scripts carry an Origin header) and saves any it had to fetch,
- keeps the previous build's cache next to the current one, so a tab that was opened before an
  update can still lazy-load its own chunks.

`public/manifest.webmanifest` and the icons in `public/icons/` make the site installable as an
app. Playwright blocks service workers in every test except `e2e/offline.spec.ts`, so other tests
always see the network.

## Testing

- **Unit tests** (Vitest + Testing Library) sit next to the code as `*.test.ts(x)`. They run in
  two projects: `sim` (everything under `src/sim/`, in plain Node) and `app` (components, lessons
  and scripts, in jsdom). `npx vitest run --project sim` is the quick loop while working on a
  model. `src/lessons/registry.test.ts` loads every lesson and checks it follows the format, so a
  new lesson is covered as soon as it is registered.
- **Challenge plays**: each lesson's `challenges.test.ts` drives the real model the way a learner
  would, over several seeds, and expects the right idea to pass and the tempting wrong ones to
  fail. `src/sim/scenarios.test.ts` does the same for the design board's scenarios with good and
  tempting designs. When a model's numbers change, these are the tests that say whether the
  lessons still teach what they claim.
- **End-to-end tests** (Playwright) in `e2e/` run on the built site at 1280 px and 360 px wide.
  They also check that the page makes no requests to other hosts. `e2e/a11y.spec.ts` runs axe
  (WCAG 2.1 A/AA and best practices) on every page; each check retries for a few seconds, so a card
  that is still fading in does not count as low contrast, but a real problem stays and fails.
  `e2e/story.spec.ts` steps through every lesson's story and fails if any SVG label draws smaller
  than 8 css px, the same floor canvas scenes keep with `readableFont`; on the 360 px project the
  scenes are scaled down to about 0.8, so this is where a too-small label shows up.
