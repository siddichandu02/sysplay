/**
 * Everything the CAP lesson teaches with. Loaded on demand when the lesson
 * opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { neverSayNo, openAndRight, sitItOut, type TicketMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<TicketMetrics>({
  story: [
    {
      title: 'Two offices, one theatre',
      body: 'You can buy a ticket in the West or in the East of town. Both offices keep the same seat plan. Before one of them sells a seat, it asks the other one, and then both mark it as sold.',
    },
    {
      title: 'No answer',
      body: 'Now the line between them is cut. A customer in the West wants a seat, the office asks, and nothing comes back. Maybe the seat is still free. Maybe the East is selling it right now. There is no way to find out.',
    },
    {
      title: 'Choice one: say no',
      body: 'The office can send the customer home. Both plans stay correct, but nobody gets a ticket until the line is back. This is called choosing consistency.',
    },
    {
      title: 'Choice two: sell anyway',
      body: 'Or it sells the seat and hopes for the best. Every customer gets a ticket, but the East does the same, and the two plans drift apart. This is called choosing availability.',
    },
    {
      title: 'The bill comes later',
      body: 'The line is back and the plans are compared. Most sales are simply copied over. But one seat has two owners. Whoever was first keeps it, and somebody has to apologize to the other one.',
    },
    {
      title: 'Agree before it breaks',
      body: 'There is something in between. The offices agree in advance: during a cut, the West sells only the upper half and the East only the lower one. No seat can be sold twice, and only those who want a seat from the wrong half go home.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [neverSayNo, openAndRight, sitItOut],
  recap: [
    'In a partition, parts of a system are running but can’t reach each other.',
    'Then you have to choose: refuse some requests, or give answers that may be wrong.',
    'CAP calls the first one consistency and the second one availability. Without a partition you can have both.',
    'From the inside, a cut looks just like a slow answer. How long you wait is part of the choice.',
    'Answering on both sides means merging later, so decide how to settle conflicts before they happen.',
    'Some data merges easily, like likes or shopping carts. A seat or a bank balance doesn’t.',
    'You don’t choose once for the whole system. Each kind of data can have its own rule.',
    'With three or more servers, a side with a majority can safely go on, as in Raft. Only the smaller side has to refuse.',
  ],
  quiz: [
    {
      prompt: 'The network between two data centres works fine. What do you have to give up?',
      choices: [
        'Consistency or availability, always one of them',
        'Neither of them',
        'Availability, because the two have to ask each other',
      ],
      answer: 1,
      explain:
        'CAP only forces a choice during a partition. Until then, asking each other costs a little time, but everybody gets a correct answer.',
    },
    {
      prompt:
        'A shop lets you fill your shopping cart even while its data centres can’t reach each other. Why is that a sensible choice?',
      choices: [
        'Two versions of a cart can be merged by keeping what is in either of them',
        'A cart is never changed in two places',
        'It doesn’t matter whether a cart is correct',
      ],
      answer: 0,
      explain:
        'A conflict costs little here. At worst an item you removed comes back, and you see it before you pay. Sending you away could cost a sale.',
    },
    {
      prompt: 'An office has waited two seconds for an answer. What does it know?',
      choices: [
        'The line is cut',
        'The other office has crashed',
        'Only that no answer has come so far',
      ],
      answer: 2,
      explain:
        'A cut line, a crashed office and a slow answer all look the same. A timeout doesn’t tell which one it is. It only decides when to stop waiting.',
    },
    {
      prompt:
        'Both offices kept selling during a cut. Now the same seat belongs to Ann in the West and to Ben in the East. What can the merge do?',
      choices: [
        'Find out that only one of them really bought it',
        'Pick one of them by a rule, and leave the other one to an apology',
        'Nothing, the plans stay different for good',
      ],
      answer: 1,
      explain:
        'Both sales really happened. The merge makes the plans equal again, but it can’t make both happy. The rest is up to the business: an apology, a refund or a better seat.',
    },
  ],
});
