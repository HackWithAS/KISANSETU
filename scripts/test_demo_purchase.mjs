// Synthetic center-demo UI regression. No Firebase SDK, network or farmer records.
// Run: node --test scripts/test_demo_purchase.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
function extract(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, start);
  return source.slice(first, last);
}
const entry = [
  extract("const I18N = {", "/* ============================== state"),
  extract("function esc(s)", "function fmtINR"),
  extract("const MAX_QTY_QUINTAL", "const GRADES"),
  extract("function parsePositive2dp(", "function newBookingId"),
  extract("function demoPushNotif(", "function enterDemo"),
  extract("function demoCenterCapacity()", "/* ---- Government demo ---- */"),
  "this.wire = wireDemoCenter; this.render = demoCenterNotif; this.capacity = demoCenterCapacity; this.translate = t;",
].join("\n");

function fixture(lang = "en") {
  let focused, toast, paintCount = 0;
  const control = (value = "") => ({
    value, attrs: {}, listeners: {},
    addEventListener(type, callback) { this.listeners[type] = callback; },
    setAttribute(key, value) { this.attrs[key] = value; },
    removeAttribute(key) { delete this.attrs[key]; },
    focus() { focused = this; },
  });
  const fields = {
    "dp-crop": control("Synthetic crop"),
    "dp-weight": control("2"),
    "dp-rate": control("3"),
    "demo-add-purchase": control(),
  };
  const state = { centerPurchases: [], centerNotifs: [] };
  const ctx = {
    DEMO_STATE: state, store: { lang },
    document: {
      querySelectorAll() { return []; },
      getElementById: id => fields[id] || null,
    },
    emptyState() { return ""; },
    showToast(value) { toast = value; },
    paintScreen() { paintCount++; toast = undefined; },
  };
  vm.runInNewContext(entry, ctx);
  ctx.wire();
  const submit = (crop, weight, rate) => {
    fields["dp-crop"].value = crop;
    fields["dp-weight"].value = weight;
    fields["dp-rate"].value = rate;
    fields["demo-add-purchase"].listeners.click();
  };
  return { state, fields, submit, render: ctx.render, capacity: ctx.capacity,
    translate: ctx.translate, focused: () => focused, toast: () => toast, paints: () => paintCount };
}

for (const [weight, rate, field] of [
  ["", "100", "dp-weight"], ["-2", "100", "dp-weight"], ["0", "100", "dp-weight"],
  ["NaN", "100", "dp-weight"], ["Infinity", "100", "dp-weight"], ["1e2", "100", "dp-weight"],
  ["1.234", "100", "dp-weight"], ["5000.01", "100", "dp-weight"],
  ["5", "", "dp-rate"], ["5", "-1", "dp-rate"], ["5", "Infinity", "dp-rate"],
  ["5", "100000.01", "dp-rate"], ["5", "1.234", "dp-rate"],
]) {
  test(`demo rejects invalid weight ${weight} and rate ${rate} without repainting`, () => {
    const f = fixture();
    f.submit("Synthetic crop", weight, rate);
    assert.equal(f.state.centerPurchases.length, 0);
    assert.equal(f.state.centerNotifs.length, 0);
    assert.equal(f.paints(), 0);
    assert.equal(f.fields["dp-weight"].value, weight);
    assert.equal(f.fields["dp-rate"].value, rate);
    assert.equal(f.focused(), f.fields[field]);
    assert.equal(f.fields[field].attrs["aria-invalid"], "true");
    assert.equal(f.toast(), f.translate("err_invalid_input"));
  });
}

test("blank crop is not silently changed to wheat", () => {
  const f = fixture();
  f.submit("  ", "2", "3");
  assert.equal(f.state.centerPurchases.length, 0);
  assert.equal(f.fields["dp-crop"].attrs["aria-invalid"], "true");
  assert.equal(f.focused(), f.fields["dp-crop"]);
  assert.equal(f.toast(), f.translate("field_required"));
});

test("sub-paisa purchase is rejected with a localized message", () => {
  for (const lang of ["en", "hi"]) {
    const f = fixture(lang);
    f.submit("Synthetic crop", "0.01", "0.01");
    assert.equal(f.state.centerPurchases.length, 0);
    assert.equal(f.paints(), 0);
    assert.equal(f.toast(), f.translate("demo_err_amount_min"));
    assert.notEqual(f.toast(), "demo_err_amount_min");
  }
});

test("correcting an invalid value clears the error and saves exact paise with visible success", () => {
  const f = fixture();
  f.submit("Synthetic crop", "-2", "3");
  f.submit("  Synthetic crop  ", "1,11", "2.22");
  const result = f.state.centerPurchases[0];
  assert.equal(f.state.centerPurchases.length, 1);
  assert.equal(result.crop, "Synthetic crop");
  assert.equal(result.weight, 1.11);
  assert.equal(result.rate, 2.22);
  assert.equal(result.amount, 2.46);
  assert.equal(f.fields["dp-weight"].attrs["aria-invalid"], undefined);
  assert.equal(f.paints(), 1);
  assert.equal(f.toast(), f.translate("saved"));
});

test("notification text preserves literal special characters and is escaped once when rendered", () => {
  const f = fixture();
  const crop = "A&B <synthetic> $& {amount}";
  f.submit(crop, "2", "3");
  assert.equal(f.state.centerNotifs[0].text, "Purchase of A&B <synthetic> $& {amount} recorded for ₹6.");
  const html = f.render();
  assert.ok(html.includes("A&amp;B &lt;synthetic&gt; $&amp; {amount}"));
  assert.ok(!html.includes("&amp;amp;"));
  assert.ok(!html.includes("<synthetic>"));
});

test("existing maximum limits remain supported and rate requests a decimal keyboard", () => {
  const f = fixture();
  f.submit("Synthetic crop", "5000", "100000");
  assert.equal(f.state.centerPurchases[0].amount, 500000000);
  assert.ok(f.capacity().includes('id="dp-rate" inputmode="decimal"'));
});

test("half-paisa boundaries round up from the original two-decimal inputs", () => {
  const f = fixture();
  for (const [weight, rate, amount] of [
    ["1.02", "2202.75", 2246.81], ["1.03", "2202.50", 2268.58],
    ["1.05", "2201.30", 2311.37], ["0.05", "2.90", 0.15],
    ["0.01", "0.50", 0.01], ["4999.99", "99999.99", 499998950.00],
  ]) {
    const previousCount = f.state.centerPurchases.length;
    f.submit("Synthetic crop", weight, rate);
    assert.equal(f.state.centerPurchases.length, previousCount + 1);
    assert.equal(f.state.centerPurchases[0].amount, amount, weight + " × " + rate);
    assert.equal(f.state.centerNotifs[0].text, "Purchase of Synthetic crop recorded for ₹" + amount.toLocaleString("en-IN") + ".");
  }
});

test("demo product rounding agrees with integer paise across a realistic sample of half-paisa inputs", () => {
  const f = fixture();
  let checked = 0;
  for (let weightHundredths = 100; weightHundredths <= 199; weightHundredths++) {
    for (let ratePaise = 220000; ratePaise <= 220500; ratePaise += 25) {
      const exact = BigInt(weightHundredths) * BigInt(ratePaise);
      if (exact % 100n !== 50n) continue;
      const expected = Number((exact + 50n) / 100n) / 100;
      const weight = (weightHundredths / 100).toFixed(2);
      const rate = (ratePaise / 100).toFixed(2);
      f.submit("Synthetic crop", weight, rate);
      assert.equal(f.state.centerPurchases[0].amount, expected, weight + " × " + rate);
      checked++;
    }
  }
  assert.ok(checked > 200, "Expected realistic half-paisa sample");
});
