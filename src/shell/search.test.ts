/**
 * The palette's search ranking: exact and starting matches first, every word
 * needed, keywords, letters in order, case and accents ignored, matches
 * marked.
 */
import { describe, expect, it } from 'vitest';
import { LESSONS } from '../lessons/registry';
import { paletteItems } from './paletteItems';
import { fold, mergeMarks, search, splitByMarks, type Searchable } from './search';

const item = (title: string, keywords: string[] = [], detail = ''): Searchable => ({
  title,
  keywords,
  detail,
});

const titles = (hits: { item: Searchable }[]) => hits.map((hit) => hit.item.title);

describe('search', () => {
  const items = [
    item('Load balancing', ['round robin']),
    item('Caching', ['LRU', 'write-through']),
    item('Raft leader election', ['consensus']),
    item('Raft log replication', ['consensus']),
    item('Replication', ['failover'], 'Leaders and followers'),
  ];

  it('returns everything in order for an empty query', () => {
    expect(titles(search(items, '  '))).toEqual(titles(items.map((i) => ({ item: i }))));
  });

  it('puts title starts before matches inside a title', () => {
    expect(titles(search(items, 'repl'))).toEqual(['Replication', 'Raft log replication']);
  });

  it('needs every word to match', () => {
    expect(titles(search(items, 'raft log'))).toEqual(['Raft log replication']);
    expect(search(items, 'raft cache')).toEqual([]);
  });

  it('finds entries by keyword and detail', () => {
    expect(titles(search(items, 'lru'))).toEqual(['Caching']);
    expect(titles(search(items, 'write through'))).toEqual(['Caching']);
    expect(titles(search(items, 'followers'))).toEqual(['Replication']);
  });

  it('keeps the given order for equal scores', () => {
    expect(titles(search(items, 'consensus'))).toEqual([
      'Raft leader election',
      'Raft log replication',
    ]);
  });

  it('falls back to letters in order inside the title', () => {
    expect(titles(search(items, 'ldbl'))).toEqual(['Load balancing']);
  });

  it('ranks an exact title first', () => {
    expect(titles(search(items, 'replication'))[0]).toBe('Replication');
  });

  it('ignores case and accents', () => {
    expect(fold('Café LRU')).toBe('cafe lru');
    expect(titles(search(items, 'CÁCHING'))).toEqual(['Caching']);
  });

  it('reads curly and straight apostrophes the same', () => {
    expect(fold('Little’s law')).toBe("little's law");
    const law = [item('Queues', ["Little's law"]), item('Little’s law')];
    expect(titles(search(law, 'little’s'))).toEqual(['Little’s law', 'Queues']);
    expect(titles(search(law, "little's"))).toEqual(['Little’s law', 'Queues']);
  });

  it('marks what matched in the title', () => {
    const marks = search(items, 'bal lo')[0]?.marks ?? [];
    expect(marks).toEqual([
      [0, 2],
      [5, 8],
    ]);
    expect(splitByMarks('Load balancing', marks)).toEqual([
      { text: 'Lo', marked: true },
      { text: 'ad ', marked: false },
      { text: 'bal', marked: true },
      { text: 'ancing', marked: false },
    ]);
  });

  it('joins marks that touch', () => {
    expect(
      mergeMarks([
        [4, 6],
        [0, 2],
        [2, 3],
        [5, 7],
      ]),
    ).toEqual([
      [0, 3],
      [4, 7],
    ]);
  });
});

describe('palette items', () => {
  const all = paletteItems();

  it('lists every lesson once, in learning order', () => {
    const lessons = all.filter((entry) => entry.group === 'Lessons');
    expect(lessons.map((entry) => entry.title)).toEqual(LESSONS.map((lesson) => lesson.title));
  });

  it('has unique ids', () => {
    expect(new Set(all.map((entry) => entry.id)).size).toBe(all.length);
  });

  it('finds lessons by the words learners use', () => {
    const first = (query: string) => search(all, query)[0]?.item.title;
    expect(first('lru')).toBe('Caching');
    expect(first('2pc')).toBe('Distributed transactions');
    expect(first('b-tree')).toBe('Database indexes');
    expect(first('dark mode')).toBe('Switch between dark and light');
    expect(first('url')).toBe('A URL shortener');
    expect(first('little’s law')).toBe('Queues and back-pressure');
  });
});
