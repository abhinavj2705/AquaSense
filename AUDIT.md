# AquaSense audit — current state (2026-12-17)

Read this section first. Everything below it is the history of earlier passes,
and some of it is out of date.

## Verified

| Check | Result |
|---|---|
| Typecheck, build | exit 0 |
| Tests | root 2/2, backend 191/191, frontend 39/39 |
| Tank and blockage scenario | run in the demo: critical suspected blockage raised, shown on dashboard, 2D, 3D and alert page |
| Layout with 2D/3D map | no sideways overflow at 375 and 768 px in the browser pane |
| Smoke check (demo) | passed |
| `npm audit`, backend and frontend | 0 vulnerabilities |
| Demo in a browser | new account as Field Worker lands on its page; all five roles raised a ticket |
| Firestore | answers with the service account; an outsider with the web key is refused (403) |
| Secrets | no key or `.env` file is tracked by Git |

## Blocking real (Firebase) mode

| Problem | Effect | Fix |
|---|---|---|
| Google sign-in is not enabled | Nobody can sign in | Firebase console > Authentication > Get started > Google > Enable |
| Indexes are not deployed | Alerts, readings and dashboard data fail (26 of 34 query shapes) | `npx firebase-tools deploy --only firestore` from `backend` |
| R2 is not configured | Attaching photos is refused | Set the four `R2_*` values |
| Database is empty | Tickets have no area to choose | A Super Admin creates a zone first |

`npm run check:firebase` reports the first two.

## Security

| Severity | Item | Status |
|---|---|---|
| High | A service account private key (ID starting `029a1e24`) was pasted into a chat | A new key is in use. **Delete the old one in Google Cloud**; not verified here |
| High | Tests read `backend/.env`, so real credentials could reach test code | Fixed: tests no longer load it |
| Medium | The key file sits in Downloads | Move it somewhere private and update `backend/.env` |
| Open | Any Admin can approve any pending account | Decide before real use |
| Open | Demo mode has no authentication by design | Listens on this computer only; never deploy it |

## Missing

- Error screen for a crashed page: a rendering bug would show a blank page.
- Verified GIS data: the 3D view has no real coordinates, depths, diameters or distances.
- Real tank and downstream sensors; values come only from the simulator.
- Workers and residents have no map or tank view, by design.
- Deployment setup, CI and graceful server shutdown.
- Contact details on the Terms and Privacy pages are placeholders.
- Device heartbeat, so no true online/offline status.
- Pagination: lists stop at 100 or 500 records.
- Editing or deleting zones and sensors.
- Virus scanning; location data is removed from JPEG only.
- Not tried: real Google sign-in, R2, a phone, real sensors.

---

# AquaSense connectivity audit — 2026-12-17

Branch `master`, on top of commit `59bf15c`. Baseline before any edit: typecheck
and build passed; tests 2/2, 181/181, 32/32. The tree already held the
uncommitted dashboard work (zone filter, charts, sign-in records); it was kept.
Nothing was committed, pushed or deployed, and no Firebase or Cloudflare
resource was touched.

## A. Overall health

The application works end to end **in the local demo** (real Express routes,
rules and detection over an in-memory database). Four defects were found and
fixed. It is **not verified against real Firebase or Cloudflare**: no
credentials, no Java for the Firestore emulator, and no hardware.

## B. Architecture and connectivity

```
Browser (React, hash routes)
  └─ /api  (Vite proxy in development; VITE_API_BASE_URL otherwise)
       └─ Express: rate limit → token check → account status → role/zone check
            ├─ Firestore via Admin SDK        (demo: in memory)
            ├─ Cloudflare R2, private bucket  (demo: in memory; unset: uploads refused)
            └─ Firebase Auth ID-token check   (demo: demo tokens)
Sensor / simulator ─ POST /api/sensors/readings ─ detection ─ event ─ alert
```

## C. API connectivity matrix

"Probed" means a request was executed and its status checked. Persistence is
Firestore in the code and in memory in every run here.

| Frontend feature | Endpoint | Data | Result |
|---|---|---|---|
| Status indicator | `GET /health`, `/health/ready` | none | Works; `ready` is 503 without Firestore |
| Sign-in, account state | `GET /me` | `users`, `signInEvents` | Works with test tokens |
| Users, approval, roles | `GET /users`, `PATCH /users/:uid/access` | `users`, `auditLogs` | Works |
| Audit log, sign-ins | `GET /audit`, `/sign-ins` | read | Works, Super Admin only |
| Zones | `GET`/`POST /zones` | `pipelineZones` | Works |
| Sensors | `GET`/`POST /sensors` | `sensors` | Works; duplicate device refused |
| Simulator, devices | `POST /sensors/readings` | `readings`, state, events, alerts | Works; duplicates not stored twice |
| History, analytics | `GET /readings`, `/detection-events` | read | Works |
| Alerts | `GET /alerts`, `PATCH …/acknowledge`, `…/resolve` | `alerts` | Works |
| Complaints | `GET`/`POST /complaints`, `PATCH /complaints/:id` | `complaints` | Works |
| Area and worker lists | `GET /areas`, `/workers` | read | Works |
| Attachments | `POST`/`GET /complaints/:id/files` | R2 + `complaints` | Works with in-memory storage |
| Demo access | `GET /demo/personas`, `POST /demo/session` | demo server only | Works |

Role checks on the eleven read endpoints, by HTTP status:

| Caller | Allowed |
|---|---|
| Super Admin | all |
| Admin | all except audit, sign-ins |
| Region Officer | all except users, audit, sign-ins |
| Worker, Citizen | areas, complaints only |
| Pending account | none (403) |
| No token | none (401) |

Also refused as expected: other-zone reads and actions, self-approval, an Admin
creating or editing Admin/Super Admin accounts, Admin or Citizen creating zones,
a wrong device key, a device key reading alerts, foreign CORS origin.

## D. Five-role functionality

| Role | Works (exercised) | Partial or missing |
|---|---|---|
| Super Admin | Dashboard, zone filter, zone and sensor creation, simulator, alerts, analytics, search, user approval, audit, sign-ins, preview | Notifications are derived from records, not stored |
| Admin | Own-region dashboard, approvals, complaint assignment and verification | Sensor registration and simulator tested by API and tests, not clicked |
| Region Officer | Own-region dashboard and navigation, refusal of admin pages | Alert handling and assignment rest on tests; not clicked as this role |
| Worker | Accept, start, repair photo, notes, complete, history | — |
| Citizen | Complaint, photo, tracking, download, status without staff details | Advisories and nearby offices: not implemented |

UI actions were driven by script in the browser pane, not by hand.
Dashboard Preview was verified on 2026-12-16 and its code has not changed since.

## E. Database and integrations

| Integration | Configuration | Verified | Needed |
|---|---|---|---|
| Firestore (Admin SDK) | Not configured | No. Writes passed a strict local check (no `undefined`, no read after write in a transaction); declared indexes compared with queries by reading | `GOOGLE_APPLICATION_CREDENTIALS` or `FIREBASE_SERVICE_ACCOUNT`; deploy `firestore.indexes.json` |
| Firebase Auth (Google) | Not configured | No. Code checks signature, revocation, Google provider and verified email | Four `VITE_FIREBASE_*` values plus Admin credentials |
| Cloudflare R2 | Not configured | No live call. Server signs requests; keys are server-generated; downloads need authorization | `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |
| Sensors | No hardware | Simulator uses the same ingestion route as a device | `DEVICE_API_KEY`, a device |

Data in the demo is in memory and lost on restart. Seeded: two zones, two
simulated sensors, seven demo accounts. No readings or alerts are seeded.

## F. Issues found

| # | Severity | Problem | Cause | Reproduction | Expected / actual |
|---|---|---|---|---|---|
| 1 | High | Signed-in users are cut off within minutes outside the demo | Read limit of 100 per 15 min per IP; one Super Admin dashboard load made 34 requests in development (about 17 per refresh), every minute | Request `/api/zones` 101 times with default settings | Dashboard keeps working / `429 RATE_LIMITED` |
| 2 | High | Following the docs and copying `backend/.env.example` stops the server | Blank values such as `DEVICE_API_KEY=` failed validation | Validate the parsed example file | Server starts / exits with seven errors |
| 3 | Medium | An expired or revoked session leaves the app open with errors and no way back but Sign out | 401 was only handled on first load | Replace the token, open another page | Sign-in page / "Sign in to continue" inside the app |
| 4 | Low | Admins see Approve and Reject on rejected accounts, which the server always refuses | UI did not mirror the rule | As Admin, open Users | No button / 403 on click |

## G. Corrections

| # | Fix | Files | Regression check |
|---|---|---|---|
| 1 | Default read limit 1500; write limit unchanged at 30; docs updated | `backend/src/config/env.ts`, `backend/.env.example`, `README.md`, `DEMO.md`, `frontend/.env.example` | `env.test.ts` |
| 2 | Blank optional credentials count as unset; blank limits still stop startup; placeholder project id removed | `backend/src/config/env.ts`, `backend/.env.example` | `env.test.ts`; built server started with a copy of the example |
| 3 | A 401 on a request that sent a token clears the session and opens Sign In | `shared/api/client.ts`, `shared/api/index.ts`, `features/auth/session.ts`, `AuthGate.tsx`, `app/Sidebar.tsx` | `frontend/test/session.test.ts`; browser |
| 4 | Card shows why, with no buttons | `features/users/Users.tsx` | Browser |

Raising the limit allows more requests per address. If the API is exposed
publicly, set `TRUST_PROXY` correctly and revisit the value.

## H. Verification results

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — root 2/2, backend 182/182, frontend 33/33 |
| `npm run build` | exit 0 |
| `npm run smoke` | `SMOKE CHECK PASSED` |
| `npm audit` (backend, frontend) | 0 vulnerabilities |
| Built server without credentials | health 200; ready 503; `/me` 503 `AUTH_UNAVAILABLE` |
| Built server, `NODE_ENV=production`, no config | refuses to start |
| Layout | Users, complaints, citizen, worker and Super Admin pages at 375/390/768/1280, both themes: no overflow or load errors once settled. Overflow seen only while a frame was still resizing |
| Lint | no lint script exists |
| `npm --prefix backend run test:emulator` | **not run** (no Java) |
| `npm run setup` on a clean clone | **not run** |

## I. Remaining blockers and gaps

- Real Google sign-in, Firestore, R2: need credentials and your approval.
- Online/offline monitoring: needs a device heartbeat interval, a per-sensor
  timeout, a scheduled check and per-device keys. "Registration" is not
  connectivity.
- Lists stop at 100 (500 for users and complaints); counts past that are lower
  bounds.
- No editing or deleting of zones or sensors.
- Alert acknowledge and resolve are not audit-logged.
- Attachments are not virus scanned or stripped of location metadata. A failed
  database write after an upload would leave an unused object in storage (read in
  code, not reproduced).
- Any Admin can see and approve any pending account.
- Not tried on a physical phone.

## J. Changed files

This audit:

- Modified: `README.md`, `DEMO.md`, `backend/.env.example`,
  `backend/src/config/env.ts`, `backend/test/env.test.ts`,
  `frontend/.env.example`, `frontend/src/app/Sidebar.tsx`,
  `frontend/src/features/auth/AuthGate.tsx`,
  `frontend/src/features/auth/session.ts`,
  `frontend/src/features/users/Users.tsx`,
  `frontend/src/shared/api/client.ts`, `frontend/src/shared/api/index.ts`
- Created: `frontend/test/session.test.ts`, `AUDIT.md`
- Moved or deleted: none. `backend/.env` was briefly swapped for the example to
  test startup, then restored.

Also uncommitted from the previous round: `backend/package.json`, auth
`routes.ts`, `users.ts`, `verify.ts`, `demoServer.ts`, `signins.test.ts`,
dashboard `Dashboard.tsx`, `Overview.tsx`, `Sensors.tsx`, `Preview.tsx`,
`Legal.tsx`, `types.ts`, `ui.tsx`, `format.ts`, `styles.css`, `zone.ts`,
`zone.test.ts`.

## K. Final assessment

| Feature | Status |
|---|---|
| Sensor ingestion, detection, alert lifecycle | VERIFIED WORKING (in memory) |
| Role and zone authorization | VERIFIED WORKING (test tokens) |
| Complaint and repair workflow | VERIFIED WORKING (in memory) |
| User approval and role assignment | VERIFIED WORKING (in memory) |
| Dashboards, zone filter, search, themes | VERIFIED WORKING (demo) |
| Google sign-in | BLOCKED BY CONFIGURATION |
| Firestore persistence and indexes | BLOCKED BY CONFIGURATION |
| R2 file storage | BLOCKED BY CONFIGURATION |
| Notifications | PARTIALLY WORKING (derived, no read state) |
| Live sensor connectivity | NOT IMPLEMENTED |
| Advisories, nearby offices | NOT IMPLEMENTED |

## Second pass — live map, sign-in and landing redesign

| Severity | Loophole found | Status |
|---|---|---|
| High | A downloaded Firebase key (`*-firebase-adminsdk-*.json`) was not covered by `.gitignore` | Fixed |
| Medium | A network map bundled into the site would be readable by anyone | Avoided: served by `GET /api/network-map`, operations roles only |
| Medium | Acknowledging and resolving alerts left no audit record | Fixed |
| Low | JPEG photos kept GPS position and device details | Fixed for JPEG; PNG, WebP and PDF are unchanged |
| Low | The map drawing carries sample readings that look live | Covered on screen; other drawn symbols are labelled as not live |
| Low | Demo accounts were listed openly on the sign-in page | Collapsed under "Developer access"; only the in-memory server offers them |
| Open | Any Admin can approve any pending account | By design for now; decide before real use |
| Open | Audit entries for alerts are written after the change, so one can be lost if that write fails | Accepted |

Checks: typecheck and build exit 0; tests root 2/2, backend 184/184, frontend
34/34; smoke passed; `npm audit` 0; 72 page, width and theme combinations with no
overflow or load errors; the built server refuses the map without sign-in.
`npm run check:firebase` reports 5 items missing, so Firebase remains unverified.
