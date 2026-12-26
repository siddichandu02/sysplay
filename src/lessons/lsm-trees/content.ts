/**
 * Everything the LSM trees lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { buryAKey, makeACrashHurt, nothingThere, type LsmMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<LsmMetrics>({
  story: [
    {
      title: 'Writes all over the place',
      body: 'A B-tree keeps its pages sorted on disk, so every new value has to go to the one page it belongs on. A thousand writes can mean a thousand pages, scattered everywhere. Disks are much happier writing in one long run.',
    },
    {
      title: 'Collect first',
      body: 'An LSM tree takes writes into memory and keeps them sorted there, which is quick. Memory forgets everything in a crash, so each write is also added to the end of a log on disk.',
    },
    {
      title: 'Full? Write it all out',
      body: 'When memory fills up, the whole batch goes to disk in one go, as a single sorted table. That is a flush. A table is never changed afterwards, so an update is simply a newer copy in a newer table.',
    },
    {
      title: 'Reading means digging',
      body: 'The newest copy of a key could be anywhere, so a lookup starts in memory and works down from the newest table to the oldest. It can stop at the first copy it finds. The deeper the pile, the longer the dig.',
    },
    {
      title: 'Merge the pile',
      body: 'In the background, several tables are merged into one. They are all sorted already, so it is one smooth pass from left to right. Old copies are dropped on the way. This is called compaction.',
    },
    {
      title: 'Know when not to look',
      body: 'Each table can carry a Bloom filter, a tiny summary that answers “is this key in here?” with no or maybe. A no is always right, so the lookup skips that table without reading it.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [makeACrashHurt, buryAKey, nothingThere],
  recap: [
    'An LSM tree turns scattered writes into long sorted ones: collect in memory, then flush a whole table.',
    'The log is what makes memory safe. After a crash it is read back in.',
    'Tables never change. Updates are newer copies, and deletes are written as markers that say “gone”.',
    'A lookup goes from newest to oldest, so every extra table can cost another read.',
    'Merging keeps the pile small and drops old copies, but writes the same values to disk again.',
    'Merge eagerly for quick reads, lazily for cheap writes. You choose where to pay.',
    'Bloom filters let lookups skip tables that cannot have the key.',
  ],
  quiz: [
    {
      prompt: 'Why can an LSM tree take in writes faster than a B-tree on the same disk?',
      choices: [
        'It writes whole sorted batches instead of changing pages all over the disk',
        'It never writes to disk',
        'It skips sorting the values',
      ],
      answer: 0,
      explain:
        'Values are sorted in memory and go out in one long run. A B-tree has to update the right page for each one, wherever that is.',
    },
    {
      prompt: 'The server loses power with 5,000 fresh writes in memory. What happens to them?',
      choices: [
        'They are lost, memory does not survive',
        'They come back from the log when it restarts',
        'They are already in the newest table',
      ],
      answer: 1,
      explain:
        'Each write went to the end of the log as well as to memory. On restart the store reads the log and rebuilds what memory held.',
    },
    {
      prompt: 'Lookups have become slow, and there are 40 tables on disk. What would help most?',
      choices: ['A bigger log', 'Flushing more often', 'Merging tables more eagerly'],
      answer: 2,
      explain:
        'A lookup may have to check every table. Merging leaves fewer of them. Flushing more often would do the opposite and make more, smaller tables.',
    },
    {
      prompt: 'A Bloom filter says “maybe” for a key. What does the lookup do?',
      choices: [
        'Reads the table, and may find nothing',
        'Skips the table',
        'Returns the key right away',
      ],
      answer: 0,
      explain:
        'Maybe means it has to look. Now and then that read is wasted, but a no is never wrong, so no key is ever missed.',
    },
  ],
});
