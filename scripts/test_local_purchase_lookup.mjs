// Synthetic UI regression. No Firebase SDK, real farmer records or network.
// Run from the repository root: node --test scripts/test_local_purchase_lookup.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
const entry = source.slice(source.indexOf("async function openAddLocalPurchase()"), source.indexOf("function subscribeCenterCapacity()"));
assert.ok(entry.startsWith("async function openAddLocalPurchase()"));
const A = "6000000001", B = "6000000002";

async function fixture() {
  const control = (value = "") => ({
    value, textContent: "", readOnly: false, listeners: {},
    addEventListener(kind, fn) { this.listeners[kind] = fn; },
  });
  const mobile = control(), name = control(), status = control();
  const fields = {
    "#lp-mobile": mobile, "#lp-farmer": name, "#lp-link-status": status,
    "#lp-crop": control("synthetic-crop"), "#lp-qty": control("2"), "#lp-rate": control("3"), "#lp-amount": control(),
  };
  const box = {
    isConnected: true, querySelector: (selector) => fields[selector],
    addEventListener() {},
  };
  const root = { querySelector: (selector) => selector === ".modal" ? box : fields[selector] };
  let modal, writes = [], nextCenterRead = null;
  const timer = new Map(), pending = [];
  let tick = 0;
  const ctx = {
    db: {}, store: { user: { uid: "mock-account" }, profile: { centerId: "mock-center" } }, t: x => x, esc: x => x, cropName: x => x, fmtINR: x => String(x),
    parsePositive2dp: Number, MAX_QTY_QUINTAL: 100, MAX_RATE_PER_QUINTAL: 100,
    OP_TIMEOUT_MS: 100, roundMoney: x => x, navigator: { onLine: true },
    doc: () => ({}), collection: () => ({}), where: (_field, _op, val) => val, limit: n => n,
    query: (_collection, mobile) => mobile, withTimeout: p => p,
    fsRead: async () => nextCenterRead || ({ exists: () => true, data: () => ({ centerName: "Synthetic center", acceptedCrops: ["synthetic-crop"] }) }),
    openModal(config) { modal = config; config.onOpen(root); },
    getDocs(mobileValue) { return new Promise(resolve => pending.push({ mobileValue, resolve })); },
    setTimeout(fn) { timer.set(++tick, fn); return tick; }, clearTimeout(id) { timer.delete(id); },
    serverTimestamp: () => 0, setDoc: async (_doc, data) => writes.push(data), showToast() {}, console,
  };
  vm.runInNewContext(entry + "\nthis.open = openAddLocalPurchase;", ctx);
  await ctx.open();
  const input = value => { mobile.value = value; mobile.listeners.input(); };
  const start = value => {
    input(value);
    const jobs = [...timer.values()];
    timer.clear();
    assert.equal(jobs.length, 1);
    return jobs[0]();
  };
  const resolve = (index, id, dataOverride = {}) => {
    const item = pending[index];
    assert.ok(item, "synthetic query started");
    item.resolve(id ? { empty: false, docs: [{ id, data: () => ({ name: id, mobile: item.mobileValue, ...dataOverride }) }] } : { empty: true });
  };
  const save = async () => {
    const data = modal.getData(root);
    assert.equal(modal.validate(data), null);
    box.isConnected = false;
    await modal.onConfirm(data);
    return writes[0];
  };
  const typeName = value => { name.value = value; name.listeners.input?.(); };
  const setAccount = (uid, centerId) => { ctx.store.user = uid ? {uid} : null; ctx.store.profile = centerId ? {centerId} : null; };
  const openDeferred = () => {
    modal = null;
    let done;
    nextCenterRead = new Promise(resolve => { done = resolve; });
    const opened = ctx.open();
    const finish = () => done({exists:()=>true,data:()=>({centerName:"Synthetic center",acceptedCrops:["synthetic-crop"]})});
    return {opened,finish,hasModal:()=>!!modal};
  };
  return { mobile, name, status, box, input, start, resolve, save, typeName, setAccount, openDeferred, writes };
}

test("a slower response for an old mobile cannot replace the current link or saved farmer", async () => {
  const f = await fixture(), first = f.start(A), second = f.start(B);
  f.resolve(1, "mock-farmer-B"); await second;
  f.resolve(0, "mock-farmer-A"); await first;
  const saved = await f.save();
  assert.equal(saved.farmerId, "mock-farmer-B");
  assert.equal(f.name.value, "mock-farmer-B");
  assert.equal(saved.farmerMobile, B);
});
test("an old empty response cannot hide the newer linked status", async () => {
  const f = await fixture(), first = f.start(A), second = f.start(B);
  f.resolve(1, "mock-farmer-B"); await second;
  f.resolve(0, null); await first;
  assert.equal(f.status.textContent, "lp_farmer_linked");
  assert.equal(f.name.readOnly, true);
});
test("after editing to an invalid number, a pending result cannot overwrite the manual name", async () => {
  const f = await fixture(), pending = f.start(A);
  f.input(""); f.name.value = "Manual demo";
  f.resolve(0, "mock-farmer-A"); await pending;
  const saved = await f.save();
  assert.equal(saved.farmerId, undefined);
  assert.equal(saved.farmerName, "Manual demo");
  assert.equal(f.name.value, "Manual demo");
  assert.equal(f.name.readOnly, false);
});
test("editing a linked mobile clears the auto-filled name immediately", async () => {
  const f = await fixture(), pending = f.start(A);
  f.resolve(0, "mock-farmer-A"); await pending;
  f.input(B);
  assert.equal(f.name.value, "");
  assert.equal(f.name.readOnly, false);
});
test("changing a mobile with a manual name preserves that name", async () => {
  const f = await fixture();
  f.name.value = "Manual demo";
  f.input(B);
  assert.equal(f.name.value, "Manual demo");
});
test("changing away and back to the same number still rejects its first response", async () => {
  const f = await fixture(), first = f.start(A);
  f.input(B);
  const second = f.start(A);
  f.resolve(1, "mock-new"); await second;
  f.resolve(0, "mock-old"); await first;
  assert.equal(f.name.value, "mock-new");
});
test("a response after modal close cannot mutate the discarded form", async () => {
  const f = await fixture(), pending = f.start(A);
  f.box.isConnected = false;
  f.resolve(0, "mock-farmer-A"); await pending;
  assert.equal(f.name.value, "");
  assert.equal(f.status.textContent, "");
});
test("a current lookup still saves the matched farmer", async () => {
  const f = await fixture(), pending = f.start(A);
  f.resolve(0, "mock-farmer-A"); await pending;
  const saved = await f.save();
  assert.equal(saved.farmerId, "mock-farmer-A");
  assert.equal(saved.farmerName, "mock-farmer-A");
  assert.equal(saved.farmerMobile, A);
});


test("manual name entered while lookup is pending is never overwritten or linked", async () => {
  const f = await fixture(), pending = f.start(A);
  f.typeName("Typed manually");
  f.resolve(0, "mock-farmer-A"); await pending;
  const saved = await f.save();
  assert.equal(saved.farmerName, "Typed manually");
  assert.equal(saved.farmerId, undefined);
  assert.equal(f.name.readOnly, false);
});
test("malformed or mismatched farmer response stays manual", async () => {
  for (const data of [{mobile:B}, {name:""}, {name:22}]) {
    const f = await fixture(), pending = f.start(A);
    f.resolve(0, "mock-farmer-A", data); await pending;
    assert.equal(f.name.readOnly, false);
    f.typeName("Manual entry");
    const saved = await f.save();
    assert.equal(saved.farmerId, undefined);
    assert.equal(saved.farmerName, "Manual entry");
  }
});


test("a stale local purchase cannot write to a replacement center or account", async () => {
  for (const [uid,center] of [["other","mock-center"],["mock-account","other-center"],[null,null]]) {
    const f=await fixture();
    f.typeName("Manual test");
    f.setAccount(uid,center);
    await f.save();
    assert.equal(f.writes.length,0);
  }
});
test("center fetch completing after account change cannot open the old modal", async () => {
  const f=await fixture(), op=f.openDeferred();
  f.setAccount("other","other-center");
  op.finish();await op.opened;
  assert.equal(op.hasModal(),false);
});
test("farmer lookup completing after account change cannot reveal its result", async () => {
  const f=await fixture(), pending=f.start(A);
  f.setAccount("other","other-center");
  f.resolve(0,"mock-farmer-A");await pending;
  assert.equal(f.name.value,"");
  assert.equal(f.name.readOnly,false);
});
