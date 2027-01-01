/**
 * The designer: tray, board, traffic and details on one panel. It works on the
 * design of the store it is given, either the learner's own or the one for a
 * scenario, which adds its goals and the launch on top. This is only the
 * layout: `useDesignBoard` holds the behaviour of the board, `useBoardTraffic`
 * runs the traffic, and the rules are in `src/sim/`.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { useCalmText, wordsOf } from '../../lessons/useCalmText';
import { everydayTraffic, type Scenario } from '../../sim/scenarios';
import { describeTraffic } from '../../sim/trafficReport';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { motionFor } from '../../ui/motion';
import { useTimeShortcuts } from '../../ui/timeShortcuts';
import { openSheetNow } from '../../shell/sheets';
import { Board } from './Board';
import { designStoreFor } from './designStore';
import { historyActionFor } from './historyKeys';
import { Inspector } from './Inspector';
import { LaunchPanel } from './LaunchPanel';
import { TrafficBar, TrafficReadouts, TrafficSliders } from './TrafficPanel';
import { Tray } from './Tray';
import { useBoardTraffic, useTrafficValue, type BoardTraffic } from './useBoardTraffic';
import { useDesignBoard, type DesignBoard } from './useDesignBoard';

/** Props for {@link Designer}. */
export interface DesignerProps {
  /** The scenario to design for, or null to design freely. Fixed while mounted. */
  scenario?: Scenario | null;
}

/** The whole designer with live traffic. */
export function Designer({ scenario = null }: DesignerProps) {
  const board = useDesignBoard(designStoreFor(scenario));
  const traffic = useBoardTraffic(
    board.design,
    scenario ? { traffic: everydayTraffic(scenario), readShare: scenario.readShare } : undefined,
  );
  const panel = useRef<HTMLDivElement>(null);
  useUndoShortcuts(board);
  useTimeShortcuts(traffic.run.controls, panel, { global: true });

  return (
    <div ref={panel}>
      <Card radius="panel" role="region" aria-label="Designer">
        {scenario && <LaunchPanel scenario={scenario} design={board.design} traffic={traffic} />}
        <Toolbar board={board} traffic={traffic} />
        <div className="grid lg:grid-cols-[12.5rem_minmax(0,1fr)_18.5rem]">
          <div className="border-b border-line p-2 sm:p-3 lg:border-r lg:border-b-0">
            <Tray board={board} />
          </div>
          {/* On phones the sliders go below, so the tray and the whole board fit on one screen. */}
          <div className="flex flex-col px-1 py-2 sm:p-3">
            <div className="max-sm:order-1">
              <TrafficSliders traffic={traffic} fixedReads={scenario !== null} />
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
    </div>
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

/** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y (or Cmd) anywhere on the page; see historyKeys.ts. */
function useUndoShortcuts(board: DesignBoard) {
  const latest = useRef(board);
  useEffect(() => {
    latest.current = board;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = historyActionFor(event, openSheetNow() !== null);
      if (!action) return;
      if (action === 'undo') latest.current.undo();
      else latest.current.redo();
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
