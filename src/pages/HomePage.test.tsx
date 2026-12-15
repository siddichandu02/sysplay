import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HomePage } from './HomePage';

describe('HomePage', () => {
  it('shows the tagline as the main heading', () => {
    render(<HomePage />);
    expect(
      screen.getByRole('heading', { level: 1, name: /learn system design by playing with it/i }),
    ).toBeInTheDocument();
  });

  it('lists every topic family', () => {
    render(<HomePage />);
    const topics = screen.getByRole('list', { name: /topics covered/i });
    for (const name of ['Networking', 'Storage', 'Messaging', 'Consensus', 'Caching']) {
      expect(topics).toHaveTextContent(name);
    }
  });
});
