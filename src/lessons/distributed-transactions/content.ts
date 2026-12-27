/**
 * Everything the distributed transactions lesson teaches with. Loaded on
 * demand when the lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { allOrNothing, nobodyWaits, nothingToUndo, type TripMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<TripMetrics>({
  story: [
    {
      title: 'One trip, three bookings',
      body: 'A trip needs a flight, a hotel and a car. Each one is sold by a service with its own database. A flight without a hotel is no good to anybody, so either all three are booked or none of them.',
    },
    {
      title: 'Ask first, then decide',
      body: 'The travel desk asks all three at once. Each service checks, holds a place and says yes. Only when there are three yeses does the desk tell them to book. This is called two-phase commit.',
    },
    {
      title: 'The desk goes silent',
      body: 'Everybody has said yes, and then the desk crashes. The hotel can’t book, because maybe the car said no. It can’t let go either, because maybe the desk told the flight to book. So it holds on, and everybody else waits.',
    },
    {
      title: 'Step by step instead',
      body: 'A saga holds nothing. It books the flight for real, then the hotel, then the car. Every service is free again right after its own step, so a crash of the desk stops nobody else.',
    },
    {
      title: 'No way forward, so go back',
      body: 'This time there is no car. The hotel and the flight are booked already, and there is no rewind. The desk cancels them, one after the other, the latest one first. Until that is done, anybody can see a half-booked trip.',
    },
    {
      title: 'The risky step first',
      body: 'Cars sell out the most. If the desk starts with the car, it hears the no before anything else is booked, and there is nothing to undo.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [nobodyWaits, allOrNothing, nothingToUndo],
  recap: [
    'A change that spans several services needs a plan for the case that only some of them succeed.',
    'Two-phase commit asks first and decides then. Nobody ever sees a half-done change.',
    'After a yes, a service has to hold its place until it hears the decision. If the coordinator is gone, it is stuck.',
    'A saga is a chain of small local transactions. It holds no locks between them.',
    'When a step fails, a saga runs compensations: new actions that make up for the earlier ones, in reverse order.',
    'Some things can’t be undone, like an email. Put those last, and the steps that fail most often first.',
    'Both need a log. A coordinator that writes down its progress can go on after a crash.',
    'In practice, two-phase commit fits inside one database system, and sagas fit between separate services.',
  ],
  quiz: [
    {
      prompt:
        'A service said yes in two-phase commit and has heard nothing since. Why can’t it just let go after a while?',
      choices: [
        'The others may have been told to commit already',
        'Its lock can’t be removed by software',
        'The coordinator would crash again',
      ],
      answer: 0,
      explain:
        'After its yes, the decision is no longer its own. If it lets go while the others commit, the trip ends up half booked, which is exactly what the protocol promised to avoid.',
    },
    {
      prompt: 'What is a compensation in a saga?',
      choices: [
        'A rollback that makes it as if the step never happened',
        'A new action that makes up for an earlier one',
        'A second try of the step that failed',
      ],
      answer: 1,
      explain:
        'The earlier step was real and others could see it. Cancelling a booking or sending a refund is another real step, and it can take time or even fail and need a retry.',
    },
    {
      prompt:
        'An order saga charges the card, reserves the item and sends a confirmation email. Where does the email belong?',
      choices: ['First, so the customer knows early', 'It doesn’t matter', 'Last'],
      answer: 2,
      explain:
        'You can refund a charge and release an item, but you can’t take back an email. Steps that can’t be undone go last, when nothing can fail any more.',
    },
    {
      prompt:
        'Halfway through a saga, another customer looks at the hotel’s free rooms. What do they see?',
      choices: [
        'The room is taken, even though the trip may still be called off',
        'The room is free until the whole trip is booked',
        'Nothing, they have to wait until the saga is over',
      ],
      answer: 0,
      explain:
        'Each step counts right away. That is why nobody has to wait, and also why others can see a state that may be undone a moment later.',
    },
  ],
});
