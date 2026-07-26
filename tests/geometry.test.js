import { describe, it, expect } from 'vitest';
import { geo } from '../assets/js/lib/geometry.js';

describe('geo', () => {
  it('returns a distinct rect for each known bag type', () => {
    expect(geo('cabin')).toEqual({ x:160, y:130, w:280, h:420, r:44 });
    expect(geo('checkin')).toEqual({ x:150, y:120, w:300, h:440, r:46 });
    expect(geo('duffel')).toEqual({ x:110, y:230, w:380, h:230, r:90 });
    expect(geo('kids')).toEqual({ x:170, y:150, w:260, h:380, r:50 });
  });

  it('falls back to the cabin layout for an unknown bag type', () => {
    expect(geo('not-a-real-bag')).toEqual(geo('cabin'));
  });

  it('falls back to the cabin layout when called with no argument', () => {
    expect(geo()).toEqual(geo('cabin'));
  });
});
