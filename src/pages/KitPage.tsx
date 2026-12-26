/**
 * Design kit: every base component on one page, arranged the way they will
 * be used in a lesson sandbox. It is the place to check a change to the design
 * system in both themes, and what the e2e tests click through.
 */
import { useRef, useState } from 'react';
import { useTimeState } from '../render/useTimeControls';
import { createTimeControls } from '../sim/timeControls';
import { ACCENTS, accentVar, type Accent } from '../ui/accent';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { LiveReadouts } from './kit/LiveReadouts';
import { Slider } from '../ui/Slider';
import { showToast } from '../ui/toast';
import { Toggle } from '../ui/Toggle';
import { TimeControlCluster } from '../ui/TimeControlCluster';
import { useTimeShortcuts } from '../ui/timeShortcuts';

const ACCENT_LABELS: Record<Accent, string> = {
  networking: 'Networking',
  storage: 'Storage',
  messaging: 'Messaging',
  consensus: 'Consensus',
  caching: 'Caching',
};

const START_TRAFFIC = 240;
const START_SERVERS = 3;

/** The design kit page at #/kit. */
export function KitPage() {
  const [traffic, setTraffic] = useState(START_TRAFFIC);
  const [servers, setServers] = useState(START_SERVERS);
  // A real controls store with nothing to step, so the bar and its shortcuts can be tried here.
  const [controls] = useState(() =>
    createTimeControls(
      {
        step: () => undefined,
        reset: () => {
          setTraffic(START_TRAFFIC);
          setServers(START_SERVERS);
        },
      },
      { playing: false },
    ),
  );
  const { playing } = useTimeState(controls);
  const sandboxRef = useRef<HTMLDivElement>(null);
  useTimeShortcuts(controls, sandboxRef);
  const [showPaths, setShowPaths] = useState(true);
  const [chaos, setChaos] = useState(false);

  return (
    <main className="relative mx-auto max-w-6xl px-6 pt-10 pb-12 sm:pt-16">
      <h1 className="text-headline font-semibold sm:text-display">Design kit</h1>
      <p className="mt-4 max-w-[56ch] text-body text-mist">
        The pieces every lesson is built from. Try them in both themes; everything here should feel
        soft, quick and calm.
      </p>

      <div className="mt-12 grid gap-6 md:grid-cols-[1.25fr_1fr]">
        <Card radius="panel" className="p-6 sm:p-8">
          <div ref={sandboxRef} className="contents">
            <h2 className="text-title font-semibold">Sandbox controls</h2>
            <p className="mt-1.5 text-sm text-mist">
              {playing ? 'Simulation running' : 'Simulation paused'}, {traffic} requests per second
              across {servers} servers.
            </p>

            <TimeControlCluster
              controls={controls}
              label="Kit sandbox time"
              withReset
              className="mt-6"
            />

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
            <h2 className="text-title font-semibold">Topic colours</h2>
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

      <Card radius="panel" className="mt-6 p-6 sm:p-8">
        <h2 className="text-title font-semibold">Live readouts</h2>
        <p className="mt-1.5 max-w-[60ch] text-sm text-mist">
          A gauge and a chart fed by a real cluster. Push the traffic past what three servers can
          handle and watch the queues fill and the drops climb.
        </p>
        <div className="mt-6">
          <LiveReadouts />
        </div>
      </Card>
    </main>
  );
}
