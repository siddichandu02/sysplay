/**
 * Everything the database indexes lesson teaches with. Loaded on demand when
 * the lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { makeTheIndexLose, threeReads, winTheWideOne, type IndexMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<IndexMetrics>({
  story: [
    {
      title: 'A table is a pile',
      body: 'Rows land in a table in the order they arrive, a few to a page. Ask for the order that cost $40 and the database has no idea where it is, so it reads every page. That is a full scan.',
    },
    {
      title: 'Keep a sorted copy',
      body: 'An index is a second, smaller copy of one column, kept in order, where each value remembers which row it came from. Sorted values can be searched without looking at all of them.',
    },
    {
      title: 'Signposts on top',
      body: 'A B-tree adds pages of signposts above the sorted ones. Start at the top and follow the signs: smaller goes left, the rest goes right. A few pages later you are at the right value, and one more read fetches the row.',
    },
    {
      title: 'Full page? Split it',
      body: 'New values have to go in their sorted place. When a page has no room left it splits in two, and a signpost for the new half moves up. If the top page splits, the tree grows a level.',
    },
    {
      title: 'Wide and shallow',
      body: 'Real index pages hold hundreds of keys, so every level multiplies the reach by hundreds. Three levels cover a million rows. A full scan of the same table reads ten thousand pages.',
    },
    {
      title: 'When the index loses',
      body: 'The index finds values fast, but the rows themselves are scattered over the table. Fetch a handful and it wins easily. Ask for half the table and hopping to each row costs more than reading it all.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [makeTheIndexLose, threeReads, winTheWideOne],
  recap: [
    'Without an index, finding one row means reading every page of the table.',
    'A B-tree keeps values sorted under a few levels of signposts, so a lookup reads one page per level.',
    'Pages that fill up split in two, which keeps every leaf at the same depth.',
    'The more keys fit on a page, the shallower the tree. Millions of rows need only three or four levels.',
    'An index is great for a few rows and wrong for most of the table, because each row is fetched on its own.',
    'A covering index holds all the columns a query needs and skips the table.',
    'Every index makes inserts slower, since it has to be updated too.',
  ],
  quiz: [
    {
      prompt:
        'A table grows from one million rows to two million. What happens to a lookup by index?',
      choices: [
        'It reads twice as many pages',
        'It reads about the same number of pages',
        'It has to scan the new half',
      ],
      answer: 1,
      explain:
        'A lookup reads one page per level. With hundreds of keys on a page, doubling the rows adds one level at the very most, and usually none.',
    },
    {
      prompt: 'A report needs 70% of the orders in a table. How should the database read them?',
      choices: [
        'With the index on the order date',
        'With a full scan',
        'With one index lookup for each order',
      ],
      answer: 1,
      explain:
        'Fetching most of the rows one by one touches the same pages over and over. Reading the table once from start to end is cheaper, and databases pick that on their own.',
    },
    {
      prompt: 'A team adds an index to all twelve columns of a busy table. What gets worse?',
      choices: ['Searching by any of them', 'Inserting new rows', 'Nothing, indexes are free'],
      answer: 1,
      explain:
        'Each new row now has to find its place in twelve trees as well, and sometimes split a page there. Index the columns you search by.',
    },
    {
      prompt: 'Why do databases use trees with hundreds of keys on a page rather than two?',
      choices: [
        'Fewer levels, so fewer pages to read',
        'The keys take up less space',
        'Pages never have to split',
      ],
      answer: 0,
      explain:
        'Reading a page is the slow part, and looking through one that is already in memory is quick. Wide pages pack more choices into every read.',
    },
  ],
});
