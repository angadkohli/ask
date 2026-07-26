import { describe, it, expect } from 'vitest';
import { calcTotal, ADDON_PRICES } from '../assets/js/lib/pricing.js';

describe('calcTotal', () => {
  const BASE = 4499;

  it('charges only the base price with no add-ons', () => {
    const total = calcTotal(BASE, { hasName: false, hasTheme: false, hasImage: false });
    expect(total).toBe(BASE);
  });

  it('adds the name personalisation surcharge', () => {
    const total = calcTotal(BASE, { hasName: true, hasTheme: false, hasImage: false });
    expect(total).toBe(BASE + ADDON_PRICES.name);
  });

  it('adds the print theme surcharge', () => {
    const total = calcTotal(BASE, { hasName: false, hasTheme: true, hasImage: false });
    expect(total).toBe(BASE + ADDON_PRICES.theme);
  });

  it('adds the custom art upload surcharge', () => {
    const total = calcTotal(BASE, { hasName: false, hasTheme: false, hasImage: true });
    expect(total).toBe(BASE + ADDON_PRICES.image);
  });

  it('stacks all three add-ons at once', () => {
    const total = calcTotal(BASE, { hasName: true, hasTheme: true, hasImage: true });
    expect(total).toBe(BASE + ADDON_PRICES.name + ADDON_PRICES.theme + ADDON_PRICES.image);
  });

  it('matches the advertised sample order total from the home page', () => {
    // index.html's "Sample order" card: Cabin 55 + name + mandala theme + photo upload = ₹5,696
    const total = calcTotal(4499, { hasName: true, hasTheme: true, hasImage: true });
    expect(total).toBe(5696);
  });
});
