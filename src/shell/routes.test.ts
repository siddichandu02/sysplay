import { describe, expect, it } from 'vitest';
import { HOME_ROUTE, routeFor, SITE_ROUTES } from './routes';

describe('routeFor', () => {
  it('finds a page by its path', () => {
    expect(routeFor('/kit').label).toBe('Design kit');
  });

  it('falls back to home for unknown paths', () => {
    expect(routeFor('/nowhere')).toBe(HOME_ROUTE);
  });

  it('lists home first in the nav', () => {
    expect(SITE_ROUTES[0]).toBe(HOME_ROUTE);
  });
});
