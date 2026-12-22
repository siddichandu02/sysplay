/**
 * Skip link: jumps keyboard focus to the page heading without making the
 * heading a Tab stop, and falls back to <main> on a page without one.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SkipLink } from './SkipLink';

describe('SkipLink', () => {
  it('moves focus to the main heading', async () => {
    render(
      <>
        <SkipLink />
        <main>
          <h1>Lessons</h1>
        </main>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Skip to content' }));
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveFocus();
    expect(heading.tabIndex).toBe(-1);
  });

  it('falls back to main when the page has no heading', async () => {
    render(
      <>
        <SkipLink />
        <main>Nothing here yet</main>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Skip to content' }));
    expect(screen.getByRole('main')).toHaveFocus();
  });
});
