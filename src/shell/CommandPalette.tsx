/**
 * The command palette: one field that finds any lesson, scenario or page and
 * runs a few actions, opened with Ctrl+K, "/" or the search button.
 *
 * It follows the combobox pattern: focus stays in the field, the arrow keys
 * move a highlight through the results (which glides between rows on a
 * spring), Enter opens the highlighted one, and screen readers hear which
 * result is active and how many there are.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { accentVar } from '../ui/accent';
import { Dialog } from '../ui/Dialog';
import { motionFor } from '../ui/motion';
import { getTheme, switchTheme } from '../ui/theme';
import { plural } from '../ui/words';
import { paletteItems, type PaletteGroup, type PaletteItem } from './paletteItems';
import { search, splitByMarks, type SearchHit } from './search';
import { setSheet, useOpenSheet } from './sheets';

/** Built once: the registries don't change while the app runs. */
const ITEMS = paletteItems();

/** The tag at the end of each row, in the singular. */
const GROUP_TAG: Record<PaletteGroup, string> = {
  Lessons: 'Lesson',
  Scenarios: 'Scenario',
  Pages: 'Page',
  Actions: 'Action',
};

/** The palette, mounted once at the top of the app. */
export function CommandPalette() {
  const open = useOpenSheet() === 'palette';
  return (
    <Dialog
      open={open}
      onClose={() => setSheet(null)}
      label="Search SysPlay"
      className="max-w-[38rem]"
    >
      <PaletteBody />
    </Dialog>
  );
}

/** Field and results; mounted fresh each time so it opens empty. */
function PaletteBody() {
  const id = useId();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const hits = useMemo(() => search(ITEMS, query), [query]);
  const current = Math.min(active, hits.length - 1);

  const run = (item: PaletteItem) => {
    setSheet(null);
    const { target } = item;
    if ('path' in target) navigate(target.path);
    else if (target.action === 'shortcuts') setSheet('shortcuts');
    else switchTheme(getTheme() === 'dark' ? 'light' : 'dark');
  };

  const moveTo = (index: number) => {
    setActive(index);
    list.current
      ?.querySelector(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const count = hits.length;
    if (count === 0) return;
    if (event.key === 'ArrowDown') moveTo((current + 1) % count);
    else if (event.key === 'ArrowUp') moveTo((current - 1 + count) % count);
    else if (event.key === 'Home' && event.ctrlKey) moveTo(0);
    else if (event.key === 'End' && event.ctrlKey) moveTo(count - 1);
    else if (event.key === 'Enter') {
      const hit = hits[current];
      if (hit) run(hit.item);
    } else return;
    event.preventDefault();
  };

  const optionId = (index: number) => `${id}-option-${index}`;

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-5">
        <SearchIcon className="size-5 shrink-0 text-mist" />
        <input
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={hits.length > 0 ? optionId(current) : undefined}
          aria-autocomplete="list"
          aria-label="Search lessons, scenarios and pages"
          // Short enough for a phone; the icon beside it already says "search".
          placeholder="Lessons, scenarios, pages"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            list.current?.scrollTo({ top: 0 });
          }}
          onKeyDown={onKeyDown}
          className="h-16 min-w-0 flex-1 bg-transparent text-[1.0625rem] text-ink placeholder:text-mist focus:outline-none"
        />
        <kbd className="hidden h-6 place-items-center rounded-md border border-line-strong px-1.5 text-xs font-semibold text-mist sm:inline-grid">
          Esc
        </kbd>
      </div>
      <ul
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label="Results"
        className="max-h-[min(26rem,58vh)] overflow-y-auto overscroll-contain p-2"
      >
        {hits.map((hit, index) => (
          <ResultRow
            key={hit.item.id}
            hit={hit}
            id={optionId(index)}
            index={index}
            active={index === current}
            onHover={() => setActive(index)}
            onPick={() => run(hit.item)}
          />
        ))}
      </ul>
      {hits.length === 0 && (
        <p className="px-6 pt-4 pb-8 text-[0.9375rem] text-mist">
          Nothing matches “{query.trim()}”. Try a topic, like caching, raft or a URL shortener.
        </p>
      )}
      <p className="sr-only" role="status">
        {query.trim() === '' ? '' : plural(hits.length, 'result')}
      </p>
      <div
        aria-hidden="true"
        className="hidden items-center gap-4 border-t border-line px-5 py-2.5 text-xs text-mist sm:flex"
      >
        <span>
          <Key>↑</Key> <Key>↓</Key> to move
        </span>
        <span>
          <Key>Enter</Key> to open
        </span>
      </div>
    </>
  );
}

/** Props for {@link ResultRow}. */
interface ResultRowProps {
  hit: SearchHit<PaletteItem>;
  id: string;
  index: number;
  active: boolean;
  onHover: () => void;
  onPick: () => void;
}

/** One result: color dot, title with what matched in bold, detail and kind. */
function ResultRow({ hit, id, index, active, onHover, onPick }: ResultRowProps) {
  const reduceMotion = useReducedMotion();
  const { item } = hit;
  const accent = accentVar(item.accent);
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      data-index={index}
      onPointerMove={onHover}
      // Keep focus in the field; a mousedown would move it to the list.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      className="relative flex cursor-pointer items-center gap-3.5 rounded-soft px-3.5 py-2.5"
    >
      {active && (
        <motion.span
          layoutId="palette-active"
          aria-hidden="true"
          className="absolute inset-0 rounded-soft border border-line bg-surface-hover"
          transition={motionFor('snappy', reduceMotion)}
        />
      )}
      <span
        aria-hidden="true"
        className="relative size-2.5 shrink-0 rounded-full"
        style={{
          background: accent,
          boxShadow: active ? `0 0 10px ${accent}` : 'none',
        }}
      />
      <span className="relative min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] text-ink">
          {splitByMarks(item.title, hit.marks).map((piece, at) =>
            piece.marked ? (
              <mark key={at} className="bg-transparent font-semibold text-ink">
                {piece.text}
              </mark>
            ) : (
              <span key={at} className={hit.marks.length > 0 ? 'text-ink/80' : undefined}>
                {piece.text}
              </span>
            ),
          )}
        </span>
        <span className="block truncate text-[0.8125rem] text-mist">{item.detail}</span>
      </span>
      <span className="relative shrink-0 text-xs text-mist">{GROUP_TAG[item.group]}</span>
    </li>
  );
}

/** A small key cap. */
function Key({ children }: { children: string }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-line-strong px-1 font-sans text-[0.6875rem] font-semibold">
      {children}
    </kbd>
  );
}

/** Magnifying glass, also used by the header button. */
export function SearchIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
      <circle cx="10.5" cy="10.5" r="6.25" stroke="currentColor" strokeWidth="1.7" />
      <path d="M15.25 15.25L20 20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
