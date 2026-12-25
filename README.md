# SysPlay

Learn system design by playing with it.

SysPlay turns system design concepts into live simulations you can poke, break and fix. Send
traffic through a load balancer, kill a server, partition a Raft cluster, watch a cache stampede
happen, then fix it.

**Live site:** https://siddichandu02.github.io/sysplay/

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/media/home-light.webp">
  <img src="docs/media/home-dark.webp" alt="The SysPlay home page: the headline 'Learn system design by playing with it.' next to a live load balancer simulation with a traffic slider." width="100%">
</picture>

## What's inside

Each lesson follows the same shape:

1. **Story:** a short, stepped explainer of why the concept exists.
2. **Sandbox:** the live simulation, with play, pause, step, speed and controls to break things.
3. **Challenge:** a concrete goal with instant feedback.
4. **Recap and quiz:** the key takeaways and a few questions.

<img src="docs/media/cdn-lesson.webp" alt="The CDN and DNS sandbox: three cities on a night map with an edge server near each and one far origin. A new file launches, the edges fetch it from the origin, and the share served from the edges climbs." width="100%">

Sixteen lessons, in five chapters:

| Chapter                    | Lessons                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| One service, many visitors | Your first system, Load balancing, Caching, Rate limiting, Queues and back-pressure      |
| Where the data lives       | Database indexes, LSM trees, Replication, Sharding and consistent hashing                |
| Messages in motion         | Kafka basics, Kafka delivery                                                             |
| Agreeing across machines   | Raft leader election, Raft log replication, CAP and partitions, Distributed transactions |
| Out in the world           | CDN and DNS                                                                              |

There is also a board where you **design a system** of your own: drag out clients, load balancers,
servers, caches, queues and databases, connect them, and run up to 20,000 requests a second through
it to see what gives way first. Five scenarios, from a small blog to the night of a cup final, come
with a budget and a launch day your design has to survive.

<img src="docs/media/design-board.webp" alt="The design board: a client, a load balancer, two servers and a database. Traffic is raised to 10,000 requests a second, both servers turn red at 500% and the report names server 1 as the bottleneck." width="100%">

A learning path groups the lessons into five chapters and lets you start further along if you
know the basics. A map keeps track of what you have finished, along with a few achievements.
Press Ctrl+K (or Cmd+K) anywhere to search, and `?` for every keyboard shortcut.

Everything runs in your browser. There's no backend, no account and no tracking. Progress is
saved in local storage. After your first visit the whole site works offline, and you can install
it as an app from the browser menu.

## Running it locally

You need Node.js 20 or newer.

```sh
npm install
npm run dev
```

Then open http://localhost:5173/sysplay/.

| Command              | What it does                                       |
| -------------------- | -------------------------------------------------- |
| `npm run dev`        | Start the dev server                               |
| `npm run build`      | Typecheck and build the production site to `dist/` |
| `npm run preview`    | Serve the production build                         |
| `npm run lint`       | ESLint and Prettier checks                         |
| `npm run typecheck`  | TypeScript in strict mode                          |
| `npm run test`       | Unit tests (Vitest)                                |
| `npm run test:e2e`   | End-to-end tests on the production build           |
| `npm run test:watch` | Unit tests, rerun on every change                  |
| `npm run format`     | Fix formatting with Prettier                       |

## Tech

React 18, TypeScript, Vite, Tailwind CSS and Framer Motion. Simulations run on a small,
deterministic engine written for this project. Tests use Vitest, Testing Library and Playwright.
The site deploys to GitHub Pages from `main`.

## How it fits together

- **`src/sim/`** is a plain TypeScript engine with a seeded random generator, a simulated clock
  and an event queue. It never touches React or the DOM, so the same inputs always replay the same
  run, and every model is tested in Node. Each concept is one model in `src/sim/models/`.
- **`src/render/`** draws those models on canvas. The sim ticks 20 times a second; the render loop
  runs at the display's refresh rate and blends between the last two ticks, so packets glide.
- **`src/lessons/`** has one folder per lesson and one registry that lists them. A lesson is
  typed data (story, sandbox, challenges, recap, quiz), and each challenge is a pure check over
  the numbers its sandbox reports.
- **`src/ui/`** and **`src/shell/`** are the design system and the frame around every page.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) goes through each part in detail, and
[CONTRIBUTING.md](CONTRIBUTING.md) walks through adding a lesson.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). What
changed in each release is in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
