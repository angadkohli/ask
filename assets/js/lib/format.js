/* Currency formatting shared by products.js and studio.js */

export function inr(n){
  return '₹' + n.toLocaleString('en-IN');
}
