/**
 * Landing page: the tagline, the topic families, and a live system the
 * visitor can break right away. Playing comes before reading.
 */
import { Link } from 'react-router-dom';
import { LESSONS, lessonPath } from '../lessons/registry';
import { Card } from '../ui/Card';
import { HeroSim } from './home/HeroSim';

/** Topic families, each with the accent color it uses across the site. */
const TOPIC_FAMILIES = [
  { name: 'Networking', example: 'load balancing, CDNs', color: 'bg-networking' },
  { name: 'Storage', example: 'indexes, LSM trees', color: 'bg-storage' },
  { name: 'Messaging', example: 'queues, Kafka', color: 'bg-messaging' },
  { name: 'Consensus', example: 'Raft, replication', color: 'bg-consensus' },
  { name: 'Caching', example: 'LRU, TTLs, stampedes', color: 'bg-caching' },
] as const;

/** Where "Start the first lesson" goes. */
const FIRST_LESSON = LESSONS[0];

/** The landing page shown at the root route. */
export function HomePage() {
  return (
    <main className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 pt-10 pb-12 md:grid-cols-[1.1fr_1fr] md:pt-20">
      <section>
        <h1 className="max-w-[14ch] text-5xl leading-[1.02] font-semibold text-balance sm:text-6xl lg:text-7xl">
          Learn system design by playing with it.
        </h1>
        <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-mist">
          Every concept is a live simulation. The one on this page is real: take a server down, turn
          up the traffic, and watch the load balancer cope until it can't.
        </p>
        {FIRST_LESSON && (
          <Link
            to={lessonPath(FIRST_LESSON.id)}
            className="mt-8 inline-flex h-11 items-center rounded-full bg-networking px-5 text-[0.9375rem] font-medium text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_24px_-12px_var(--sp-networking)] transition-shadow duration-200 hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_32px_-8px_var(--sp-networking)]"
          >
            Start the first lesson
          </Link>
        )}
        <Link
          to="/build"
          className="mt-8 ml-2 hidden h-11 items-center rounded-full px-5 text-[0.9375rem] font-medium text-mist transition-colors duration-200 hover:bg-surface-hover hover:text-ink sm:inline-flex"
        >
          Design a system
        </Link>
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

      <Card radius="panel" role="region" aria-label="Live system" className="p-5 sm:p-8">
        <HeroSim />
      </Card>
    </main>
  );
}
