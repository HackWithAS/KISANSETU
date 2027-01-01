import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js', import.meta.url),'utf8');
const start=source.indexOf('function subscribeCenterQueue()');
const end=source.indexOf('/* ---- Center: serve',start);
assert(start>=0&&end>start);
const turn=()=>new Promise(resolve=>setImmediate(resolve));

function setup(){
 const snapshots=[],writes=[],timers=new Map(),painted=new Map(),sync={innerHTML:''};
 let lastTimer=0;
 const store={profile:{centerId:'mock-center-a'},user:{uid:'mock-user-a'},_unsub:{}};
 const ctx=vm.createContext({
  store, db:{}, MAX_QUEUE_PUBLISHED:50,
  document:{getElementById:id=>id==='queue-sync'?sync:null,querySelectorAll:()=>[]},
  query:(...args)=>args,collection:(_db,name)=>name,where:(...args)=>args,orderBy:(...args)=>args,limit:n=>n,
  doc:(_db,collection,id)=>({collection,id}),
  updateDoc:(ref,patch)=>new Promise((resolve,reject)=>writes.push({ref,patch,resolve,reject})),
  onSnapshot:(ref,next,error)=>{const item={ref,next,error,stopped:false};snapshots.push(item);return()=>{item.stopped=true;};},
  paint:(id,html)=>painted.set(id,html),
  emptyState:(_ic,title,desc)=>title+' '+desc, t:key=>key, ic:()=>'', esc:String,
  console:{error:()=>{}}, declaredCropsSummary:()=>'',
  setTimeout:fn=>{const id=++lastTimer;timers.set(id,fn);return id;},
  clearTimeout:id=>timers.delete(id)
 });
 vm.runInContext(source.slice(start,end),ctx);
 ctx.subscribeCenterQueue();
 const empty=()=>snapshots[1].next({docs:[],empty:true});
 const center=()=>snapshots[0].next({exists:()=>true,data:()=>({govStatus:'active',queueLength:1,queueUids:['mock-farmer']})});
 return {snapshots,writes,timers,painted,sync,store,empty,center,
 stop(){Object.values(store._unsub).forEach(fn=>fn());store._unsub={};}};
}

{
 const m=setup();m.empty();
 assert.equal(m.writes.length,0,'No publication until active center snapshot is known');
 m.center();
 assert.equal(m.writes.length,1);
 assert.equal(m.writes[0].ref.id,'mock-center-a');
 m.writes[0].resolve();await turn();
 assert.match(m.sync.innerHTML,/queue_sync_ok/);
}
{
 const m=setup();m.center();m.empty();assert.equal(m.writes.length,1);
 m.snapshots[1].error({code:'permission-denied'});
 assert.match(m.painted.get('center-queue'),/queue_read_failed/);
 assert.doesNotMatch(m.painted.get('center-queue'),/no_queue/);
 m.writes[0].reject({code:'permission-denied'});await turn();
 assert.equal(m.timers.size,0,'Terminal listener failure must stop automatic publish retries');
 assert.doesNotMatch(m.sync.innerHTML,/queue_sync_ok/);
}
{
 const m=setup();m.center();m.empty();m.stop();
 m.store.profile={centerId:'mock-center-b'};m.store.user={uid:'mock-user-b'};
 m.writes[0].reject({code:'unavailable'});await turn();
 assert.equal(m.timers.size,0,'Detached error must not start another retry');
 m.snapshots[1].next({docs:[],empty:true});
 assert.equal(m.writes.length,1,'Stale callback must not write another center');
 assert.equal(m.sync.innerHTML,'','Detached completion must not paint status');
}
{
 const m=setup();m.center();m.empty();m.writes[0].reject({code:'unavailable'});await turn();
 assert.equal(m.timers.size,1);
 const staleRetry=[...m.timers.values()][0];m.stop();assert.equal(m.timers.size,0);
 staleRetry();assert.equal(m.writes.length,1,'Already queued retry must no-op after teardown');
}
{
 const m=setup();m.center();m.empty();m.snapshots[0].error({code:'permission-denied'});
 m.writes[0].resolve();await turn();
 assert.doesNotMatch(m.sync.innerHTML,/queue_sync_ok/);
 assert.equal(m.timers.size,0);
}
{
 const m=setup();m.empty();
 m.snapshots[0].next({exists:()=>true,data:()=>({govStatus:'pending'})});
 assert.equal(m.writes.length,0);
 m.store.profile={centerId:'mock-center-b'};m.store.user={uid:'mock-user-b'};
 m.center();assert.equal(m.writes.length,0,'Even before detach, a replaced principal is not current');
}
console.log('PASS center authorization readiness, distinct read error, no retries after detach/error, no stale writes or status');
