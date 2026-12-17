/**
 * Everything the load balancing lesson teaches with. Loaded on demand when
 * the lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import {
  beatRoundRobin,
  loseAServer,
  noisyNeighbour,
  type LoadBalancingMetrics,
} from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<LoadBalancingMetrics>({
  story: [
    {
      title: 'One front door',
      body: 'A load balancer sits in front of a group of servers. Clients only ever talk to it, so servers can be added, removed or replaced without anyone noticing.',
    },
    {
      title: 'Take turns',
      body: 'Round robin hands each new request to the next server in line. It is simple and fair, as long as every server and every request is the same.',
    },
    {
      title: 'Some requests are heavy',
      body: 'One slow request can tie a server up while round robin keeps sending it more. Least connections checks who has the fewest unfinished requests and sends new work there.',
    },
    {
      title: 'Some servers are bigger',
      body: 'A machine three times as fast should get three times the work. Weighted round robin takes turns in proportion to each server’s weight.',
    },
    {
      title: 'Watch the slow tail',
      body: 'Averages hide pain. p99 is the time that 99 of every 100 requests beat, so it shows the slow tail people actually feel when a queue backs up.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [beatRoundRobin, loseAServer, noisyNeighbour],
  recap: [
    'A load balancer spreads requests over servers and routes around ones that are down.',
    'Round robin is fine when servers and requests are alike, and falls behind when they are not.',
    'Weighted round robin matches known differences in server size, but weights do not notice a server that slows down.',
    'Least connections reacts to how busy each server really is, so it copes with heavy requests and slow servers.',
    'Judge a balancer by its tail latency (p99), not its average: the tail is where queues show up first.',
  ],
  quiz: [
    {
      prompt:
        'Three small servers and one that is three times as fast. Which strategy sends the big one the right share without watching load?',
      choices: ['Round robin', 'Weighted round robin', 'Random'],
      answer: 1,
      explain:
        'Weighted round robin takes turns in proportion to the weights you give it, so a weight of 3 gets three requests for every one a weight-1 server gets.',
    },
    {
      prompt:
        'A disk goes bad and one server becomes slow, but its weight is unchanged. Which strategy steers work away from it?',
      choices: ['Weighted round robin', 'Round robin', 'Least connections'],
      answer: 2,
      explain:
        'Requests pile up on the slow server, so it has more unfinished connections. Least connections sees that and sends new work elsewhere. Weights are fixed, so weighted keeps feeding it.',
    },
    {
      prompt: 'Average latency is 300 ms but p99 is 4 s. What does that tell you?',
      choices: [
        'Almost everything is slow',
        'Most requests are fast, but 1 in 100 waits a long time',
        'The average must be wrong',
      ],
      answer: 1,
      explain:
        'p99 is the time 99% of requests beat. A low average with a high p99 means a slow tail, usually requests stuck in a backed-up queue.',
    },
    {
      prompt: 'Why does round robin hurt p99 when some requests are heavy?',
      choices: [
        'It sends requests to servers that are down',
        'It keeps queueing requests behind a heavy one instead of using idle servers',
        'It is slower to make a decision',
      ],
      answer: 1,
      explain:
        'Round robin does not look at load. Requests that land behind a heavy one wait for it to finish, even when other servers are idle, and those waits make up the tail.',
    },
  ],
});
