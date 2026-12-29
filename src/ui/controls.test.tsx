/**
 * Slider and Toggle: values, read-outs, keyboard use and a single tab stop.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { rangeFraction } from './range';
import { Slider } from './Slider';
import { Toggle } from './Toggle';

describe('Slider', () => {
  it('maps values to a clamped fraction of the track', () => {
    expect(rangeFraction(50, 0, 200)).toBe(0.25);
    expect(rangeFraction(-5, 0, 10)).toBe(0);
    expect(rangeFraction(99, 0, 10)).toBe(1);
    expect(rangeFraction(3, 5, 5)).toBe(0);
  });

  it('reports changes as numbers and reads out the formatted value', () => {
    const onChange = vi.fn();
    render(
      <Slider
        label="Traffic"
        value={100}
        min={0}
        max={1000}
        onChange={onChange}
        format={(v) => `${v} rps`}
      />,
    );
    const input = screen.getByRole('slider', { name: 'Traffic' });
    expect(input).toHaveAttribute('aria-valuetext', '100 rps');
    expect(screen.getByText('100 rps')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '250' } });
    expect(onChange).toHaveBeenCalledWith(250);
  });
});

describe('Toggle', () => {
  function Harness() {
    const [on, setOn] = useState(false);
    return <Toggle label="Show paths" checked={on} onChange={setOn} />;
  }

  it('flips from the switch, the label and the keyboard', async () => {
    render(<Harness />);
    const toggle = screen.getByRole('switch', { name: 'Show paths' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(screen.getByText('Show paths'));
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    toggle.focus();
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('is a single tab stop', async () => {
    render(
      <>
        <Harness />
        <button type="button">After</button>
      </>,
    );
    await userEvent.tab();
    expect(screen.getByRole('switch', { name: 'Show paths' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });
});
