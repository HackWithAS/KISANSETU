/**
 * Verify local Firebase packaging paths without running server code or
 * reading credentials. The optional directory must be a clean npm ci copy
 * of the Functions package, not a deployment.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJSON = file => JSON.parse(fs.readFileSync(file, "utf8"));

function exactPath(base, relative) {
  assert.equal(typeof relative, "string", "Expected a configured relative path");
  const pieces = relative.split("/");
  assert(pieces.every(piece => piece && piece !== "." && piece !== ".."),
    `Invalid relative path: ${relative}`);
  let current = base;
  for (const piece of pieces) {
    assert(fs.readdirSync(current).includes(piece),
      `Missing or incorrectly cased path: ${relative}`);
    current = path.join(current, piece);
  }
  return current;
}

function syntaxCheck(file) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  assert.equal(result.status, 0, `Syntax check failed: ${path.basename(file)}\n${result.stderr}`);
}

function dependencyVersions(directory, manifest, lock) {
  for (const name of Object.keys(manifest.dependencies)) {
    const expected = lock.packages["node_modules/" + name];
    assert(expected?.version, `No locked version for ${name}`);
    const actual = readJSON(exactPath(directory, "node_modules/" + name + "/package.json"));
    assert.equal(actual.version, expected.version, `Installed version mismatch for ${name}`);
  }
  const require = createRequire(path.join(directory, "package.json"));
  // Resolution checks only, no execution or Firebase initialization.
  for (const name of ["firebase-functions/v2/https", "firebase-admin/app",
    "firebase-admin/auth", "firebase-admin/firestore"]) {
    assert(require.resolve(name), `Dependency subpath not resolvable: ${name}`);
  }
}

function check() {
  const config = readJSON(path.join(root, "firebase.json"));
  assert.equal(config.firestore.rules, "Firestore.rules");
  assert.equal(config.firestore.indexes, "firestore.indexes.json");
  assert(fs.statSync(exactPath(root,config.firestore.rules)).isFile());
  readJSON(exactPath(root, config.firestore.indexes));
  const functionDir = exactPath(root, config.functions.source);
  const manifest = readJSON(exactPath(functionDir,"package.json"));
  assert.equal(manifest.engines.node,"22");
  assert.equal(manifest.private,true);
  const entry = exactPath(functionDir, manifest.main);
  assert(fs.statSync(entry).isFile(), "Functions entry must be a file");
  const lock = readJSON(exactPath(functionDir,"package-lock.json"));
  assert(lock.lockfileVersion >= 2, "Expected a package-lock with packages metadata");
  assert.deepEqual(lock.packages[""].dependencies, manifest.dependencies);
  assert.deepEqual(lock.packages[""].engines, manifest.engines);
  assert.equal(lock.packages[""].name, manifest.name);

  for (const file of ["app.js", "data/cropsAdapter.js", "data/locationAdapter.js"]) {
    syntaxCheck(exactPath(root, file));
  }
  // The bootstrap script would create an account if run. Parse only.
  syntaxCheck(exactPath(root, "Bootstrapgovaccount.js"));
  syntaxCheck(entry);

  if (process.argv[2] === "--clean-functions-dir") {
    assert(process.argv.length === 4, "Supply a clean Functions directory");
    const clean = path.resolve(process.argv[3]);
    for (const name of ["package.json","package-lock.json",manifest.main]) {
      assert(fs.readFileSync(exactPath(clean,name)).equals(fs.readFileSync(exactPath(functionDir,name))),
        `Clean install changed or omitted ${name}`);
    }
    dependencyVersions(clean, manifest, lock);
    console.log("PASS: clean npm dependency versions, required subpaths, exact entry/lock bytes.");
  } else {
    assert.equal(process.argv.length, 2, "Unknown arguments");
  }

  console.log(`PASS: exact rules/indexes and Functions entry, lockfile metadata, JS syntax (Node ${process.version}; runtime target Node 22).`);
}

try {
  check();
} catch (error) {
  console.error("Local preflight failed:", error.message);
  process.exitCode = 1;
}
