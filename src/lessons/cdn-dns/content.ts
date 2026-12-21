/**
 * Everything the CDN and DNS lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { backOnline, calmLaunch, freshUpdate, type EdgeMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<EdgeMetrics>({
  story: [
    {
      title: 'Distance is waiting',
      body: 'A site lives on one server, the origin. Every visitor has to go there and back, and nothing goes faster than light in a cable. A visitor on the other side of the world waits for the distance, however fast the server is.',
    },
    {
      title: 'A copy next door',
      body: 'A content delivery network keeps copies of the site on edge servers all over the world. A visitor gets the file from the edge next door. Only when the edge has no copy does it make the long trip to the origin.',
    },
    {
      title: 'Copies get old',
      body: 'Every copy comes with a time to live. Until it runs out, the edge hands it out without asking. Publish an update, and the edges go on serving the old version until their copies expire.',
    },
    {
      title: 'Purge',
      body: 'The origin can tell the edges to drop their copies right away. Then the next visitor makes the long trip and fetches the new version. So copies can live long, which keeps the origin calm, and an update still goes out at once.',
    },
    {
      title: 'Who goes where',
      body: 'DNS turns the site’s name into the address of an edge, the nearest one that works. A city remembers that answer for its own time to live. If the edge breaks, visitors keep going there until the answer runs out.',
    },
    {
      title: 'A crowd for something new',
      body: 'A brand new file is on no edge yet. When a crowd asks for it at once, every visitor misses, and every miss is a trip to the origin. Unless the edge notices that it is already fetching that file, and lets the others wait for the same copy.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [backOnline, freshUpdate, calmLaunch],
  recap: [
    'Latency is mostly distance. Moving data closer to people beats making the server faster.',
    'A CDN keeps copies on edge servers near the visitors. A miss costs the whole trip to the origin.',
    'A longer time to live means more hits and a calmer origin, and older content after an update.',
    'A purge drops copies right away, so long lived copies and quick updates go together.',
    'DNS sends each visitor to a nearby edge that works. Its answers are cached for their own time to live.',
    'A short DNS TTL moves visitors away from a broken edge quickly, at the price of many more lookups.',
    'Request coalescing turns a crowd of misses for one file into a single trip to the origin.',
  ],
  quiz: [
    {
      prompt:
        'A site’s server is in Virginia and very fast, but visitors in Sydney find it slow. What helps them most?',
      choices: [
        'A bigger server in Virginia',
        'Copies of the site on a server near Sydney',
        'A faster database',
      ],
      answer: 1,
      explain:
        'The time goes into the trip, not into the work. Half the world and back takes long whatever the server does, so the fix is a shorter trip.',
    },
    {
      prompt:
        'Copies live for an hour. You publish a fix for a typo. Without doing anything else, when does everybody see it?',
      choices: [
        'Right away',
        'Within an hour, as the copies run out',
        'Never, the edges keep the first version forever',
      ],
      answer: 1,
      explain:
        'Each edge hands out its copy until the copy expires, then fetches the new version. A purge would make it immediate.',
    },
    {
      prompt: 'An edge breaks. Why do some visitors still fail for a while?',
      choices: [
        'DNS needs time to notice',
        'Their DNS answer still points to the broken edge until it runs out',
        'The edge is restarting',
      ],
      answer: 1,
      explain:
        'Resolvers keep an answer for its time to live and don’t ask again before that. A short TTL makes the switch faster, but means far more lookups.',
    },
    {
      prompt:
        'Ten thousand people ask an edge for a file it doesn’t have, all in the same second. With request coalescing, how many times does the edge ask the origin?',
      choices: ['Ten thousand', 'Once', 'Once for every hundred people'],
      answer: 1,
      explain:
        'The first miss starts a fetch, and everybody after that waits for the same copy instead of starting another one.',
    },
  ],
});
