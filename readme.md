# Kisan Setu

Firebase-backed procurement-center queue application for farmers, procurement centers, and Government operators.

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

## Local run

Serve a disposable, source-only checkout over HTTP/HTTPS rather than opening
`index.html` directly. Do not expose the repository root on a network with
its bundled dependencies and project files. For local development, bind to
the loopback interface and close the server afterward:

```bash
python3 -m http.server 5500 --bind 127.0.0.1
```

The frontend defaults to the Functions base URL for this Firebase project. Set `window.KS_FUNCTIONS_BASE_URL` before loading `app.js` when a different deployed endpoint is required.

## Install and deploy Functions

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

## Deploy Firestore rules and indexes

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

## Government bootstrap

Run `Bootstrapgovaccount.js` from a trusted machine with Application Default Credentials configured. The script creates a Government Auth user and a matching `users/{uid}` document. Passwords are never stored in Firestore.

## App Check

Set `window.KS_APP_CHECK_SITE_KEY` to a real reCAPTCHA v3 site key only after registering the web app in Firebase App Check. Verify the client/Functions flow first, then enable enforcement in Firebase Console and set `APP_CHECK_ENFORCE=true` for Functions.

## Data status

`data/locations.json` is a development reference sample, not a full India dataset. Do not treat it as production location coverage until it is replaced by verified LGD-derived data.
