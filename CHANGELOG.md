# Changelog

All notable changes to SysPlay are written down here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- The key under each lesson scene spaces itself by its words, so nothing crowds when the text
  grows on small phones.
- The smallest labels in five story scenes (cache ages, rate limit windows, the Raft term, ring
  keys and Kafka events) grew a little, so they stay readable on a 360 px phone.
- Lesson cards side by side are the same height, with their reading time on one line.
- The lessons and design kit pages line up with the header and footer like every other page.
- On tablets the home page puts the live demo under the headline instead of squeezing both into
  two narrow columns.
- Spelling is British throughout (colour, cancelled, data centres), as in the rest of the
  lessons; searching for "colors" still finds the design kit.
- Screen reader updates in the LSM and Kafka sandboxes agree with their numbers ("1 value is
  lost", "one of them has no partition") and no longer run two sentences together.
- Every count in the lessons, scenes and search reads right for one ("1 time", "1 visitor"),
  and the Raft, Kafka, CAP, saga and CDN texts are a little clearer.
- With reduced motion on, loading placeholders stay still and the end of a cable being pulled on
  the design board fades in instead of springing.
- Screen reader updates in the first chapter read right at a limit of one ("1 request a second",
  "1 unsaved write has been lost").
- On the design board, undo and redo tell a screen reader what came back or went away ("Undone:
  Server 2 added."), and leaving a keyboard connection with Escape is announced too.
- The footer no longer jumps down while a lesson or the design board loads (it showed up early
  and was pushed away when the page arrived).
- Every switch is a single stop for the Tab key again; its knob had quietly become a second,
  invisible one.
- Search finds “Little’s law” whichever apostrophe you type; phone keyboards use a curly one,
  which used to find nothing.
- A mistyped or outdated address shows “Nothing here” with a link home, instead of quietly
  opening the home page under the wrong address.
- A scenario address that doesn’t exist shows the same calm message, with a link to the design
  board.
- With SysPlay open in two tabs, a challenge finished in one shows in the other at once, and the
  other tab no longer wipes it out the next time it saves. Switching between dark and light, or
  picking where the learning path starts, follows in every open tab too.
- The design board in a second tab follows edits made in the first (undo brings back what you
  had), instead of saving its older copy over them.
- On the design board, undo in the search field undoes your typing again, instead of quietly
  taking back the last change to your design behind it.
- The shortcuts sheet lists Ctrl+Y for redo on the design board, and the board's own key help
  says ⌘ Z on a Mac.
- With the shortcuts sheet open over a lesson, Space and the speed keys no longer pause or speed up
  the sandbox behind it after a click on the sheet.

## [1.0.0] - 2026-12-25

The first full release.

### Lessons

Sixteen lessons in five chapters. Each one has a stepped story, a live sandbox with play, pause,
step, speed and reset plus controls to break things, two or three challenges with instant
feedback, a recap and a short quiz.

- **One service, many visitors:** Your first system, Load balancing (round robin, least
  connections, weighted; slow and dead servers), Caching (LRU and LFU, TTLs, write-through and
  write-back, stampedes and request coalescing), Rate limiting (fixed and sliding windows, token
  and leaky buckets), Queues and back-pressure (keep, drop or block; Little's law).
- **Where the data lives:** Database indexes (B-tree splits, range queries, covering indexes), LSM
  trees (flushes, merges, Bloom filters, crash replay), Replication (lag, write acknowledgements,
  failover), Sharding and consistent hashing (remainder against a hash ring, virtual nodes, hot
  keys).
- **Messages in motion:** Kafka basics (partitions, keys, consumer groups, offsets, rewinds), Kafka
  delivery (at most once, at least once, harmless repeats, rebalances).
- **Agreeing across machines:** Raft leader election, Raft log replication, CAP and partitions,
  Distributed transactions (two-phase commit and sagas).
- **Out in the world:** CDN and DNS (edge caching, TTLs, purges, a failing edge, a launch spike at
  the origin).

### Design a system

- A board where you drag out clients, load balancers, servers, caches, queues and databases and
  connect them with snapping links.
- Live traffic through your own design, up to 20,000 requests a second, with latency, errors and
  cost, and a report that names the bottleneck.
- Five scenarios, from a small blog to a cup final, each with a budget and a launch day to
  survive.

### Finding your way

- A learning path in five chapters, with the option to start further along.
- A progress map and a handful of achievements. Progress is kept in local storage.
- A command palette (Ctrl+K or Cmd+K, or `/`) to search lessons, scenarios and pages, and a sheet
  of every keyboard shortcut (`?`).

### Look and feel

- Dark and light themes with a soft circular reveal between them.
- Simulations drawn on canvas at up to twice the pixel ratio, interpolated between sim ticks so
  motion stays smooth at any speed, paused when off screen.
- Canvas text stays readable on small phones.

### Accessibility

- Every sandbox works from the keyboard, with visible focus everywhere and a skip link.
- Screen reader narration of what each simulation is doing, paced for listening.
- Reduced motion swaps flying packets and breathing for calm state changes.
- Colors pass WCAG AA in both themes, checked with axe on every page.

### Offline and speed

- Pages load in their own chunks and are fetched in the background once the first page is up.
- After the first visit the whole site works offline, and it can be installed as an app.
- Deploys keep the previous build's files, and an open tab offers a reload when a new version
  lands instead of breaking.

[Unreleased]: https://github.com/siddichandu02/sysplay/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/siddichandu02/sysplay/releases/tag/v1.0.0
