/**
 * ShortcutHint: the card opens on click, closes with Escape, and its
 * "All shortcuts" button hands over to the page with focus kept safe.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ShortcutHint } from './ShortcutHint';

const toggle = () => screen.getByRole('button', { name: 'Keyboard shortcuts' });

describe('ShortcutHint', () => {
  it('opens on click and closes with Escape', async () => {
    render(<ShortcutHint />);
    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('button', { name: 'All shortcuts' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers all shortcuts and leaves focus on its toggle', async () => {
    const onMore = vi.fn();
    render(<ShortcutHint onMore={onMore} />);
    await userEvent.click(toggle());
    await userEvent.click(screen.getByRole('button', { name: 'All shortcuts' }));
    expect(onMore).toHaveBeenCalledOnce();
    expect(toggle()).toHaveFocus();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });
});
