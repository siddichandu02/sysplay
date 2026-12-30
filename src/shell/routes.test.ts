/**
 * Route lookup for the header: pages by path, sub-pages under their route,
 * home as the fallback and first nav item, no nav item for unknown pages.
 */
import { describe, expect, it } from 'vitest';
import { HOME_ROUTE, navPathFor, routeFor, SITE_ROUTES } from './routes';

describe('routeFor', () => {
  it('finds a page by its path', () => {
    expect(routeFor('/kit').label).toBe('Design kit');
  });

  it('counts pages below a route as that route', () => {
    expect(routeFor('/learn/first-system').label).toBe('Lessons');
    expect(routeFor('/kitchen')).toBe(HOME_ROUTE);
  });

  it('falls back to home for unknown paths', () => {
    expect(routeFor('/nowhere')).toBe(HOME_ROUTE);
  });

  it('lists home first in the nav', () => {
    expect(SITE_ROUTES[0]).toBe(HOME_ROUTE);
  });
});

describe('navPathFor', () => {
  it('marks the page or the route a sub-page belongs to', () => {
    expect(navPathFor('/')).toBe('/');
    expect(navPathFor('/build/blog')).toBe('/build');
  });

  it('marks nothing for an address that leads nowhere', () => {
    expect(navPathFor('/nowhere')).toBeNull();
  });
});
