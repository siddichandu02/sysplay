/**
 * The theme toggle flips the theme and says which one it will switch to.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { ThemeToggle } from './ThemeToggle';

afterEach(() => {
  document.documentElement.dataset.theme = 'dark';
  localStorage.clear();
});

it('flips the theme and updates its label', async () => {
  document.documentElement.dataset.theme = 'dark';
  render(<ThemeToggle />);

  await userEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
  expect(document.documentElement.dataset.theme).toBe('light');

  await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
});
