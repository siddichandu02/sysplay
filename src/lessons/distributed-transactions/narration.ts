/**
 * Plain-language description of the travel desk sandbox, read out politely
 * to screen readers as things change.
 */
import type { TripSnapshot } from '../../sim/models/tripBooking';

const count = (amount: number, one: string, many: string) =>
  `${amount} ${amount === 1 ? one : many}`;

/** A few short sentences: how trips are booked, how the desk is, and who waits. */
export function describeDesk(snapshot: TripSnapshot): string {
  const { plan, desk, holding, half, booked, calledOff } = snapshot;
  if (desk === 'down') {
    if (holding > 0) {
      return `The desk is down. ${count(holding, 'service holds', 'services hold')} a place and can’t do anything else, so walk-ins wait.`;
    }
    const open =
      half > 0
        ? `${count(half, 'trip is', 'trips are')} half booked until it comes back.`
        : 'No trip is left half booked.';
    return `The desk is down. The services go on with their walk-ins. ${open}`;
  }
  const parts = [
    plan === 'commit'
      ? 'Two-phase commit: the desk asks all three services, they hold a place, and then it decides.'
      : 'Saga: the desk books one step after the other and undoes them if a later one fails.',
  ];
  if (desk === 'crashing') parts.push('The desk is about to crash.');
  if (booked + calledOff > 0) {
    parts.push(`${count(booked, 'trip', 'trips')} booked, ${calledOff} called off.`);
  }
  return parts.join(' ');
}
