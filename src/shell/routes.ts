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
  /** Two accents for the soft light behind the page: the main pool and the fill. */
  light: readonly [Accent, Accent];
}

/** The home page, also used for any path that doesn't match a page. */
export const HOME_ROUTE: SiteRoute = {
  path: '/',
  label: 'Home',
  light: ['messaging', 'networking'],
};

/** Pages in nav order. */
export const SITE_ROUTES: readonly SiteRoute[] = [
  HOME_ROUTE,
  { path: '/kit', label: 'Design kit', light: ['storage', 'messaging'] },
];

/** The route entry for a pathname, falling back to home for unknown paths. */
export function routeFor(pathname: string): SiteRoute {
  return SITE_ROUTES.find((route) => route.path === pathname) ?? HOME_ROUTE;
}
