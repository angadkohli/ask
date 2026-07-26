import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, it, expect } from 'vitest';
import { PRODUCTS } from '../assets/js/products.js';

// studio.html hardcodes each bag type's base price in a data-base attribute,
// separately from the PRODUCTS catalogue used on the home page. Nothing else
// keeps these two sources of truth in sync, so this test catches drift.
const STUDIO_BAG_TO_PRODUCT_NAME = {
  cabin: 'Yatri Cabin 55',
  checkin: 'Yatri Check-in 68',
  duffel: 'Yatri Duffel Pro',
  kids: 'Yatri Kids Explorer',
};

function readStudioBagOptions(){
  const html = readFileSync(resolve(process.cwd(), 'studio.html'), 'utf-8');
  const dom = new JSDOM(html);
  return [...dom.window.document.querySelectorAll('#bagType option')].map(opt => ({
    bag: opt.value,
    base: Number(opt.dataset.base),
  }));
}

describe('studio.html bag prices match the PRODUCTS catalogue', () => {
  const options = readStudioBagOptions();

  it('has an option for every bag type in the mapping', () => {
    const bagTypes = options.map(o => o.bag).sort();
    expect(bagTypes).toEqual(Object.keys(STUDIO_BAG_TO_PRODUCT_NAME).sort());
  });

  it.each(Object.entries(STUDIO_BAG_TO_PRODUCT_NAME))(
    'studio "%s" option base price matches its PRODUCTS entry',
    (bag, productName) => {
      const option = options.find(o => o.bag === bag);
      const product = PRODUCTS.find(p => p.name === productName);
      expect(option, `no studio.html option for bag type "${bag}"`).toBeTruthy();
      expect(product, `no PRODUCTS entry named "${productName}"`).toBeTruthy();
      expect(option.base).toBe(product.price);
    }
  );
});
