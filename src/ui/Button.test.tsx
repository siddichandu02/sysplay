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

it('does nothing while disabled', async () => {
  const onClick = vi.fn();
  render(
    <Button disabled onClick={onClick}>
      Reset
    </Button>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(onClick).not.toHaveBeenCalled();
});

it('keeps decorative icons out of the accessible name', () => {
  render(<Button icon={<svg />}>Play</Button>);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
});
