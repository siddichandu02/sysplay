/**
 * "Design a system" at #/build: a pegboard where learners put a system
 * together from components and cables. The design is saved in the browser as
 * they go, and live traffic runs through it the whole time. The page is only
 * the layout: `useDesignBoard` holds the behaviour of the board,
 * `useBoardTraffic` runs the traffic, and the rules are in `src/sim/`.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { useCalmText, wordsOf } from '../lessons/useCalmText';
import { describeTraffic } from '../sim/trafficReport';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { motionFor } from '../ui/motion';
import { useTimeShortcuts } from '../ui/timeShortcuts';
import { Board } from './build/Board';
import { Inspector } from './build/Inspector';
import { TrafficBar, TrafficReadouts, TrafficSliders } from './build/TrafficPanel';
import { Tray } from './build/Tray';
import { useBoardTraffic, useTrafficValue, type BoardTraffic } from './build/useBoardTraffic';
import { useDesignBoard, type DesignBoard } from './build/useDesignBoard';

/** The design page. */
export function BuildPage() {
  const board = useDesignBoard();
  const traffic = useBoardTraffic(board.design);
  const page = useRef<HTMLElement>(null);
  useUndoShortcuts(board);
  useTimeShortcuts(traffic.run.controls, page, { global: true });

  return (
    <main ref={page} className="relative mx-auto max-w-[90rem] px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
      {/* The heading lines up with the header; the board takes all the room it can get. */}
      <div className="mx-auto max-w-6xl lg:px-6">
        <h1 className="text-headline font-semibold">Design a system</h1>
        <p className="mt-2 max-w-[60ch] text-body text-mist">
          Build it, send traffic through it, and find out what gives way first.
        </p>
      </div>
      <Card radius="panel" role="region" aria-label="Designer" className="mt-6">
        <Toolbar board={board} traffic={traffic} />
        <div className="grid lg:grid-cols-[12.5rem_minmax(0,1fr)_18.5rem]">
          <div className="border-b border-line p-2 sm:p-3 lg:border-r lg:border-b-0">
            <Tray board={board} />
          </div>
          {/* On phones the sliders go below, so the tray and the whole board fit on one screen. */}
          <div className="flex flex-col px-1 py-2 sm:p-3">
            <div className="max-sm:order-1">
              <TrafficSliders traffic={traffic} />
            </div>
            <Board board={board} traffic={traffic} />
            <div className="max-sm:order-2">
              <TrafficBar traffic={traffic} />
            </div>
          </div>
          <div className="border-t border-line lg:border-t-0 lg:border-l">
            <div className="border-b border-line p-5 lg:p-4">
              <TrafficReadouts traffic={traffic} />
            </div>
            <div className="p-5 lg:p-4">
              <Inspector board={board} traffic={traffic} />
            </div>
          </div>
        </div>
      </Card>
      <p role="status" className="sr-only">
        {board.spoken}
      </p>
      <TrafficNews board={board} traffic={traffic} />
    </main>
  );
}

/** What the page's pieces work with. */
interface Pieces {
  board: DesignBoard;
  traffic: BoardTraffic;
}

/** Reads out how the traffic is doing, at a pace one can listen to. */
function TrafficNews({ board, traffic }: Pieces) {
  const news = useTrafficValue(traffic, (now) => describeTraffic(board.design, now));
  return (
    <p aria-live="polite" className="sr-only">
      {useCalmText(news)}
    </p>
  );
}

/** How the design is doing on the left, history and clearing on the right. */
function Toolbar({ board, traffic }: Pieces) {
  const reduceMotion = useReducedMotion();
  const { design, problem } = board;
  const news = useTrafficValue(traffic, (now) => describeTraffic(design, now));
  const message = problem ?? news;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5 sm:px-5">
      {/* Read out through the live region instead, together with what caused it. */}
      <div
        aria-hidden="true"
        className="grid min-h-[4.25rem] min-w-0 flex-1 basis-64 items-center sm:min-h-10"
      >
        <AnimatePresence initial={false}>
          <motion.p
            // Numbers change in place; only a new sentence fades in.
            key={wordsOf(message)}
            data-testid="design-status"
            className={`col-start-1 row-start-1 text-[0.9375rem] ${problem ? 'text-consensus' : 'text-ink'}`}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
            transition={motionFor('gentle', reduceMotion)}
          >
            {message}
          </motion.p>
        </AnimatePresence>
      </div>
      <div className="-ml-4 flex items-center sm:-mr-2 sm:ml-0">
        <Button size="sm" variant="ghost" disabled={!board.canUndo} onClick={board.undo}>
          Undo
        </Button>
        <Button size="sm" variant="ghost" disabled={!board.canRedo} onClick={board.redo}>
          Redo
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={design.parts.length === 0}
          onClick={board.clear}
        >
          Clear
        </Button>
      </div>
    </div>
  );
}

/** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y (or Cmd) anywhere on the page. */
function useUndoShortcuts(board: DesignBoard) {
  const latest = useRef(board);
  useEffect(() => {
    latest.current = board;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) latest.current.undo();
      else if (key === 'y' || key === 'z') latest.current.redo();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
