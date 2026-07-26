import { describe, it, expect } from 'vitest';
import { shade } from '../assets/js/lib/color.js';

describe('shade', () => {
  it('lightens a colour by adding the amount to each channel', () => {
    expect(shade('#000000', 30)).toBe('rgb(30,30,30)');
  });

  it('darkens a colour by subtracting via a negative amount', () => {
    expect(shade('#ffffff', -28)).toBe('rgb(227,227,227)');
  });

  it('clamps channels at 255 so they never overflow', () => {
    expect(shade('#ffffff', 50)).toBe('rgb(255,255,255)');
  });

  it('clamps channels at 0 so they never go negative', () => {
    expect(shade('#000000', -50)).toBe('rgb(0,0,0)');
  });

  it('shades each channel independently', () => {
    expect(shade('#e4572e', 30)).toBe('rgb(255,117,76)');
  });
});
