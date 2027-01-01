/* Crop adapter over data/crops.json — keeps the UI decoupled from the
   master list's on-disk shape (id/name_en/name_hi/category), same
   pattern as locationAdapter.js. */

let raw = null;
let loadPromise = null;
let failed = false;

function validData(json) {
  const rows = json && json.crops;
  if (!Array.isArray(rows) || !rows.length) return false;
  const translations = json.category_translations;
  if (translations != null &&
      (typeof translations !== "object" || Array.isArray(translations) ||
       Object.values(translations).some((value) => typeof value !== "string" || !value.trim()))) {
    return false;
  }
  const ids = new Set();
  return rows.every((c) => {
    if (!c || typeof c.id !== "string" || !c.id.length || c.id !== c.id.trim() ||
        typeof c.name_en !== "string" || !c.name_en.trim() ||
        typeof c.name_hi !== "string" || !c.name_hi.trim() ||
        (c.category != null && typeof c.category !== "string") ||
        ids.has(c.id)) return false;
    ids.add(c.id);
    return true;
  });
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
    .then(() => fetch("./data/crops.json", {signal: controller.signal}))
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

/** Flat list shaped { code, name, nameHi, category }, in crops.json's own order. */
export function getCrops() {
  if (!raw || !Array.isArray(raw.crops)) return [];
  return raw.crops.map((c) => ({ code: c.id, name: c.name_en, nameHi: c.name_hi, category: c.category || null }));
}

/** Same crops grouped by category, in first-seen category order — for a
 *  friendlier multi-select than one flat 45-item list. categoryHi comes
 *  from crops.json's own category_translations map (falls back to the
 *  English name if a category has no translation yet), so callers never
 *  need a second, hard-coded category list to show Hindi labels. */
export function getCropsByCategory() {
  const translations = (raw && raw.category_translations) || {};
  const groups = [];
  const index = new Map();
  for (const crop of getCrops()) {
    const key = crop.category || "";
    if (!index.has(key)) {
      index.set(key, groups.length);
      const label = Object.prototype.hasOwnProperty.call(translations, key) ? translations[key] : key;
      groups.push({ category: key, categoryHi: label, crops: [] });
    }
    groups[index.get(key)].crops.push(crop);
  }
  return groups;
}
