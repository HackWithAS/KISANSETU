# Kisan Setu

Firebase-backed procurement-center queue application for farmers, procurement centers, and Government operators. It is a software project with a synthetic demo and reference data sample; it is not an official Government service or a verified national procurement database.

## Project files

- `index.html`, `style.css`, `app.js` — frontend
- `firebase-config.js` — public Firebase Web SDK configuration
- `Firestore.rules` — Firestore authorization rules
- `firestore.indexes.json` — composite indexes
- `firebase.json` / `.firebaserc` — Firebase CLI configuration
- `functions/Index.js` — privileged server operations
- `functions/package.json` — Functions runtime/dependencies
- `Bootstrapgovaccount.js` — one-time Government account bootstrap
- `data/*` — crop and location reference data

## Roles

- Farmer: own profile, tokens, purchase history, notifications; can browse centers in their district.
- Center: own queue and center operations; cannot create purchases directly in Firestore.
- Government: all center management and Government-side center registration/activation.

There is no public Government signup and no public Center signup.

## Center identity

`centerId` is the business identifier. It is different from the Firebase Auth UID. The center account's `users/{authUid}.centerId` field is the authoritative link.

## Explore the synthetic demo

Choose **Try Demo** and select Farmer, Center or Government to explore the role-specific UI without an account. The demo uses fabricated records and does not persist purchases, tokens or Government registration into Firebase. You can exercise queue and purchase forms with fictional inputs, but do not use real farmer information in a preview.

## Local run

Serve a disposable, source-only checkout over HTTP/HTTPS rather than opening
`index.html` directly. Do not expose the repository root on a network with
its bundled dependencies and project files. For local development, bind to
the loopback interface and close the server afterward:

```bash
python3 -m http.server 5500 --bind 127.0.0.1
```

The frontend defaults to the Functions base URL for this Firebase project. A loopback server is **not** an isolated backend by itself. Do not sign in or perform real actions when checking local UI against the bundled configuration. For integration testing use a separately authorized test Firebase configuration, Functions endpoint (`window.KS_FUNCTIONS_BASE_URL` before `app.js`) and synthetic accounts. Prefer the regression tests below for offline review.

## Install and deploy Functions

The deploy command modifies the selected Firebase project. Confirm the intended staging target, approved authorization and separate test data before proceeding. Do not run deployment just to verify local code.

```bash
npm ci --prefix functions
firebase deploy --only functions
```

Functions target Node 22. The lockfile is authoritative; use `npm ci`
in a disposable checkout. The historic tracked `functions/node_modules`
tree is not removed by this path fix. Removing tracked dependencies needs a
separately reviewed migration, so do not run an install inside a checkout
whose tracked dependency tree you intend to preserve.

### Local preflight (no Firebase login, network, emulator or deployment)

Run with Node.js:

```bash
node scripts/check_local.mjs
```

This checks the actual case-sensitive Firestore rules/index paths, Functions
entry, package-lock consistency and JavaScript syntax without importing
Functions or running Government bootstrap. To verify a lockfile-based clean
dependency install without changing the repository:

```bash
tmp="$(mktemp -d)"
cp functions/package.json functions/package-lock.json functions/Index.js "$tmp/"
npm ci --prefix "$tmp" --ignore-scripts --no-audit --no-fund
node scripts/check_local.mjs --clean-functions-dir "$tmp"
```

The clean-install step downloads locked packages from the package registry
only. It does not deploy or contact Firebase. These are packaging checks,
not Firestore security-rule, emulator or end-to-end production tests.

## Synthetic frontend regression tests

Run from the repository root using Node's built-in test runner (no credentials,
Firebase SDK connection or external network required):

```bash
node --test scripts/test_reference_data.mjs scripts/test_demo_purchase.mjs scripts/test_local_purchase_lookup.mjs
```

| Test | What it checks |
| --- | --- |
| [Reference data](scripts/test_reference_data.mjs) | Network/malformed data rejection, concurrent retry and form recovery |
| [Demo purchase](scripts/test_demo_purchase.mjs) | Invalid amounts, explicit crop selection, localized validation, exact paise and success feedback |
| [Local purchase lookup](scripts/test_local_purchase_lookup.mjs) | Out-of-order mobile lookups, clearing stale linked farmer names, ignoring closed forms |

These exercise source logic with synthetic data and test fixtures. They do not
establish production security, browser behavior on a real device, payment,
actual procurement, or dataset coverage.

Optional isolated rendered demo feedback regression (requires local Playwright
and Chromium):
```sh
CHROMIUM_BIN=/path/to/chromium node scripts/test_demo_feedback_browser.mjs
```
The script extracts only demo and rendering helpers into a temporary synthetic
fixture, rather than booting the application or importing Firebase. It checks
English and Hindi action feedback, literal notification labels, exact sample
purchase amounts and that no external requests or page errors occur.

## Deploy Firestore rules and indexes

See [security model](Security.md) for the access boundary. Deploy only after
reviewing staging rules and index changes; passing the synthetic tests above
does not authorize changing a live Firestore project.

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

## Government bootstrap

Run `Bootstrapgovaccount.js` from a trusted machine with Application Default Credentials configured. The script creates a Government Auth user and a matching `users/{uid}` document. Passwords are never stored in Firestore.

## App Check

Set `window.KS_APP_CHECK_SITE_KEY` to a real reCAPTCHA v3 site key only after registering the web app in Firebase App Check. Verify the client/Functions flow first, then enable enforcement in Firebase Console and set `APP_CHECK_ENFORCE=true` for Functions.

## Data status

`data/locations.json` is a development reference sample, not a full India dataset. Do not treat it as production location coverage until it is replaced by verified LGD-derived data.

Optional location: invalid or out-of-range latitude/longitude, denied or unavailable geolocation, and synchronous location errors resolve to unavailable rather than inventing a center distance. Valid great-circle distance is rounded to one decimal, including antimeridian and opposite-side points. Run `node scripts/test_optional_location.mjs` for mocked responses; no real user location is requested.

Queue previews accept only integer counters in the configured 1–8 range and integer queue counts 0–50; malformed, duplicate, inconsistent or missing queue metadata displays an unavailable estimate or position rather than a fabricated wait. A valid legacy count without a published UID list may still estimate wait, but cannot provide position. Estimates remain approximate and do not verify actual center service. Run `node scripts/test_queue_estimates.mjs`.
