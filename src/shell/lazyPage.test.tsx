/**
 * Lazy pages: one fetch per chunk however often it is asked for, the page
 * once it arrives, and a calm message (not a blank screen) when it fails.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lazyPage } from './lazyPage';

/** A page module the way a dynamic import hands it back. */
const pageModule = { HelloPage: () => <h1>Hello page</h1> };

describe('lazyPage', () => {
  it('fetches the chunk once for preload and render together', async () => {
    const load = vi.fn(() => Promise.resolve(pageModule));
    const { Page, preload } = lazyPage(load, (module) => module.HelloPage);
    await preload();
    await preload();
    render(<Page />);
    expect(await screen.findByRole('heading', { name: 'Hello page' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows the reload message when the chunk fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { Page, preload } = lazyPage(
      () => Promise.reject(new Error('chunk is gone')),
      () => pageModule.HelloPage,
    );
    // A failed background fetch stays quiet.
    await expect(preload()).resolves.toBeUndefined();
    render(<Page />);
    expect(
      await screen.findByRole('heading', { name: "This page didn't load" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('treats a chunk that resolves to nothing as failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // What Vite hands back once its preload error event has been handled.
    const { Page } = lazyPage(
      () => Promise.resolve(undefined as unknown as typeof pageModule),
      (module) => module.HelloPage,
    );
    render(<Page />);
    expect(
      await screen.findByRole('heading', { name: "This page didn't load" }),
    ).toBeInTheDocument();
  });
});
