import { expect, test } from 'vitest';
import { createRateLimiter } from '../src/rateLimit.js';

test('the limit is per key and opens again when old actions leave the window', () => {
  let time = 0;
  const limiter = createRateLimiter(2, 1000, () => time);
  expect(limiter.tryUse('asha')).toBe(true); // at 0
  time = 600;
  expect(limiter.tryUse('asha')).toBe(true); // at 600
  expect(limiter.tryUse('asha')).toBe(false);
  expect(limiter.tryUse('ravi')).toBe(true);
  time = 1000; // the first action is now 1 second old
  expect(limiter.tryUse('asha')).toBe(true);
  expect(limiter.tryUse('asha')).toBe(false);
  limiter.reset('asha');
  expect(limiter.tryUse('asha')).toBe(true);
});
