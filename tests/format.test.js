import { describe, it, expect } from 'vitest';
import { inr } from '../assets/js/lib/format.js';

describe('inr', () => {
  it('formats a typical price with the rupee sign and Indian digit grouping', () => {
    expect(inr(4499)).toBe('₹4,499');
  });

  it('groups large numbers using the Indian numbering system (lakhs)', () => {
    expect(inr(100000)).toBe('₹1,00,000');
  });

  it('formats zero', () => {
    expect(inr(0)).toBe('₹0');
  });

  it('formats small numbers without a separator', () => {
    expect(inr(299)).toBe('₹299');
  });
});
