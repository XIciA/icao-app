import { ringHit, ringSegments } from '../community-ring';

it('hits each visible arc clockwise from noon, including repeated selections', () => {
  const arcs = ringSegments([{color:'red',count:3}, {color:'yellow',count:4}, {color:'green',count:1}]);
  expect([[192,110],[110,192],[79,34],[192,110]].map(([x,y]) => ringHit(arcs,x,y)?.color))
    .toEqual(['red','yellow','green','red']);
  expect(ringHit(arcs,110,110)).toBeUndefined();
  expect(ringHit(arcs,0,0)).toBeUndefined();
});
it('preserves small arcs and ignores empty groups', () => {
  expect(ringSegments([])).toEqual([]);
  const arcs = ringSegments([{color:'red',count:0},{color:'green',count:1},{color:'yellow',count:1000}]);
  expect(ringHit(arcs,110.1,28)?.color).toBe('green');
  expect(ringHit(ringSegments([{color:'red',count:1}]),28,110)?.color).toBe('red');
});
