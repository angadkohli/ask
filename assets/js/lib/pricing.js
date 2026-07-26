/* Studio add-on pricing, kept separate from DOM updates for testability */

export const ADDON_PRICES = { name: 299, theme: 499, image: 399 };

export function calcTotal(base, { hasName, hasTheme, hasImage }){
  return base
    + (hasName  ? ADDON_PRICES.name  : 0)
    + (hasTheme ? ADDON_PRICES.theme : 0)
    + (hasImage ? ADDON_PRICES.image : 0);
}
