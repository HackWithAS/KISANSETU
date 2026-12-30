// Optional local Chromium regression for the actual synthetic demo helpers.
// No production config, application boot, Firebase imports, accounts or SDKs.
import assert from "node:assert/strict";
import { readFile, writeFile, copyFile, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
function extract(start, end) {
  const first = source.indexOf(start), last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, start);
  return source.slice(first, last);
}
const name = "A&B <synthetic> $&";
const fixture = {
  farmer: { name: "Fictional Farmer", mobile: "DEMO ONLY", village: "Example", block: "Example",
    district: "Example", state: "Example", landArea: "1", crops: ["Example crop"] },
  centers: [{ id: "TEST-C1", name, distanceKm: 1, counters: 1, capacity: 50, estWait: 10,
    acceptedCrops: ["Example crop"] }],
  purchases: [], centerQueueFarmers: [{ name, crop: "Example crop" }, { name: "Fictional second", crop: "Example crop" }],
  govCenters: [{ id: "TEST-C1", name, district: "Example", govStatus: "active", status: "open", counters: 1 }],
  govAlerts: [],
};
const script = [
  extract("const ICONS = {", "/* ============================== i18n"),
  extract("const I18N = {", "/* ============================== state"),
  extract("function showToast(", "function openModal"),
  extract("function paint(id", "/* Single reusable"),
  extract("function emptyState(", "/* ============================== farmer views"),
  extract("const MAX_QTY_QUINTAL", "const GRADES"),
  extract("function parsePositive2dp(", "function newBookingId"),
  "const DEMO_DATA = " + JSON.stringify(fixture) + ";",
  "const store = {lang:'en',theme:'light',screen:'login',demoActive:false};",
  extract("function freshDemoState()", "/* ============================== screen dispatcher"),
  extract("function paintScreen()", "function mount()"),
  "function screenHtml(){return store.demoActive ? demoShellHtml() : '<p>Demo closed</p>';}",
  "function wireScreen(){if(store.demoActive)wireDemoShell();}",
  "function langToggleHtml(){return '';}",
  "function setTheme(){throw new Error('Theme operation is not in this fixture');}",
  "window.startDemo=(role,lang)=>{store.lang=lang;document.documentElement.lang=lang;enterDemo(role);};",
  "window.demoText=t;",
].join("\n");

const temp = await mkdtemp(path.join(tmpdir(), "ks-demo-feedback-"));
let browser;
try {
  await copyFile(new URL("../style.css", import.meta.url), path.join(temp, "style.css"));
  await writeFile(path.join(temp, "demo.js"), script);
  await writeFile(path.join(temp, "index.html"), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Isolated synthetic demo</title><link rel="stylesheet" href="style.css"><div id="app"></div><script src="demo.js"></script></html>');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || "/usr/bin/chromium",
    headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const external = [], errors = [];
  await context.route(/^https?:/i, async route => { external.push(route.request().url()); await route.abort(); });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(String(error)));
  await page.goto(pathToFileURL(path.join(temp, "index.html")).href);
  const begin = (role,lang) => page.evaluate(([role,lang]) => window.startDemo(role,lang),[role,lang]);
  const translate = key => page.evaluate(key => window.demoText(key), key);
  async function tab(value) {
    await page.locator('[data-demo-tab="'+value+'"]:visible').first().click();
  }
  async function success(action) {
    const toast = page.locator("#toast-slot .toast");
    assert.equal(await toast.count(), 1, action + " should retain a success status after repaint");
    assert.equal(await toast.getAttribute("role"), "status", action);
    assert.equal(await toast.innerText(), await translate("saved"), action);
    assert.equal(await toast.isVisible(), true, action);
  }
  for (const lang of ["en", "hi"]) {
    await begin("farmer",lang);
    await page.locator('[data-demo-book="TEST-C1"]').click();
    await success("demo booking");
    await tab("notif");
    assert.ok((await page.locator("#main-content .history-item").first().innerText()).includes(name));
    await tab("token");
    await page.locator("#demo-cancel-token").click();
    await success("demo cancellation");
    await tab("notif");
    assert.equal(await page.locator("#main-content .history-item").count(),2);

    await begin("center",lang);
    await page.locator('[data-demo-serve="dq0"]').click();
    await success("demo served");
    await tab("notif");
    let message = await page.locator("#main-content .history-item").first().innerText();
    assert.equal(message, (await translate("demo_center_notif_served")).replace("{farmer}",()=>name));
    assert.ok(message.includes(name), "served notice keeps the complete literal synthetic name");
    await tab("queue");
    await page.locator('[data-demo-noshow="dq1"]').click();
    await success("demo no-show");
    await tab("notif");
    message = await page.locator("#main-content .history-item").first().innerText();
    assert.equal(message,(await translate("demo_center_notif_noshow")).replace("{farmer}",()=>"Fictional second"));
    assert.ok(message.includes("Fictional second"), "no-show notice names the correct synthetic queue entry");
    assert.equal(await page.locator("#main-content .history-item").count(),2);

    await tab("capacity");
    await page.locator("#dp-crop").fill("Example crop");
    await page.locator("#dp-weight").fill("1.02");
    await page.locator("#dp-rate").fill("2202.75");
    await page.locator("#demo-add-purchase").click();
    await success("demo local purchase");
    await tab("notif");
    assert.ok((await page.locator("#main-content .history-item").first().innerText()).includes("2,246.81"));

    await begin("gov",lang);
    await tab("centers");
    await page.locator('[data-demo-gov-toggle="TEST-C1"]').click();
    await success("demo deactivation");
    assert.equal(await page.locator('[data-demo-gov-toggle="TEST-C1"]').innerText(),await translate("demo_activate"));
    await page.locator('[data-demo-gov-toggle="TEST-C1"]').click();
    await success("demo activation");
    assert.equal(await page.locator('[data-demo-gov-toggle="TEST-C1"]').innerText(),await translate("demo_deactivate"));
    console.log("PASS",lang,"seven demo actions retain visible success, literal notices and exact purchase amount");
  }
  assert.equal(external.length,0);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log("PASS no external requests or browser errors");
} finally {
  if(browser) await browser.close();
  await rm(temp,{recursive:true,force:true});
}
