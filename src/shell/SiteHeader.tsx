/**
 * Site header: logo, page nav, search and the theme toggle. It sticks to the top and
 * turns into a frosted bar once the page scrolls, so it stays out of the way
 * on first view. The highlight behind the active nav link is one shared
 * element that glides between links when the page changes.
 */
import { motion, useMotionValueEvent, useReducedMotion, useScroll } from 'framer-motion';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motionFor } from '../ui/motion';
import { ThemeToggle } from '../ui/ThemeToggle';
import { SearchIcon } from './CommandPalette';
import { Logo } from './Logo';
import { setSheet } from './sheets';
import { modKey } from './shortcutGroups';
import { routeFor, SITE_ROUTES } from './routes';

/** Scroll distance in pixels after which the header gets its glass backing. */
const GLASS_AFTER_PX = 12;

/** The sticky header shown on every page. */
export function SiteHeader() {
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const active = routeFor(pathname).path;

  useMotionValueEvent(scrollY, 'change', (y) => setScrolled(y > GLASS_AFTER_PX));

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-6">
      <div
        className={`mx-auto flex max-w-6xl items-center justify-between gap-2 rounded-full sm:gap-4 border py-2 pr-2 pl-4 transition-[background-color,border-color,box-shadow,backdrop-filter] duration-500 ${
          scrolled
            ? 'border-line bg-surface shadow-soft backdrop-blur-xl'
            : 'border-transparent bg-transparent'
        }`}
      >
        <Link to="/" className="rounded-full" aria-label="SysPlay home">
          <Logo />
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-3">
          <nav aria-label="Main">
            <ul className="flex items-center gap-0.5 sm:gap-1">
              {SITE_ROUTES.map((route) => {
                const isActive = route.path === active;
                return (
                  <li
                    key={route.path}
                    className={`relative ${route.hideOnPhone ? 'hidden sm:block' : ''}`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="nav-highlight"
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full border border-line bg-surface-hover"
                        transition={motionFor('gentle', reduceMotion)}
                      />
                    )}
                    <Link
                      to={route.path}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative block rounded-full px-2 py-2 text-sm whitespace-nowrap sm:px-3.5 font-medium transition-colors duration-300 ${
                        isActive ? 'text-ink' : 'text-mist hover:text-ink'
                      }`}
                    >
                      {/* Only one label is displayed, so the name is always the word on screen. */}
                      {route.shortLabel ? (
                        <>
                          <span className="sm:hidden">{route.shortLabel}</span>
                          <span className="hidden sm:inline">{route.label}</span>
                        </>
                      ) : (
                        route.label
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <SearchButton />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

/** Opens the command palette: an icon on phones, a field-like pill with its shortcut above. */
function SearchButton() {
  return (
    <button
      type="button"
      onClick={() => setSheet('palette')}
      aria-keyshortcuts="Control+K Meta+K"
      className="grid size-10 cursor-pointer place-items-center gap-2 rounded-full border border-line bg-surface text-mist shadow-soft backdrop-blur-xl transition-colors duration-200 hover:bg-surface-hover hover:text-ink lg:flex lg:w-auto lg:pr-2 lg:pl-3.5"
    >
      <SearchIcon className="size-[1.125rem]" />
      {/* One word that is the name everywhere: read out on phones, shown from lg. */}
      <span className="sr-only text-sm lg:not-sr-only">Search</span>
      <kbd
        aria-hidden="true"
        className="hidden h-6 place-items-center rounded-full border border-line px-2 font-sans text-[0.6875rem] font-semibold lg:inline-grid"
      >
        {modKey()} K
      </kbd>
    </button>
  );
}
