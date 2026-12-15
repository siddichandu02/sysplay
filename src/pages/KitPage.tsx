/**
 * Design kit: every base component on one page, arranged the way they will
 * be used in a lesson sandbox. It is the place to check a change to the design
 * system in both themes, and what the e2e tests click through.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ACCENTS, accentVar, type Accent } from '../ui/accent';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Slider } from '../ui/Slider';
import { ThemeToggle } from '../ui/ThemeToggle';
import { showToast } from '../ui/toast';
import { Toggle } from '../ui/Toggle';
import { Tooltip } from '../ui/Tooltip';

const ACCENT_LABELS: Record<Accent, string> = {
  networking: 'Networking',
  storage: 'Storage',
  messaging: 'Messaging',
  consensus: 'Consensus',
  caching: 'Caching',
};

/** Small play/step/reset glyphs for the time-control demo. */
const icons = {
  play: (
    <svg viewBox="0 0 16 16" fill="currentColor">
      <path d="M4.5 2.8v10.4a.6.6 0 0 0 .9.5l8.4-5.2a.6.6 0 0 0 0-1L5.4 2.3a.6.6 0 0 0-.9.5Z" />
    </svg>
  ),
  pause: (
    <svg viewBox="0 0 16 16" fill="currentColor">
      <rect x="3.5" y="2.5" width="3" height="11" rx="1" />
      <rect x="9.5" y="2.5" width="3" height="11" rx="1" />
    </svg>
  ),
  step: (
    <svg viewBox="0 0 16 16" fill="currentColor">
      <path d="M3 3.2v9.6a.6.6 0 0 0 .9.5l7.2-4.8a.6.6 0 0 0 0-1L3.9 2.7a.6.6 0 0 0-.9.5Z" />
      <rect x="11.5" y="2.5" width="2" height="11" rx="1" />
    </svg>
  ),
};

/** The design kit page at #/kit. */
export function KitPage() {
  const [playing, setPlaying] = useState(false);
  const [traffic, setTraffic] = useState(240);
  const [servers, setServers] = useState(3);
  const [showPaths, setShowPaths] = useState(true);
  const [chaos, setChaos] = useState(false);

  return (
    <div className="relative min-h-dvh overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-48 -left-40 h-[480px] w-[640px] rounded-full bg-storage/10 blur-[120px]"
      />
      <header className="relative mx-auto flex max-w-5xl items-center justify-between px-6 pt-8">
        <Link to="/" className="font-display text-lg font-semibold tracking-tight">
          SysPlay
        </Link>
        <ThemeToggle />
      </header>

      <main className="relative mx-auto max-w-5xl px-6 pt-14 pb-28">
        <h1 className="text-headline font-semibold sm:text-display">Design kit</h1>
        <p className="mt-4 max-w-[56ch] text-body text-mist">
          The pieces every lesson is built from. Try them in both themes; everything here should
          feel soft, quick and calm.
        </p>

        <div className="mt-12 grid gap-6 md:grid-cols-[1.25fr_1fr]">
          <Card radius="panel" className="p-6 sm:p-8">
            <h2 className="text-title font-semibold">Sandbox controls</h2>
            <p className="mt-1.5 text-sm text-mist">
              {playing ? 'Simulation running' : 'Simulation paused'}, {traffic} requests per second
              across {servers} servers.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Button
                variant="primary"
                accent="networking"
                icon={playing ? icons.pause : icons.play}
                onClick={() => setPlaying((value) => !value)}
              >
                {playing ? 'Pause' : 'Play'}
              </Button>
              <Tooltip content="Advance one tick">
                <Button icon={icons.step} disabled={playing}>
                  Step
                </Button>
              </Tooltip>
              <Button variant="ghost" onClick={() => setTraffic(240)}>
                Reset
              </Button>
            </div>

            <div className="mt-8 grid gap-7">
              <Slider
                label="Traffic"
                value={traffic}
                min={0}
                max={1000}
                step={10}
                onChange={setTraffic}
                format={(value) => `${value} rps`}
              />
              <Slider
                label="Servers"
                value={servers}
                min={1}
                max={8}
                onChange={setServers}
                accent="storage"
              />
            </div>

            <div className="mt-8 flex flex-wrap gap-x-8 gap-y-4">
              <Toggle label="Show request paths" checked={showPaths} onChange={setShowPaths} />
              <Toggle
                label="Random failures"
                checked={chaos}
                onChange={setChaos}
                accent="consensus"
              />
            </div>
          </Card>

          <div className="grid gap-6">
            <Card tilt className="p-6 sm:p-7">
              <h2 className="text-title font-semibold">Break things</h2>
              <p className="mt-1.5 text-sm text-mist">
                Actions that change the system report back with a toast.
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Button
                  variant="primary"
                  accent="consensus"
                  onClick={() =>
                    showToast({
                      title: 'Server 2 is down',
                      description: 'The load balancer stops sending it traffic.',
                      tone: 'warning',
                    })
                  }
                >
                  Kill a server
                </Button>
                <Button
                  onClick={() =>
                    showToast({
                      title: 'Challenge complete',
                      description: 'p99 latency stayed under 100 ms.',
                      tone: 'success',
                    })
                  }
                >
                  Finish challenge
                </Button>
              </div>
            </Card>

            <Card className="p-6 sm:p-7">
              <h2 className="text-title font-semibold">Topic colors</h2>
              <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 md:grid-cols-2">
                {ACCENTS.map((accent) => (
                  <li key={accent} className="flex items-center gap-2.5 text-sm">
                    <span
                      aria-hidden="true"
                      className="size-3 rounded-full"
                      style={{ background: accentVar(accent) }}
                    />
                    {ACCENT_LABELS[accent]}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
