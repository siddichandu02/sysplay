/**
 * useCalmText keeps live narration listenable: a new sentence goes out at
 * once, numbers that keep moving are held back, and the latest one always
 * arrives.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NUMBERS_GAP_MS, SENTENCE_GAP_MS, useCalmText, wordsOf } from './useCalmText';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it('treats a moving number as the same sentence', () => {
  expect(wordsOf('Waited 1.5 s, 12 in line')).toBe(wordsOf('Waited 10.2 s, 3 in line'));
  expect(wordsOf('One server is down')).not.toBe(wordsOf('Every server is up'));
});

it('passes a new sentence on at once, then leaves time to hear it', () => {
  const { result, rerender } = renderHook(({ text }) => useCalmText(text), {
    initialProps: { text: 'All is well.' },
  });
  rerender({ text: 'A server is down.' });
  wait(0);
  expect(result.current).toBe('A server is down.');

  rerender({ text: 'It is back.' });
  wait(SENTENCE_GAP_MS - 1);
  expect(result.current).toBe('A server is down.');
  wait(1);
  expect(result.current).toBe('It is back.');
});

it('holds back numbers that keep moving, and ends on the latest one', () => {
  const { result, rerender } = renderHook(({ text }) => useCalmText(text), {
    initialProps: { text: 'Starting.' },
  });
  rerender({ text: '1 in line.' });
  wait(0);
  const ticks = 20;
  for (let count = 2; count <= ticks; count += 1) {
    rerender({ text: `${count} in line.` });
    wait(250);
    expect(result.current).toBe('1 in line.');
  }
  wait(NUMBERS_GAP_MS);
  expect(result.current).toBe('20 in line.');
});
