/**
 * Key caps: they are real <kbd> elements a screen reader reads, unless the
 * words next to them already name the key.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Kbd } from './Kbd';

describe('Kbd', () => {
  it('draws a key a screen reader can read', () => {
    render(<Kbd>Esc</Kbd>);
    const key = screen.getByText('Esc');
    expect(key.tagName).toBe('KBD');
    expect(key).not.toHaveAttribute('aria-hidden');
  });

  it('stays quiet when it only decorates a label', () => {
    render(
      <button type="button">
        All shortcuts <Kbd decorative>?</Kbd>
      </button>,
    );
    expect(screen.getByText('?')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('button')).toHaveAccessibleName('All shortcuts');
  });
});
