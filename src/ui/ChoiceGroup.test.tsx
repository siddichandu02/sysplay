/**
 * ChoiceGroup works as a radio group: labels and descriptions, click and arrow
 * keys, one tab stop.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { ChoiceGroup } from './ChoiceGroup';

const CHOICES = [
  { value: 'a', label: 'Apples', description: 'Crunchy' },
  { value: 'b', label: 'Bananas' },
  { value: 'c', label: 'Cherries' },
] as const;

function Harness() {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
  return <ChoiceGroup label="Fruit" choices={CHOICES} value={value} onChange={setValue} />;
}

describe('ChoiceGroup', () => {
  it('is a labelled radio group with descriptions', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Fruit' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Apples' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Apples' })).toHaveAccessibleDescription('Crunchy');
  });

  it('chooses on click and with the arrow keys, wrapping around', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('radio', { name: 'Bananas' }));
    expect(screen.getByRole('radio', { name: 'Bananas' })).toHaveAttribute('aria-checked', 'true');

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Cherries' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Apples' })).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{End}');
    expect(screen.getByRole('radio', { name: 'Cherries' })).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps only the chosen option in the tab order', () => {
    render(<Harness />);
    const tabbable = screen.getAllByRole('radio').filter((radio) => radio.tabIndex === 0);
    expect(tabbable).toHaveLength(1);
  });
});
