/**
 * Button is a real button that keeps its focus while disabled and keeps icons
 * out of its name.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Button } from './Button';

it('is a real button that fires onClick', async () => {
  const onClick = vi.fn();
  render(<Button onClick={onClick}>Kill node</Button>);

  const button = screen.getByRole('button', { name: 'Kill node' });
  expect(button).toHaveAttribute('type', 'button');
  await userEvent.click(button);
  expect(onClick).toHaveBeenCalledOnce();
});

it('does nothing while disabled, but keeps its focus', async () => {
  const onClick = vi.fn();
  render(
    <Button disabled onClick={onClick}>
      Reset
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Reset' });
  await userEvent.click(button);
  await userEvent.keyboard('{Enter}');
  expect(onClick).not.toHaveBeenCalled();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(button).toHaveFocus();
});

it('keeps decorative icons out of the accessible name', () => {
  render(<Button icon={<svg />}>Play</Button>);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
});
