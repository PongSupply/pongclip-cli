import assert from 'node:assert/strict';
import {pointRanges} from '../point-phases.mjs';
const table={x:.2,y:.45,w:.6,h:.25,corners:[{x:.3,y:.45},{x:.7,y:.45},{x:.8,y:.7},{x:.2,y:.7}]};
const padding={before:1,after:.65};
const flight=(t,x=.3)=>Array.from({length:6},(_,i)=>({t:t+i*.04,x:x+i*.035,y:.49+i*.003}));
const points=(items,duration=20,motion=[])=>pointRanges(items,duration,padding,table,motion);
assert.deepEqual(points([]),[]);
assert.deepEqual(points(flight(2).map(p=>({...p,x:.5,y:.5}))),[]);
assert.deepEqual(points(flight(2).map(p=>({...p,y:.12}))),[]); // Adjacent court in the background.
assert.deepEqual(points(flight(2).map(p=>({...p,y:.85}))),[]); // Dropped ball on the floor.
const single=points(flight(2));
assert.equal(single.length,1); // A serve with no return is still a point.
assert.ok(single[0].start<2 && single[0].end>2.2);
const toss=[{t:1.5,x:.27,y:.33},{t:1.7,x:.27,y:.26},{t:1.85,x:.28,y:.32}];
assert.ok(points([...toss,...flight(2)])[0].start<=.51);
assert.equal(points([...flight(2),...flight(3.25)]).length,1); // Brief occlusion.
const retrieval=flight(4).map(p=>({...p,y:.86}));
const crowd=Array.from({length:40},(_,i)=>({t:i*.4,change:.14}));
const separate=points([...flight(2),...retrieval,...flight(14)],20,crowd);
assert.equal(separate.length,2);
assert.ok(separate[0].end<4 && separate[1].start>=13);
assert.equal(points(flight(0),.21)[0].start,0);
assert.equal(points(flight(0),.21)[0].end,.21);
const cropped=points(flight(2),20,[{t:2.21,change:.95}]);
assert.equal(cropped[0].end,2.21); // Don't pad across a camera change.

// The first ball is hidden by the server. A stroke followed by a response
// from the other end backs up the edit, while the same movements alone keep nothing.
const swings=[
  {t:2,players:[0,0]}, {t:2.25,players:[.17,.01]}, {t:2.5,players:[.08,.01]},
  {t:2.75,players:[.025,.15]}, {t:3,players:[.015,.07]}
];
const hiddenServe=flight(3.2);
assert.ok(points(hiddenServe,20,swings)[0].start<=1.15);
assert.ok(points(hiddenServe)[0].start>=2);
assert.deepEqual(points([],20,swings),[]);
const falling=[{t:2.4,x:.50,y:.64},{t:2.54,x:.53,y:.74},
  {t:2.68,x:.55,y:.81},{t:2.8,x:.57,y:.75},{t:3.05,x:.60,y:.88}];
const atFloor=points([...flight(2),...falling])[0];
assert.ok(Math.abs(atFloor.end-(2.68+padding.after))<.001);

console.log('Point boundary regressions passed.');
