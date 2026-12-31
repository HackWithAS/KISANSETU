import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const start=source.indexOf('const MINUTES_PER_TOKEN = '),end=source.indexOf('function cropName(',start);
assert(start>=0&&end>start);
const ctx=vm.createContext({});vm.runInContext(source.slice(start,end),ctx);
assert.equal(ctx.centerWaitMin({counters:2,queueLength:3}),20);
assert.equal(ctx.centerWaitMin({counters:8,queueLength:0}),0);
assert.equal(ctx.centerWaitMin({counters:1,queueLength:50}),500);
for(const queueLength of [undefined,null,'','0','3',-1,1.5,51,Infinity,NaN,true]){
  assert.equal(ctx.centerWaitMin({counters:2,queueLength}),null,String(queueLength));
}
for(const counters of [undefined,null,'2',0,-1,1.5,9,Infinity,true]){
  assert.equal(ctx.centerWaitMin({counters,queueLength:4}),null,String(counters));
  assert.equal(ctx.waitForPosition({counters},2),null,String(counters));
}
const center={counters:2,queueLength:3,queueUids:['mock-a','mock-b','mock-c']};
assert.equal(ctx.queuePositionOf(center,'mock-c'),3);
assert.equal(ctx.waitForPosition(center,3),10);
assert.equal(ctx.waitForPosition(center,1),0);
assert.equal(ctx.queuePositionOf(center,'missing'),null);
assert.equal(ctx.queuePositionOf({...center,queueLength:2},'mock-c'),null);
assert.equal(ctx.centerWaitMin({...center,queueLength:2}),null);
assert.equal(ctx.centerWaitMin({...center,queueUids:['mock-a','mock-a','mock-c']}),null);
assert.equal(ctx.centerWaitMin(center),20);
for(const queueUids of [null,[],['mock-a','mock-a'],Array.from({length:51},(_,i)=>'mock-'+i)]){
  assert.equal(ctx.queuePositionOf({queueUids},queueUids?.[0]),null);
}
for(const pos of [null,0,-1,'2',51,Infinity,2.5])assert.equal(ctx.waitForPosition(center,pos),null);
console.log('Queue preview only uses valid rule-shaped counters, counts and unambiguous positions.');
