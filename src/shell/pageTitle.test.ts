/**
 * pageTitle: the one format for browser tab titles.
 */
import { describe, expect, it } from 'vitest';
import { pageTitle } from './pageTitle';

describe('pageTitle', () => {
  it('puts the page before the site name', () => {
    expect(pageTitle('Learning path')).toBe('Learning path | SysPlay');
  });
});
