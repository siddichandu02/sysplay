/**
 * The command palette and the shortcuts sheet: which keys open them, finding
 * and opening a lesson, arrow keys, and the empty result.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { CommandPalette } from './CommandPalette';
import { sheetKeyFor, useGlobalKeys } from './globalKeys';
import { openSheetNow, setSheet } from './sheets';
import { ShortcutSheet } from './ShortcutSheet';

afterEach(() => {
  act(() => setSheet(null));
});

const key = (over: Partial<Parameters<typeof sheetKeyFor>[0]>) => ({
  key: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: document.body,
  ...over,
});

describe('sheetKeyFor', () => {
  it('opens the palette with Ctrl+K or Cmd+K, even while typing', () => {
    const input = document.createElement('input');
    expect(sheetKeyFor(key({ key: 'k', ctrlKey: true }))).toEqual({
      sheet: 'palette',
      toggle: true,
    });
    expect(sheetKeyFor(key({ key: 'K', metaKey: true, target: input }))?.sheet).toBe('palette');
  });

  it('opens with / and ? only when not typing', () => {
    const input = document.createElement('input');
    expect(sheetKeyFor(key({ key: '/' }))?.sheet).toBe('palette');
    expect(sheetKeyFor(key({ key: '?' }))?.sheet).toBe('shortcuts');
    expect(sheetKeyFor(key({ key: '/', target: input }))).toBeNull();
    expect(sheetKeyFor(key({ key: '?', target: input }))).toBeNull();
    expect(sheetKeyFor(key({ key: 'k' }))).toBeNull();
  });
});

/** Shows where the router is, so tests can see navigation. */
function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function Harness() {
  useGlobalKeys();
  return (
    <>
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
      <CommandPalette />
      <ShortcutSheet />
    </>
  );
}

const renderApp = () =>
  render(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  );

describe('CommandPalette', () => {
  it('opens on Ctrl+K and closes on Escape', () => {
    renderApp();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const field = screen.getByRole('combobox');
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(openSheetNow()).toBeNull();
  });

  it('finds a lesson and opens it with Enter', () => {
    renderApp();
    act(() => setSheet('palette'));
    const field = screen.getByRole('combobox');
    fireEvent.change(field, { target: { value: 'lru' } });
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveTextContent('Caching');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByTestId('where')).toHaveTextContent('/learn/caching');
    expect(openSheetNow()).toBeNull();
  });

  it('moves the highlight with the arrow keys', () => {
    renderApp();
    act(() => setSheet('palette'));
    const field = screen.getByRole('combobox');
    fireEvent.change(field, { target: { value: 'raft' } });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(field).toHaveAttribute('aria-activedescendant', options[1]?.id);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('says so when nothing matches', () => {
    renderApp();
    act(() => setSheet('palette'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzzz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
  });

  it('opens the shortcuts sheet from its action', () => {
    renderApp();
    act(() => setSheet('palette'));
    const field = screen.getByRole('combobox');
    fireEvent.change(field, { target: { value: 'keyboard shortcuts' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(openSheetNow()).toBe('shortcuts');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });
});

describe('ShortcutSheet', () => {
  it('opens with ? and lists the sandbox keys', () => {
    renderApp();
    fireEvent.keyDown(document.body, { key: '?' });
    const sheet = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(sheet).toHaveTextContent('Play or pause');
    expect(sheet).toHaveTextContent('Break or repair it');
  });
});
