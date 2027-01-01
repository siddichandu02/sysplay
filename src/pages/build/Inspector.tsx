/**
 * The panel beside the board. With a component selected it says what the
 * component does and lists its connections; with nothing selected it explains
 * how the board works.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { modKey } from '../../shell/shortcutGroups';
import { KIND_INFO, partById, partName, type Part } from '../../sim/design';
import { Button } from '../../ui/Button';
import { motionFor } from '../../ui/motion';
import { PartGlyph } from './PartGlyph';
import { PartTrafficDetails } from './TrafficPanel';
import { useTrafficValue, type BoardTraffic } from './useBoardTraffic';
import type { DesignBoard } from './useDesignBoard';

/** Keyboard help, as key and effect. Undo names Cmd on a Mac, as the shortcuts sheet does. */
function keyHelp(): readonly (readonly [string, string])[] {
  return [
    ['Arrows', 'Move the selected component'],
    ['C', 'Connect it'],
    ['B', 'Break or repair it'],
    ['Del', 'Remove it'],
    [`${modKey()} Z`, 'Undo'],
  ];
}

/** The selected component, or how to use the board. */
export function Inspector({ board, traffic }: { board: DesignBoard; traffic: BoardTraffic }) {
  const { design, selection } = board;
  const link =
    selection?.type === 'link' ? design.links.find(({ id }) => id === selection.id) : undefined;
  // A selected cable shows the component it starts from, where it can be removed.
  const part = partById(design, link?.from ?? selection?.id ?? '');
  return (
    <aside aria-label="Details" className="relative">
      <AnimatePresence mode="popLayout" initial={false}>
        {part ? (
          <Panel key={part.id}>
            <PartDetails board={board} traffic={traffic} part={part} />
          </Panel>
        ) : (
          <Panel key="help">
            <Help />
          </Panel>
        )}
      </AnimatePresence>
    </aside>
  );
}

/** Crossfades from one selection to the next. */
function Panel({ children }: { children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className="w-full"
      initial={{ opacity: 0, x: reduceMotion ? 0 : 12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={motionFor('gentle', reduceMotion)}
    >
      {children}
    </motion.div>
  );
}

function PartDetails({
  board,
  traffic,
  part,
}: {
  board: DesignBoard;
  traffic: BoardTraffic;
  part: Part;
}) {
  const { design, linking } = board;
  const info = KIND_INFO[part.kind];
  const outgoing = design.links.filter((link) => link.from === part.id);
  const incoming = design.links.filter((link) => link.to === part.id);
  const isDown = useTrafficValue(traffic, ({ parts }) => parts.get(part.id)?.down ?? false);
  const isConnecting = linking?.mode === 'pick' && linking.from === part.id;

  return (
    <>
      <div className="flex items-center gap-3">
        <PartGlyph kind={part.kind} className="size-11 shrink-0" />
        <h2 className="text-xl font-semibold">{partName(design, part)}</h2>
      </div>
      <p className="mt-3 text-[0.9375rem] text-mist">{info.role}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {info.sendsTo.length > 0 && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              if (isConnecting) {
                board.cancelLink();
                return;
              }
              board.startLink(part.id, 'pick');
              // The arrow keys choose the other end from the component itself.
              const button = board.boardRef.current?.querySelector<HTMLElement>(
                `[data-part="${part.id}"]`,
              );
              button?.focus({ preventScroll: true });
              button?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }}
          >
            {isConnecting ? 'Cancel' : 'Connect'}
          </Button>
        )}
        {part.kind !== 'client' && (
          <Button size="sm" onClick={() => traffic.run.model.setDown(part.id, !isDown)}>
            {isDown ? 'Repair' : 'Break'}
          </Button>
        )}
        <Button size="sm" onClick={() => board.remove({ type: 'part', id: part.id })}>
          Remove
        </Button>
      </div>
      <PartTrafficDetails traffic={traffic} id={part.id} />

      <Connections title="Sends requests to" board={board} links={outgoing} end="to" />
      <Connections title="Gets requests from" board={board} links={incoming} end="from" />
    </>
  );
}

/** One direction of a component's links, each with a button to remove it. */
function Connections({
  title,
  board,
  links,
  end,
}: {
  title: string;
  board: DesignBoard;
  links: DesignBoard['design']['links'];
  /** Which end of the links to name. */
  end: 'from' | 'to';
}) {
  const reduceMotion = useReducedMotion();
  const { design } = board;
  if (links.length === 0) return null;
  return (
    <div className="mt-5">
      <h3 className="font-sans text-sm font-medium tracking-normal text-mist">{title}</h3>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        <AnimatePresence mode="popLayout">
          {links.map((link) => {
            const other = partById(design, link[end]);
            const name = other ? partName(design, other) : '';
            return (
              <motion.li
                key={link.id}
                layout={reduceMotion ? false : 'position'}
                initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.85 }}
                transition={motionFor('snappy', reduceMotion)}
                className="flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pr-0.5 pl-3 text-sm"
              >
                {name}
                <button
                  type="button"
                  aria-label={`Disconnect ${name}`}
                  className="grid size-7 cursor-pointer place-items-center rounded-full text-mist transition-colors duration-200 hover:bg-surface-hover hover:text-ink"
                  onClick={() => board.remove({ type: 'link', id: link.id })}
                >
                  <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
                    <path
                      d="M3 3l10 10M13 3 3 13"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}

function Help() {
  return (
    <>
      <h2 className="text-xl font-semibold">How it works</h2>
      <ul className="mt-3 grid gap-3 text-[0.9375rem] text-mist">
        <li>Drag a component onto the board, or press it to add it.</li>
        <li>Pull the dot on its edge to another component to connect them.</li>
        <li>Components fill up as they get busier. Red ones turn requests away.</li>
        <li>Select one to see its numbers, or to break it.</li>
        <li>Your design is saved in this browser.</li>
      </ul>
      <dl className="mt-6 hidden grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-sm lg:grid">
        {keyHelp().map(([key, effect]) => (
          <div key={key} className="contents">
            <dt>
              <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-md border border-line-strong bg-surface px-1.5 font-sans text-xs font-semibold text-ink">
                {key}
              </kbd>
            </dt>
            <dd className="text-mist">{effect}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
