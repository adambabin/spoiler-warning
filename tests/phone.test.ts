import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone } from '../src/lib/phone';

describe('normalizePhone', () => {
  it('treats numbers without a country code as US/Canada', () => {
    expect(normalizePhone('(415) 555-2671')).toBe('+14155552671');
    expect(normalizePhone('415.555.2671')).toBe('+14155552671');
    expect(normalizePhone('1 415 555 2671')).toBe('+14155552671');
    expect(normalizePhone(' +1 (415) 555-2671 ')).toBe('+14155552671');
  });
  it('keeps other countries when they start with +', () => {
    expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(normalizePhone('+61 412 345 678')).toBe('+61412345678');
  });
  it('rejects things that cannot be a number', () => {
    for (const bad of ['', 'hello', '555-2671', '015 555 2671', '115 555 2671', '415 155 2671', '+0 123 456 789', '+1', '44 20 7946 0958', '+1234567890123456'])
      expect(normalizePhone(bad), bad).toBeNull();
  });
});

describe('formatPhone', () => {
  it('formats US/Canada numbers and leaves others as stored', () => {
    expect(formatPhone('14155552671')).toBe('(415) 555-2671');
    expect(formatPhone('+14155552671')).toBe('(415) 555-2671');
    expect(formatPhone('442079460958')).toBe('+442079460958');
  });
});
