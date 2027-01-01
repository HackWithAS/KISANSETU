/* Location adapter over data/locations.json.
   ------------------------------------------------------------------
   This is the ONLY module that knows locations.json's shape. Every other
   part of the app (signup, Google first-time profile, center
   registration) talks to getStates/getDistricts/getBlocks/getVillages
   below and never touches the raw JSON, so the real source — the LGD
   import locations.json points at — can replace this file's internals
   later (a Firestore collection, an API call) without changing any UI.

   locations.json is explicitly a SOURCE_REFERENCE_ONLY contract file: it
   ships clearly-labelled development samples (Uttar Pradesh district and
   block records) and empty village lists, not a full India dataset. This
   adapter surfaces exactly that and nothing more — it does not invent
   additional states, districts, blocks or villages. Villages are empty
   until verified records are imported (see integration_notes).
*/

let raw = null;
let loadPromise = null;
let failed = false;

function validData(json) {
  const state = json && json.development_sample && json.development_sample.state;
  const validRow = (row) => row && typeof row.code === "string" && row.code.length > 0 && row.code === row.code.trim() &&
    typeof row.name_en === "string" && row.name_en.trim() &&
    (row.name_local == null || typeof row.name_local === "string");
  if (!validRow(state)) return false;
  const districts = state.districts != null ? state.districts : (state.district ? [state.district] : []);
  if (!Array.isArray(districts)) return false;
  const districtCodes = new Set();
  const blockCodes = new Set();
  for (const district of districts) {
    // Codes are selection keys, so duplicate or whitespace-padded keys
    // must never make the reference list appear ready.
    if (!validRow(district) || districtCodes.has(district.code)) return false;
    districtCodes.add(district.code);
    if (district.blocks == null) continue;
    if (!Array.isArray(district.blocks)) return false;
    for (const block of district.blocks) {
      if (!validRow(block) || blockCodes.has(block.code)) return false;
      blockCodes.add(block.code);
    }
  }
  return true;
}

// ready() is coalesced and may expose the resolved reference snapshot.
// Freeze nested records too, so a caller cannot change validated selection
// keys while other screens are using them. Public getters return new rows.
function freezeReference(json) {
  const pending = [json];
  const seen = new WeakSet();
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    Object.freeze(value);
    for (const child of Object.values(value)) pending.push(child);
  }
  return json;
}

function load() {
  if (loadPromise) return loadPromise;
  failed = false;
  const controller = new AbortController();
  let timer;
  const request = Promise.resolve()
    .then(() => fetch("./data/locations.json", {signal: controller.signal}))
    .then((r) => {
      if (!r.ok) throw new Error("Reference data request failed");
      return r.json();
    });
  // Bound both response headers and body decoding. Only the race winner
  // may publish the validated snapshot even if a late request ignores abort.
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Reference data request timed out"));
      controller.abort();
    }, 10000);
  });
  loadPromise = Promise.race([request, deadline])
    .then((json) => {
      if (!validData(json)) throw new Error("Invalid reference data");
      raw = freezeReference(json);
      return raw;
    })
    .catch((err) => {
      raw = null;
      failed = true;
      loadPromise = null;
      throw err;
    })
    .finally(() => clearTimeout(timer));
  return loadPromise;
}

export function ready() { return load(); }
export function isReady() { return raw !== null; }
export function hasFailed() { return failed; }

function sampleState() { return raw && raw.development_sample ? raw.development_sample.state : null; }

// development_sample.state.districts is a list; older builds of this file
// shipped a single `district` object instead. Reading both keeps this
// adapter working whichever shape locations.json currently has.
function sampleDistricts() {
  const s = sampleState();
  if (!s) return [];
  if (Array.isArray(s.districts)) return s.districts;
  return s.district ? [s.district] : [];
}

export function getStates() {
  const s = sampleState();
  if (!s) return [];
  return [{ code: s.code, name: s.name_en, nameHi: s.name_local || s.name_en }];
}

export function getDistricts(stateCode) {
  const s = sampleState();
  if (!s || !stateCode || s.code !== stateCode) return [];
  return sampleDistricts().map((d) => ({ code: d.code, name: d.name_en, nameHi: d.name_local || d.name_en }));
}

export function getBlocks(districtCode) {
  if (!districtCode) return [];
  const d = sampleDistricts().find((x) => x.code === districtCode);
  if (!d) return [];
  return (d.blocks || []).map((b) => ({ code: b.code, name: b.name_en, nameHi: b.name_local || b.name_en }));
}

export function getVillages(blockCode) {
  // Intentionally always empty: locations.json ships no village records
  // yet (see its integration_notes — "Village options should remain
  // empty until verified village-level data is imported").
  return [];
}
