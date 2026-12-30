/**
 * The site's top-level pages as data: path, nav label and the accent colors
 * the ambient light takes on while the page is open. The header nav and the
 * background both read from here, so a new page is one entry.
 */
import type { Accent } from '../ui/accent';

/** A page that shows up in the header nav. */
export interface SiteRoute {
  path: string;
  label: string;
  /** Shorter label for the nav on phones, where space is tight. */
  shortLabel?: string;
  /** Leave it out of the nav on phones; search and the footer still reach it. */
  hideOnPhone?: boolean;
  /** Two accents for the soft light behind the page: the main pool and the fill. */
  light: readonly [Accent, Accent];
}

/** The home page; an address that matches no page borrows its light. */
export const HOME_ROUTE: SiteRoute = {
  path: '/',
  label: 'Home',
  light: ['messaging', 'networking'],
};

/** Pages in nav order. */
export const SITE_ROUTES: readonly SiteRoute[] = [
  HOME_ROUTE,
  { path: '/learn', label: 'Lessons', light: ['networking', 'messaging'] },
  {
    path: '/build',
    label: 'Design a system',
    shortLabel: 'Build',
    light: ['networking', 'storage'],
  },
  {
    path: '/kit',
    label: 'Design kit',
    hideOnPhone: true,
    light: ['storage', 'messaging'],
  },
];

/** Path of a scenario's page, for links. */
export function scenarioPath(id: string): string {
  return `/build/${id}`;
}

/** The map of everything a learner has done. */
export const PROGRESS_PATH = '/learn/progress';

/** The lessons as chapters, with where to begin. */
export const LEARNING_PATH = '/learn/path';

/**
 * The route entry for a pathname, falling back to home for unknown paths.
 * Pages below a route count as that route (`/learn/caching` is Lessons), so
 * the nav highlights the right item.
 */
export function routeFor(pathname: string): SiteRoute {
  return (
    SITE_ROUTES.find((route) => route.path === pathname) ??
    SITE_ROUTES.find((route) => route.path !== '/' && pathname.startsWith(`${route.path}/`)) ??
    HOME_ROUTE
  );
}

/**
 * The path of the nav item to mark as current, or null for an address that
 * isn't one of the site's pages: the not-found page lights up no item, even
 * though it borrows home's colours.
 */
export function navPathFor(pathname: string): string | null {
  const route = routeFor(pathname);
  return route === HOME_ROUTE && pathname !== HOME_ROUTE.path ? null : route.path;
}
