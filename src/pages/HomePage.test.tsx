/**
 * The home page: tagline as the main heading, every topic family, and a way
 * into the first lesson.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { HomePage } from './HomePage';

describe('HomePage', () => {
  it('shows the tagline as the main heading', () => {
    render(<HomePage />, { wrapper: MemoryRouter });
    expect(
      screen.getByRole('heading', { level: 1, name: /learn system design by playing with it/i }),
    ).toBeInTheDocument();
  });

  it('lists every topic family', () => {
    render(<HomePage />, { wrapper: MemoryRouter });
    const topics = screen.getByRole('list', { name: /topics covered/i });
    for (const name of ['Networking', 'Storage', 'Messaging', 'Consensus', 'Caching']) {
      expect(topics).toHaveTextContent(name);
    }
  });

  it('links to the first lesson', () => {
    render(<HomePage />, { wrapper: MemoryRouter });
    expect(screen.getByRole('link', { name: 'Start the first lesson' })).toHaveAttribute(
      'href',
      '/learn/first-system',
    );
  });
});
