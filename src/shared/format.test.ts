import { relativeTime, timeUntil } from './format';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(NOW + ms).toISOString();

it.each([
  [30_000, 'in less than a minute'], [MIN, 'in 1 minute'], [59 * MIN + 59_000, 'in 59 minutes'], [HOUR, 'in 1 hour'],
  [47 * HOUR + 59 * MIN, 'in 47 hours'], [48 * HOUR, 'in 2 days'], [72 * HOUR - 1_000, 'in 3 days'], [7 * 24 * HOUR, 'in 7 days'],
])('says how long until %d ms from now', (ms, text) => {
  expect(timeUntil(at(ms), NOW)).toBe(text);
});

it('says nothing of a moment that has passed or is not one', () => {
  expect(timeUntil(at(0), NOW)).toBeUndefined();
  expect(timeUntil(at(-MIN), NOW)).toBeUndefined();
  expect(timeUntil('soon', NOW)).toBeUndefined();
});

it('leaves relativeTime as it was for the past', () => {
  expect(relativeTime(new Date(Date.now() - 5 * MIN))).toBe('5m ago');
});
