/**
 * Everything the caching lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { followTheTrend, stopTheStampede, surviveAScan, type CachingMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<CachingMetrics>({
  story: [
    {
      title: 'Remember the answer',
      body: 'Databases are slow and busy. A cache keeps recent answers in fast memory, so the first ask for a key goes to the database and the next ones come straight back.',
    },
    {
      title: 'Hits and misses',
      body: 'A read the cache can answer is a hit; one it can’t is a miss. A few keys get most of the traffic, so even a small cache can answer most reads.',
    },
    {
      title: 'Something has to go',
      body: 'A cache is small. When it is full, a new key pushes one out. LRU drops the key used longest ago; LFU drops the one used least often.',
    },
    {
      title: 'Fresh enough',
      body: 'A cached answer can go stale when the data changes. A time to live (TTL) makes entries expire, trading a few more misses for fresher data.',
    },
    {
      title: 'Writes',
      body: 'Write-through saves every write to the database at once: safe, but every write costs a trip. Write-back keeps the write in the cache and saves it later, which is fast until the cache restarts and the unsaved writes are gone.',
    },
    {
      title: 'The stampede',
      body: 'When a hot key expires or the cache restarts, every request for it misses at the same moment and they all rush the database. Coalescing sends one of them and makes the rest wait for its answer.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [surviveAScan, followTheTrend, stopTheStampede],
  recap: [
    'A cache answers repeat reads from memory, so the database only sees the misses.',
    'Popularity is lopsided, which is why a small cache can have a high hit rate.',
    'LRU follows changing popularity; LFU shrugs off one-off scans but can cling to old favourites.',
    'A TTL bounds how stale data gets and lets a cache forget; it costs some extra misses.',
    'Write-back is fast but loses unsaved writes on a crash; write-through is slower but safe.',
    'A cold or expiring hot key can stampede the database; coalescing misses turns the crowd into one request.',
  ],
  quiz: [
    {
      prompt:
        'A nightly job reads every product once. The next morning the hit rate has collapsed. Which policy would have kept the popular products cached?',
      choices: ['Least recently used', 'Least frequently used', 'No eviction at all'],
      answer: 1,
      explain:
        'Each key the job reads is used once. LRU sees them as the newest and throws out the popular keys to make room; LFU sees them as rarely used and throws them out first.',
    },
    {
      prompt:
        'Last week’s viral posts still fill an LFU cache, and this week’s hits keep missing. What helps most?',
      choices: [
        'A bigger database',
        'A TTL, or switching to LRU',
        'Write-back instead of write-through',
      ],
      answer: 1,
      explain:
        'LFU counts can stay high long after a key stops being popular. A TTL makes old entries expire, and LRU only cares about recent use, so either one lets the new favourites in.',
    },
    {
      prompt: 'The cache restarts. Which write policy can lose data?',
      choices: ['Write-through', 'Write-back', 'Both lose the same'],
      answer: 1,
      explain:
        'Write-back keeps changes in the cache until the key leaves. A restart wipes them before they reach the database. Write-through saved each one when it happened.',
    },
    {
      prompt:
        'A hot key expires and 50 requests for it arrive in the same second. With request coalescing, how many go to the database?',
      choices: ['One', 'Fifty', 'It depends on the eviction policy'],
      answer: 0,
      explain:
        'Coalescing lets the first miss fetch the key and makes the other 49 wait for that answer, so the database sees one query instead of a stampede.',
    },
  ],
});
