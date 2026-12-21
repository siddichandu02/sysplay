/**
 * Site header: logo, page nav and the theme toggle. It sticks to the top and
 * turns into a frosted bar once the page scrolls, so it stays out of the way
 * on first view. The highlight behind the active nav link is one shared
 * element that glides between links when the page changes.
 */
import { motion, useMotionValueEvent, useReducedMotion, useScroll } from 'framer-motion';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motionFor } from '../ui/motion';
import { ThemeToggle } from '../ui/ThemeToggle';
import { Logo } from './Logo';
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
                  <li key={route.path} className="relative">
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
                      aria-label={route.shortLabel ? route.label : undefined}
                      className={`relative block rounded-full px-2 py-2 text-sm whitespace-nowrap sm:px-3.5 font-medium transition-colors duration-300 ${
                        isActive ? 'text-ink' : 'text-mist hover:text-ink'
                      }`}
                    >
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
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
