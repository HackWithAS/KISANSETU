/**
 * Offline reference-data regression. Uses real adapter modules and actual
 * UI render/retry functions with a minimal DOM stub, never Firebase.
 * Run: node --test scripts/test_reference_data.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const read = (path) => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const fixture = (name) => JSON.parse(read("data/" + name + ".json"));
let serial = 0;
async function loadModule(name) {
  const code = read("data/" + name + "Adapter.js") + "\n// test instance " + serial++;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}
const response = (data, ok = true) => ({ok, json: async () => data});

for (const [kind, name, invalid] of [
  ["crops", "crops", {crops: [null]}],
  ["location", "locations", {development_sample: {state: {code: "9", name_en: "State", districts: [{code:"1", name_en:"District", blocks: {}}]}}}]
]) {
  test(kind + ": network failure rejects, concurrent retry coalesces and succeeds", async () => {
    const adapter = await loadModule(kind);
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) throw new Error("offline");
      return response(fixture(name));
    };
    try {
      const first = adapter.ready();
      await assert.rejects(first);
      assert.equal(adapter.isReady(), false);
      if (adapter.hasFailed) assert.equal(adapter.hasFailed(), true);
      const retry = adapter.ready();
      assert.notStrictEqual(retry, first, "a rejected promise must not poison later attempts");
      assert.equal(adapter.hasFailed(), false);
      assert.strictEqual(adapter.ready(), retry);
      await retry;
      await adapter.ready();
      assert.equal(calls, 2);
      assert.equal(adapter.isReady(), true);
    } finally { globalThis.fetch = original; }
  });
  test(kind + ": HTTP and malformed JSON data cannot become ready", async () => {
    const adapter = await loadModule(kind);
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) return response(fixture(name), false);
      if (calls === 2) return response(invalid);
      if (calls === 3) return {ok:true,json: async () => {throw new SyntaxError("bad json");}};
      return response(fixture(name));
    };
    try {
      for (let i = 0; i < 3; i++) {
        await assert.rejects(adapter.ready());
        assert.equal(adapter.isReady(), false);
      }
      await adapter.ready();
      assert.equal(adapter.isReady(), true);
      assert.equal(calls, 4);
      if (kind === "crops") {
        const groups = adapter.getCropsByCategory();
        assert.equal(groups.flatMap(g => g.crops).length, fixture(name).crops.length);
        assert.ok(groups.every(g => g.categoryHi));
      } else {
        assert.equal(adapter.getStates()[0].code, "9");
        assert.ok(adapter.getDistricts("9").some(d => d.code === "131"));
        assert.ok(adapter.getBlocks("130").length);
        assert.deepEqual(adapter.getVillages("959"), []);
      }
    } finally { globalThis.fetch = original; }
  });
}

test("actual UI retries only the unavailable panel and never repaints the whole form", async () => {
  const app = read("app.js");
  const segment = (from, to) => {
    const start = app.indexOf(from), end = app.indexOf(to, start);
    assert.ok(start >= 0 && end > start, "UI source marker missing");
    return app.slice(start, end);
  };
  const locationAdapter = {
    failed: true, readyState: false,
    hasFailed() { return this.failed; }, isReady() { return this.readyState; },
    ready() { this.failed = false; return Promise.resolve().then(() => { this.readyState = true; }); },
    getStates() { return [{code:"9",name:"State",nameHi:"State"}]; },
    getDistricts() { return []; }, getBlocks() { return []; }, getVillages() { return []; }
  };
  const cropsAdapter = {
    hasFailed() { return false; }, isReady() { return true; },
    getCropsByCategory() { return [{category:"Cereal", categoryHi:"Cereal", crops:[{code:"rice",name:"Rice",nameHi:"Rice"}]}]; }
  };
  const store = {screen:"gov",govTab:"register",lang:"en",centerRegisterData:{crops:["rice"]}};
  let markerHtml = "", cropHtml = "", changes = 0, repaint = 0;
  const nameField = {value:"Synthetic unsaved center"};
  let marker, button;
  const document = {querySelector(selector) {
    if (selector === '[data-reference-pending="location"]') return marker;
    if (selector === '[data-reference-retry="location"]') return button;
    return null;
  }};
  const assignMarker = (value) => {
    markerHtml = value;
    marker = value.includes('data-reference-pending="location"') ? {set outerHTML(html) { assignMarker(html); }} : null;
    button = value.includes('data-reference-retry="location"') ? {disabled:false, textContent:""} : null;
  };
  const run = new Function("locationAdapter","cropsAdapter","store","document","t","esc","paintScreen",
    segment("function referenceAdapter", "/* ============================== icons") +
    segment("function districtsFor", "/* Optional \"share current location\"") +
    segment("function wireLocationSelects", "/* ---- main crops multi-select") +
    segment("function cropsStepHtml", "/* ---- farmer signup") +
    "return {locationStepHtml,cropsStepHtml,wireLocationSelects,wireReferenceRetry,refreshReferencePlaceholder};");
  const ui = run(locationAdapter,cropsAdapter,store,document,k=>k,x=>String(x),()=>{repaint++;});
  assignMarker(ui.locationStepHtml(store.centerRegisterData));
  cropHtml = ui.cropsStepHtml(store.centerRegisterData.crops);
  assert.match(markerHtml, /reference_load_failed/);
  assert.match(markerHtml, /type="button"[^>]*data-reference-retry="location"/);
  assert.match(cropHtml, /value="rice" checked/);
  const form = {addEventListener(type, handler) { assert.equal(type,"change"); this.handler=handler; }};
  ui.wireLocationSelects(form, (key,value) => { assert.equal(key,"state"); assert.equal(value,"9"); changes++; });
  ui.wireReferenceRetry("location");
  button.onclick();
  assert.match(markerHtml, /loading/);
  await Promise.resolve();
  await Promise.resolve();
  assert.match(markerHtml, /data-loc-level="state"/);
  assert.equal(repaint, 0);
  assert.equal(nameField.value, "Synthetic unsaved center");
  assert.match(cropHtml, /value="rice" checked/);
  form.handler({target:{matches:()=>true,dataset:{locLevel:"state"},value:"9"}});
  assert.equal(changes, 1);
});

test("government registration rejects an unavailable reference list before reading inputs or contacting Firebase", async () => {
  const app = read("app.js");
  const start = app.indexOf("function wireGovRegister()");
  const end = app.indexOf("function freshDemoState()", start);
  assert.ok(start >= 0 && end > start);
  let submission, prevented = 0, errors = [];
  const form = {addEventListener(type, handler) {
    if (type === "submit") submission = handler;
  }};
  const document = {getElementById(id) { assert.equal(id,"gov-register-form"); return form; }};
  const setup = new Function("document","wireLocationSelects","clearFormErrors","showAuthError","t","locationAdapter","cropsAdapter",
    app.slice(start,end) + "\nreturn wireGovRegister;");
  const locationAdapter = {isReady:()=>false,hasFailed:()=>true};
  const cropsAdapter = {isReady:()=>true,hasFailed:()=>false};
  // The form deliberately has no input values, and no Firebase references
  // are supplied. A missing data guard would throw before our assertion.
  setup(document,()=>{},()=>{},(_form,message)=>errors.push(message),key=>key,locationAdapter,cropsAdapter)();
  await submission({preventDefault(){prevented++;}});
  assert.equal(prevented,1);
  assert.deepEqual(errors,["reference_load_failed"]);
});

test("location: duplicate codes and ambiguous reference keys fail closed and retry", async () => {
  const adapter = await loadModule("location");
  const original = globalThis.fetch;
  const valid = fixture("locations");
  const badDistrict = structuredClone(valid);
  badDistrict.development_sample.state.districts.push(
    {...badDistrict.development_sample.state.districts[0], name_en: "Conflicting district"}
  );
  const badBlock = structuredClone(valid);
  const firstBlock = badBlock.development_sample.state.districts[0].blocks[0];
  badBlock.development_sample.state.districts[1].blocks.push(
    {...firstBlock, name_en: "Conflicting block"}
  );
  const repeatBlock = structuredClone(valid);
  const blocks = repeatBlock.development_sample.state.districts[0].blocks;
  blocks.push({...blocks[0], name_en: "Repeated block"});
  const paddedCode = structuredClone(valid);
  paddedCode.development_sample.state.districts[0].code += " ";
  const inputs = [badDistrict, badBlock, repeatBlock, paddedCode, valid];
  let calls = 0;
  globalThis.fetch = async () => response(inputs[calls++]);
  try {
    for (let i = 0; i < 4; i++) {
      await assert.rejects(adapter.ready(), /Invalid reference data/);
      assert.equal(adapter.hasFailed(), true);
      assert.equal(adapter.isReady(), false);
      assert.deepEqual(adapter.getStates(), []);
    }
    await adapter.ready();
    assert.equal(adapter.isReady(), true);
    assert.equal(calls, 5);
    assert.equal(adapter.getDistricts("9").length, valid.development_sample.state.districts.length);
  } finally { globalThis.fetch = original; }
});

test("location: legacy singleton district shape remains supported", async () => {
  const adapter = await loadModule("location");
  const original = globalThis.fetch;
  const data = fixture("locations");
  const state = data.development_sample.state;
  state.district = state.districts[0];
  delete state.districts;
  globalThis.fetch = async () => response(data);
  try {
    await adapter.ready();
    assert.deepEqual(adapter.getDistricts(state.code).map(x => x.code), [state.district.code]);
    assert.equal(adapter.getBlocks(state.district.code).length, state.district.blocks.length);
  } finally { globalThis.fetch = original; }
});

test("crops: malformed category translations fail safely; missing own label uses English", async () => {
  const adapter = await loadModule("crops");
  const original = globalThis.fetch;
  const valid = {crops: [
    {id: "test", name_en: "Example crop", name_hi: "उदाहरण", category: "constructor"},
    {id: "second", name_en: "Second crop", name_hi: "दूसरा", category: "Unknown category"}
  ], category_translations: {}};
  const malformed = {...valid, category_translations: {"constructor": {label:"invalid"}}};
  const padded = {...valid, crops: [{...valid.crops[0], id:" test "}, valid.crops[1]]};
  const inputs = [malformed,padded,valid];
  let calls = 0;
  globalThis.fetch = async () => response(inputs[calls++]);
  try {
    for (let i = 0; i < 2; i++) {
      await assert.rejects(adapter.ready(), /Invalid reference data/);
      assert.equal(adapter.isReady(), false);
      assert.deepEqual(adapter.getCrops(), []);
    }
    await adapter.ready();
    assert.deepEqual(adapter.getCropsByCategory().map(x => x.categoryHi), ["constructor", "Unknown category"]);
    assert.equal(calls, 3);
  } finally { globalThis.fetch = original; }
});

test("location: a resolved ready snapshot cannot invalidate approved selection keys", async () => {
  const adapter = await loadModule("location");
  const original = globalThis.fetch;
  globalThis.fetch = async () => response(fixture("locations"));
  try {
    const snapshot = await adapter.ready();
    const state = snapshot.development_sample.state;
    const district = state.districts[0];
    const block = district.blocks[0];
    const key = district.code, blockCode = block.code;
    assert.throws(() => { district.code = "conflicting"; }, TypeError);
    assert.throws(() => { district.blocks.push({code:"invented",name_en:"Unverified"}); }, TypeError);
    assert.throws(() => { state.districts.length=0; }, TypeError);
    assert.equal(adapter.getDistricts(state.code)[0].code, key);
    assert.equal(adapter.getBlocks(key)[0].code, blockCode);
    const rendered = adapter.getDistricts(state.code);
    rendered[0].code = "display-only";
    assert.equal(adapter.getDistricts(state.code)[0].code, key);
    assert.equal(await adapter.ready(), snapshot);
  } finally { globalThis.fetch = original; }
});

test("crops: a resolved ready snapshot cannot mutate validated crop keys or translations", async () => {
  const adapter = await loadModule("crops");
  const original = globalThis.fetch;
  globalThis.fetch = async () => response(fixture("crops"));
  try {
    const snapshot = await adapter.ready();
    const key = snapshot.crops[0].id;
    const group = adapter.getCropsByCategory()[0];
    assert.throws(() => { snapshot.crops[0].id="unvalidated"; }, TypeError);
    assert.throws(() => { snapshot.crops.push(null); }, TypeError);
    assert.throws(() => { snapshot.category_translations[group.category]="unvalidated"; }, TypeError);
    assert.equal(adapter.getCrops()[0].code,key);
    assert.equal(adapter.getCropsByCategory()[0].categoryHi,group.categoryHi);
    group.crops[0].code="display-only";
    assert.equal(adapter.getCropsByCategory()[0].crops[0].code,key);
    assert.equal(await adapter.ready(),snapshot);
  } finally { globalThis.fetch = original; }
});

for (const [kind, name] of [["crops","crops"],["location","locations"]]) {
  test(kind + ": network/body deadline restores retry and late response cannot replace ready data", async () => {
    const a = await loadModule(kind);
    const originalFetch = globalThis.fetch, originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
    let serial = 0, attempts = 0, resolveOld;
    const timers = new Map(), requests = [];
    globalThis.setTimeout = (fn, ms) => { assert.equal(ms, 10000); timers.set(++serial, fn); return serial; };
    globalThis.clearTimeout = id => timers.delete(id);
    globalThis.fetch = async (_url, opts) => {
      attempts++;
      requests.push(opts?.signal);
      if (attempts === 1) return new Promise(resolve => { resolveOld = resolve; });
      return response(fixture(name));
    };
    try {
      const old = a.ready();
      const rejected = assert.rejects(old, /timed out/i);
      await Promise.resolve(); await Promise.resolve();
      assert.strictEqual(a.ready(), old);
      assert.equal(timers.size, 1, "one bounded timeout must cover the coalesced read");
      [...timers.values()][0]();
      await rejected;
      assert.equal(requests[0].aborted, true);
      assert.equal(a.isReady(), false);
      assert.equal(a.hasFailed(), true);
      const newSnapshot = await a.ready();
      assert.equal(attempts, 2);
      assert.equal(timers.size, 0);
      assert.equal(a.hasFailed(), false);
      resolveOld(response(kind==="crops" ? {crops:[]} : {}));
      await Promise.resolve();await Promise.resolve();await Promise.resolve();
      assert.strictEqual(await a.ready(),newSnapshot);
      assert.equal(a.isReady(), true);
      // The timeout must also bound a response whose json() hangs.
      const bodyAdapter=await loadModule(kind);
      let finishBody;globalThis.fetch=async(_url,opts)=>{requests.push(opts.signal);return {ok:true,json:()=>new Promise(resolve=>{finishBody=resolve})}};
      const bodyPending=bodyAdapter.ready();
      const bodyRejected=assert.rejects(bodyPending,/timed out/i);
      for(let i=0;i<6;i++)await Promise.resolve();
      assert.equal(typeof finishBody,"function");
      [...timers.values()][0]();
      await bodyRejected;assert.equal(requests.at(-1).aborted,true);
      finishBody(fixture(name));
      await Promise.resolve();await Promise.resolve();
      assert.equal(bodyAdapter.isReady(),false);
      assert.equal(timers.size,0);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.setTimeout = originalSet;
      globalThis.clearTimeout = originalClear;
    }
  });
}
