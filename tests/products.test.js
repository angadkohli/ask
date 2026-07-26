import { describe, it, expect } from 'vitest';
import { PRODUCTS, suitcaseSVG } from '../assets/js/products.js';

describe('PRODUCTS catalogue', () => {
  it('has at least one product', () => {
    expect(PRODUCTS.length).toBeGreaterThan(0);
  });

  it('gives every product the fields the product grid renders', () => {
    for (const p of PRODUCTS) {
      expect(typeof p.name).toBe('string');
      expect(p.name.length).toBeGreaterThan(0);
      expect(typeof p.tag).toBe('string');
      expect(p.color).toMatch(/^#[0-9a-f]{3,6}$/i);
      expect(typeof p.desc).toBe('string');
      expect(Number.isFinite(p.price)).toBe(true);
      expect(Number.isFinite(p.mrp)).toBe(true);
    }
  });

  it('never prices a product above its own MRP', () => {
    for (const p of PRODUCTS) {
      expect(p.price).toBeLessThanOrEqual(p.mrp);
    }
  });

  it('gives every product a unique name', () => {
    const names = PRODUCTS.map(p => p.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('suitcaseSVG', () => {
  it('embeds the requested body colour', () => {
    const svg = suitcaseSVG('#e4572e', '#ffd9c9');
    expect(svg).toContain('#e4572e');
    expect(svg).toContain('#ffd9c9');
  });

  it('defaults the accent colour to white when omitted', () => {
    const svg = suitcaseSVG('#123456');
    expect(svg).toContain('#ffffff');
  });

  it('returns a well-formed inline <svg>', () => {
    const svg = suitcaseSVG('#123456', '#abcdef');
    expect(svg.trim().startsWith('<svg')).toBe(true);
    expect(svg.trim().endsWith('</svg>')).toBe(true);
  });
});
