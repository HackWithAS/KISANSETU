import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const snippets=[
 ['function validLocationCoordinates(', 'function parsePositive2dp('],
 ['function locationShareHtml(', 'function wireLocationSelects('],
 ['function locationPayload(', 'async function submitSignup('],
 ['function openProfileModal(', '/* Spark-plan token booking:'],
 ['function subscribeCenterCapacity(', 'function subscribeCenterNotif(']
];
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const tick=()=>new Promise(r=>setImmediate(r));
function element(){return {isConnected:true,disabled:false,textContent:'',innerHTML:'',handlers:{},addEventListener(name,fn){this.handlers[name]=fn;},click(){return this.handlers.click?.();}};}
function harness(role='farmer'){
 const owner={uid:'fictional-owner-a'},profile={role,centerId:'fictional-center-a'};
 const store={user:owner,profile,screen:role,farmerTab:'home',centerTab:'capacity',_unsub:{},signupStep:2,signupData:{},googleStep:2,googleData:{},demoActive:false,lang:'en'};
 const auth={currentUser:owner}, writes=[], toasts=[], paints=[], reads=[], listeners=[], geo=[], els={};
 const get=id=>els[id]??null;
 const add=id=>els[id]=element();
 const doc=(db,kind,id)=>({kind,id});
 const root={querySelector:s=>get(s.slice(1))};
 const ctx=vm.createContext({store,auth,db:{},navigator:{geolocation:{getCurrentPosition(ok,bad){geo.push({ok,bad});}}},
  document:{getElementById:get,querySelectorAll:()=>[]},
  t:x=>x,ic:()=>'',esc:x=>String(x),loadingBlock:()=>'',farmerProfileCardHtml:()=>'fake farmer',centerProfileCardHtml:()=>'fake center',
  locationAdapter:{getStates:()=>[]},nameFromList:()=>null,districtsFor:()=>[],blocksFor:()=>[],villagesFor:()=>[],
  doc,collection:(db,kind)=>kind,where:(...args)=>args,query:(...args)=>args,limit:n=>n,
  getDoc:ref=>{const d=defer();reads.push({ref,...d});return d.promise;},
  updateDoc:async(ref,payload)=>{writes.push({ref,payload});},
  serverTimestamp:()=>null,showToast:x=>toasts.push(x),paint:(...a)=>paints.push(a),renderNearbyCenters:()=>'',emptyState:()=>'',console,
  onSnapshot:(ref,cb,err)=>{const entry={ref,cb,err,stopped:false};listeners.push(entry);return ()=>entry.stopped=true;},
  openModal:cfg=>{store.modal=cfg;cfg.onOpen?.(root);}});
 for(const [a,b] of snippets){const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start,a);vm.runInContext(source.slice(start,end),ctx);}
 const swap=()=>{store.user={uid:'fictional-owner-b'};auth.currentUser=store.user;store.profile={role,centerId:'fictional-center-b'};};
 const staticDoc=(data={})=>({exists:()=>true,data:()=>data});
 const completeLoc=(i=0)=>geo[i].ok({coords:{latitude:22.5,longitude:77.5}});
 return {ctx,store,auth,writes,toasts,paints,reads,listeners,geo,els,add,swap,staticDoc,completeLoc};
}
const tests=[];
const test=(name,fn)=>tests.push([name,fn]);
test('signup abandoned permission never mutates draft or replacement form',async()=>{
 const h=harness();h.store.screen='signup';h.store.user=null;h.auth.currentUser=null;
 const btn=h.add('loc-share-btn'),oldStatus=h.add('loc-share-status'),draft=h.store.signupData;
 h.ctx.wireLocationShareButton(draft);const pending=btn.click();
 btn.isConnected=false;h.store.screen='googleComplete';h.store.user={uid:'new-user'};h.auth.currentUser=h.store.user;
 h.add('loc-share-btn');const replacement=h.add('loc-share-status');h.completeLoc();await pending;
 assert.equal(draft.latitude,undefined);assert.equal(replacement.textContent,'');assert.equal(oldStatus.textContent,'');
});
test('active signup location works and preserves coordinate zero',async()=>{
 const h=harness();h.store.screen='signup';h.store.user=null;h.auth.currentUser=null;
 const btn=h.add('loc-share-btn'),status=h.add('loc-share-status');h.ctx.wireLocationShareButton(h.store.signupData);
 const p=btn.click();h.geo[0].ok({coords:{latitude:0,longitude:77.5}});await p;
 assert.equal(h.store.signupData.latitude,0);assert.match(status.textContent,/0\.0000/);
 const result=h.ctx.locationPayload(h.store.signupData);assert.equal(result.latitude,0);assert.equal(result.longitude,77.5);
 const invalid=h.ctx.locationPayload({latitude:91,longitude:77.5});assert.equal(invalid.latitude,null);assert.equal(invalid.longitude,null);
});
test('farmer profile ignores replaced account before profile read completes',async()=>{
 const h=harness(),body=h.add('profile-modal-body'),btn=h.add('farmer-update-location');
 h.ctx.openProfileModal();h.swap();h.reads[0].resolve(h.staticDoc({name:'fictional-old'}));await tick();
 assert.equal(body.innerHTML,'');assert.equal(btn.handlers.click,undefined);
});
test('farmer profile must not write new account after delayed location permission',async()=>{
 const h=harness();h.add('profile-modal-body');const btn=h.add('farmer-update-location');
 h.ctx.openProfileModal();h.reads[0].resolve(h.staticDoc());await tick();
 const p=btn.click();h.swap();h.completeLoc();await p;
 assert.equal(h.writes.length,0);assert.equal(h.toasts.length,0);
});
test('closing profile cancels pending location result',async()=>{
 const h=harness();h.add('profile-modal-body');const btn=h.add('farmer-update-location');
 h.ctx.openProfileModal();h.reads[0].resolve(h.staticDoc());await tick();
 const p=btn.click();h.store.modal=null;btn.isConnected=false;h.completeLoc();await p;
 assert.equal(h.writes.length,0);
});
test('active profile writes only captured farmer',async()=>{
 const h=harness();h.add('profile-modal-body');const btn=h.add('farmer-update-location');
 h.ctx.openProfileModal();h.reads[0].resolve(h.staticDoc());await tick();
 const p=btn.click();h.completeLoc();await p;
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].ref.id,'fictional-owner-a');
});
test('farmer home abandoned pending read never starts listener',async()=>{
 const h=harness();h.ctx.subscribeFarmerHome();h.swap();h.reads[0].resolve(h.staticDoc({districtCode:'fictional'}));await tick();
 assert.equal(h.listeners.length,0);
});
test('farmer home delayed location cannot write replacement account',async()=>{
 const h=harness();const btn=h.add('farmer-home-update-location');
 h.ctx.subscribeFarmerHome();h.reads[0].resolve(h.staticDoc({districtCode:'fictional'}));await tick();
 h.listeners[0].cb({docs:[]});const p=btn.click();h.swap();h.completeLoc();await p;
 assert.equal(h.writes.length,0);assert.equal(h.toasts.length,0);
});
test('farmer home refresh cancels prior listener and ignores its late callback',async()=>{
 const h=harness();h.ctx.subscribeFarmerHome();h.reads[0].resolve(h.staticDoc({districtCode:'fictional'}));await tick();
 const first=h.listeners[0];h.ctx.subscribeFarmerHome();
 assert.equal(first.stopped,true);first.cb({docs:[]});assert.equal(h.paints.length,0);
 h.reads[1].resolve(h.staticDoc({districtCode:'fictional'}));await tick();
 h.listeners[1].cb({docs:[]});assert.equal(h.paints.length,1);
});
test('center permission cannot write replacement center after account switch',async()=>{
 const h=harness('center');const btn=h.add('center-share-location');
 h.ctx.subscribeCenterCapacity();h.listeners[0].cb(h.staticDoc({govStatus:'active'}));
 const p=btn.click();h.swap();h.completeLoc();await p;
 assert.equal(h.writes.length,0);assert.equal(h.toasts.length,0);
});
test('active center retains exact captured center target',async()=>{
 const h=harness('center');const btn=h.add('center-share-location');
 h.ctx.subscribeCenterCapacity();h.listeners[0].cb(h.staticDoc({govStatus:'active'}));
 const p=btn.click();h.completeLoc();await p;assert.equal(h.writes.length,1);
 assert.equal(h.writes[0].ref.id,'fictional-center-a');
});
test('Google completion remains optional, current and account-bound',async()=>{
 const h=harness();h.store.screen='googleComplete';const draft=h.store.googleData;
 const btn=h.add('loc-share-btn'),status=h.add('loc-share-status');h.ctx.wireLocationShareButton(draft);
 const first=btn.click();h.geo[0].bad({code:1});await first;
 assert.equal(draft.latitude,undefined);assert.equal(btn.disabled,false);assert.equal(status.textContent,'location_denied');
 const second=btn.click();h.completeLoc(1);await second;assert.equal(draft.latitude,22.5);
 const third=btn.click();h.store.googleData={};h.geo[2].ok({coords:{latitude:1,longitude:2}});await third;
 assert.equal(draft.latitude,22.5);assert.equal(h.store.googleData.latitude,undefined);
});
test('stale auth state is detected before the app store receives its logout callback',async()=>{
 const h=harness();h.add('profile-modal-body');const btn=h.add('farmer-update-location');
 h.ctx.openProfileModal();h.reads[0].resolve(h.staticDoc());await tick();
 const p=btn.click();h.auth.currentUser=null;h.completeLoc();await p;
 assert.equal(h.writes.length,0);
});
test('a pending write already sent remains scoped to the old account and has no new-session toast',async()=>{
 const h=harness();h.add('profile-modal-body');const btn=h.add('farmer-update-location'),write=defer();
 h.ctx.updateDoc=(ref,payload)=>{h.writes.push({ref,payload});return write.promise;};
 h.ctx.openProfileModal();h.reads[0].resolve(h.staticDoc());await tick();
 const p=btn.click();h.completeLoc();await tick();
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].ref.id,'fictional-owner-a');assert.equal(btn.disabled,true);
 await btn.click();assert.equal(h.geo.length,1);
 h.swap();write.resolve();await p;assert.equal(h.toasts.length,0);assert.equal(h.reads.length,1);
});
test('farmer home active button writes captured farmer and refreshes',async()=>{
 const h=harness(),btn=h.add('farmer-home-update-location');h.ctx.subscribeFarmerHome();
 h.reads[0].resolve(h.staticDoc({districtCode:'fictional'}));await tick();h.listeners[0].cb({docs:[]});
 const pending=btn.click();h.completeLoc();await pending;
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].ref.id,'fictional-owner-a');
 assert.equal(h.listeners[0].stopped,true);assert.equal(h.reads.length,2);
});
test('center retired capacity listener cannot paint or process an old request on return',async()=>{
 const h=harness('center'),btn=h.add('center-share-location');h.ctx.subscribeCenterCapacity();
 const first=h.listeners[0];first.cb(h.staticDoc({govStatus:'active'}));const p=btn.click();
 h.store._unsub.center();h.store.centerTab='queue';h.store.centerTab='capacity';
 h.ctx.subscribeCenterCapacity();first.cb(h.staticDoc({govStatus:'active'}));
 h.completeLoc();await p;assert.equal(h.paints.length,1);assert.equal(h.writes.length,0);
});
let failures=0;
for(const [name,fn] of tests){try{await fn();console.log('PASS',name);}catch(e){failures++;console.error('FAIL',name,'—',e.message.split('\n')[0]);}}
console.log(tests.length-failures+'/'+tests.length+' synthetic location ownership scenarios passed.');
if(failures)process.exitCode=1;
