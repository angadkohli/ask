/* Bag body rect per bag type, used to lay out the canvas drawing */

export function geo(bagType){
  switch(bagType){
    case 'checkin': return {x:150,y:120,w:300,h:440,r:46};
    case 'duffel' : return {x:110,y:230,w:380,h:230,r:90};
    case 'kids'   : return {x:170,y:150,w:260,h:380,r:50};
    default       : return {x:160,y:130,w:280,h:420,r:44}; // cabin
  }
}
