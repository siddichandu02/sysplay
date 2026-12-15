/**
 * Landing page. It introduces the project and the topic families; the live,
 * pokeable hero simulation replaces the illustration once the sim engine and
 * render layer exist.
 */
import { ThemeToggle } from '../ui/ThemeToggle';
import { HeroDiagram } from './home/HeroDiagram';

/** Topic families, each with the accent color it uses across the site. */
const TOPIC_FAMILIES = [
  { name: 'Networking', example: 'load balancing, CDNs', color: 'bg-networking' },
  { name: 'Storage', example: 'indexes, LSM trees', color: 'bg-storage' },
  { name: 'Messaging', example: 'queues, Kafka', color: 'bg-messaging' },
  { name: 'Consensus', example: 'Raft, replication', color: 'bg-consensus' },
  { name: 'Caching', example: 'LRU, TTLs, stampedes', color: 'bg-caching' },
] as const;

/** The landing page shown at the root route. */
export function HomePage() {
  return (
    <div className="relative min-h-dvh overflow-hidden">
      {/* Soft pools of light behind the content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-messaging/15 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-48 -right-32 h-[420px] w-[520px] rounded-full bg-networking/10 blur-[120px]"
      />

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 pt-8">
        <span className="font-display text-lg font-semibold tracking-tight">SysPlay</span>
        <ThemeToggle />
      </header>

      <main className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 pt-16 pb-24 md:grid-cols-[1.1fr_1fr] md:pt-28">
        <section>
          <h1 className="max-w-[14ch] text-5xl leading-[1.02] font-semibold text-balance sm:text-6xl lg:text-7xl">
            Learn system design by playing with it.
          </h1>
          <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-mist">
            Every concept is a live simulation. Send traffic through a load balancer, kill a server,
            partition a cluster, and watch what happens. The first lessons are being built right
            now.
          </p>
          <ul className="mt-10 grid max-w-md gap-3" aria-label="Topics covered">
            {TOPIC_FAMILIES.map((topic) => (
              <li key={topic.name} className="flex items-baseline gap-3">
                <span
                  className={`size-2.5 shrink-0 translate-y-[-1px] rounded-full ${topic.color}`}
                />
                <span className="font-medium">{topic.name}</span>
                <span className="text-mist">{topic.example}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="flex justify-center rounded-[28px] border border-line bg-surface p-6 shadow-soft backdrop-blur-xl sm:p-10">
          <HeroDiagram />
        </div>
      </main>
    </div>
  );
}
