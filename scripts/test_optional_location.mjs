import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const start=source.indexOf('function validLocationCoordinates('),end=source.indexOf('function parsePositive2dp(',start);
assert(start>=0&&end>start);
const ctx=vm.createContext({navigator:{}});
vm.runInContext(source.slice(start,end),ctx);
assert.equal(ctx.haversineKm(0,0,0,0),0);
assert.equal(ctx.haversineKm(null,0,0,0),null);
for(const points of [[91,0,0,0],[0,181,0,0],[0,0,-91,0],[0,0,0,-181],[NaN,0,0,0],['0',0,0,0]]){
  assert.equal(ctx.haversineKm(...points),null,JSON.stringify(points));
}
assert.equal(ctx.haversineKm(0,179,0,-179),222.4);
assert.equal(ctx.haversineKm(0,0,0,180),20015.1);
assert.equal(ctx.haversineKm(10,20,-10,-160),20015.1);
assert.equal(await ctx.tryGetLocation(),null);
for(const navigator of [
  {geolocation:null},
  {geolocation:{getCurrentPosition(){throw Error('synthetic permission failure')}}},
  {geolocation:{getCurrentPosition(_success,failure){failure({code:1})}}},
  {geolocation:{getCurrentPosition(success){success({coords:{latitude:95,longitude:0}})}}},
  {geolocation:{getCurrentPosition(success){success({coords:{latitude:10,longitude:181}})}}},
  {geolocation:{getCurrentPosition(success){success({coords:null})}}},
]){
  ctx.navigator=navigator;
  assert.equal(await ctx.tryGetLocation(),null);
}
ctx.navigator={geolocation:{getCurrentPosition(success,_failure,options){
  assert.equal(options.enableHighAccuracy,false);
  success({coords:{latitude:22.5,longitude:77.5}});
}}};
const result=await ctx.tryGetLocation();
assert.equal(result.latitude,22.5);assert.equal(result.longitude,77.5);
console.log('Optional location and valid great-circle distances passed; all location responses mocked.');
