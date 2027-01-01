import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const observer = source.slice(source.indexOf('let pendingLoginRole = null;'),
  source.indexOf('function detachAllListeners()'));
const demo = source.slice(source.indexOf('function enterDemo(role)'),
  source.indexOf('function demoNavItems()'));
const exitForgot = source.slice(source.indexOf('function exitForgot()'),
  source.indexOf('/* ============================== form helpers'));
const user = uid => ({ uid, providerData: [{ providerId: 'password' }] });
const snapshot = profile => ({ exists: () => Boolean(profile), data: () => profile });

function mount() {
  const store = { user: null, profile: null, screen: 'login', theme: 'light', lang: 'en',
    demoActive: false, _unsub: {} };
  const auth = { currentUser: null };
  const reads = [], screens = [], signouts = [], paints = [];
  let listener;
  const ctx = vm.createContext({ store, auth, db: {}, doc: (_, path, uid) => ({ path, uid }),
    onAuthStateChanged: (_, fn) => { listener = fn; },
    getDoc: ref => new Promise((resolve, reject) => reads.push({ref, resolve, reject})),
    detachAllListeners() {}, mount: () => screens.push(store.screen),
    applyTheme() {}, paintScreen() {}, paint: (id, html) => paints.push([id, html]), freshDemoState: () => ({}), DEMO_STATE: {},
    sessionStorage: { setItem() {}, removeItem() {} }, signOut: async () => { signouts.push(auth.currentUser?.uid); auth.currentUser = null; },
  });
  vm.runInContext(observer + demo + exitForgot, ctx);
  return { store, auth, reads, screens, signouts, paints, role: value => vm.runInContext('pendingLoginRole = '+JSON.stringify(value),ctx),
    emit: value => { auth.currentUser = value; return listener(value); },
    enterDemo: () => vm.runInContext("enterDemo('farmer')",ctx),
    exitDemo: () => vm.runInContext('exitDemo()',ctx),
    staleCallback: value => listener(value),
    getRole: () => vm.runInContext('pendingLoginRole',ctx) };
}

test('late successful profile cannot restore a signed-out dashboard', async () => {
  const f=mount(), previous=f.emit(user('old-uid'));
  await f.emit(null);
  f.reads[0].resolve(snapshot({role:'gov'})); await previous;
  assert.equal(f.store.screen,'login');
  assert.equal(f.store.user,null);
  assert.equal(f.store.profile,null);
  assert.ok(!f.screens.includes('gov'));
});
test('late profile cannot overwrite a newer authenticated user', async () => {
  const f=mount(), previous=f.emit(user('old-uid')), latest=f.emit(user('new-uid'));
  f.reads[1].resolve(snapshot({role:'farmer',name:'Current fictional profile'})); await latest;
  f.reads[0].resolve(snapshot({role:'gov',name:'Previous fictional profile'})); await previous;
  assert.equal(f.store.user.uid,'new-uid');
  assert.equal(f.store.profile.name,'Current fictional profile');
  assert.equal(f.store.screen,'farmer');
});
test('late wrong-role profile must not sign out the new account or consume login role', async () => {
  const f=mount(); f.role('farmer');
  const obsolete=f.emit(user('obsolete-uid'));
  f.role('center'); const latest=f.emit(user('current-uid'));
  f.reads[0].resolve(snapshot({role:'gov'})); await obsolete;
  assert.deepEqual(f.signouts,[]);
  assert.equal(f.getRole(),'center');
  f.reads[1].resolve(snapshot({role:'center'})); await latest;
  assert.equal(f.store.screen,'center');
});
test('late rejected profile leaves a newer successful dashboard intact', async () => {
  const f=mount(), previous=f.emit(user('old-uid')), latest=f.emit(user('new-uid'));
  f.reads[1].resolve(snapshot({role:'farmer'})); await latest;
  f.reads[0].reject(Error('fictional read failure')); await previous;
  assert.equal(f.store.screen,'farmer');
  assert.equal(f.store.user.uid,'new-uid');
});
test('enter and exit demo invalidates an outstanding real profile read', async () => {
  const f=mount(), pending=f.emit(user('old-uid'));
  f.enterDemo(); f.exitDemo();
  f.reads[0].resolve(snapshot({role:'gov'})); await pending;
  assert.equal(f.store.screen,'login');
  assert.ok(!f.screens.includes('gov'));
});
test('same UID new auth event still invalidates older profile data', async () => {
  const f=mount(), first=f.emit(user('same-uid')), second=f.emit(user('same-uid'));
  f.reads[1].resolve(snapshot({role:'farmer',name:'new profile'})); await second;
  f.reads[0].resolve(snapshot({role:'farmer',name:'obsolete profile'})); await first;
  assert.equal(f.store.profile.name,'new profile');
});
test('current missing profile or legitimate read error does not retain prior profile', async () => {
  const f=mount(), first=f.emit(user('prior-uid'));
  f.reads[0].resolve(snapshot({role:'farmer'})); await first;
  const second=f.emit(user('unavailable-uid'));
  f.reads[1].reject(Error('fictional unavailable')); await second;
  assert.equal(f.store.screen,'login');
  assert.equal(f.store.profile,null);
  assert.equal(f.store.user,null);
});

test('current wrong-role login still signs out that exact user', async () => {
  const f=mount(); f.role('farmer');
  const pending=f.emit(user('wrong-role'));
  f.reads[0].resolve(snapshot({role:'gov'})); await pending;
  assert.deepEqual(f.signouts,['wrong-role']);
  await f.emit(null);
  assert.equal(f.store.screen,'login');
  assert.equal(f.store.profile,null);
  assert.ok(!f.screens.includes('gov'));
});
test('new Google account may still complete its farmer profile', async () => {
  const f=mount(); f.role('farmer');
  const pending=f.emit({uid:'new-google',providerData:[{providerId:'google.com'}],displayName:'Fictional'});
  f.reads[0].resolve(snapshot(null));await pending;
  assert.equal(f.store.screen,'googleComplete');
  assert.equal(f.store.googleProfile.uid,'new-google');
});
test('profile switch immediately retires old role, modal and action state', async () => {
  const f=mount();
  const first=f.emit(user('prior'));f.reads[0].resolve(snapshot({role:'farmer'}));await first;
  f.store.modal={body:'fictional old private draft'};f.store.accountOpen=true;
  const second=f.emit(user('next'));
  assert.equal(f.store.screen,'loading');
  assert.equal(f.store.profile,null);
  assert.equal(f.store.user,null);
  assert.equal(f.store.modal,null);
  assert.equal(f.store.accountOpen,false);
  assert.ok(f.paints.some(([id,html])=>id==='modal-root'&&html===''));
  f.reads[1].resolve(snapshot({role:'center'}));await second;
  assert.equal(f.store.screen,'center');
});
test('a queued callback for a no-longer-current Auth identity never starts a read', async () => {
  const f=mount(), latest=f.emit(user('current'));
  await f.staleCallback(user('outdated'));
  assert.equal(f.reads.length,1);
  f.reads[0].resolve(snapshot({role:'farmer'}));await latest;
  assert.equal(f.store.user.uid,'current');
});
