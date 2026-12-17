# AquaSense

Water leak detection and municipal water-management prototype: sensor
monitoring, suspected-leak alerts, citizen complaints and field-work tracking for
five kinds of user.

> Prototype built for a hackathon. Not an official government service and not
> production-ready. Alerts are **suspected** leaks, never confirmed ones.

## Problem and approach

Leaks in a distribution network are often noticed late, and reports from
residents are hard to follow up. AquaSense compares each sensor's flow and
pressure with its zone's limits and its own recent baseline, raises an alert
after three abnormal readings in a row, and tracks a citizen's complaint from
report to verified repair.

No physical sensors are connected. A built-in simulator sends readings through
the same API a device would use.

## Features

- Public landing page, sign-in and create-account pages, draft legal pages.
- Private complaint and repair attachments, with a Cloudflare R2 backend.
- Zones, sensors, reading ingestion with duplicate protection.
- Threshold-and-baseline leak detection with an alert lifecycle
  (active, acknowledged, resolved). This is a rule-based heuristic, not AI.
- Charts, history and an **estimated** water-loss figure.
- Google sign-in groundwork with account approval, five roles and region limits.
- Complaints: report, assign, accept, start, complete, verify.
- Audit log of account and access changes.
- Responsive layout for phones and desktops.

## Roles

A **region** is the set of zones assigned to a user.

| Role | Responsibilities | Scope |
|---|---|---|
| Super Admin | All administration, Admin accounts, zones, audit log | Everything |
| Admin | Approve accounts, assign Officers and Workers, register sensors, handle alerts and complaints | Own region |
| Region Officer | Monitor, acknowledge and resolve alerts, assign work, verify repairs | Own region |
| Worker | Accept, start and complete assigned work with repair notes | Own assignments |
| Citizen | Report water issues and follow them | Own complaints |

## Technology stack

| Area | Used |
|---|---|
| Frontend | React 19, TypeScript 7, Vite 8. Hash routing; no router or state library |
| Styling | Plain CSS with design tokens (`frontend/src/styles.css`), light and slate dark themes; no Tailwind or UI kit |
| Font | Inter, self-hosted through `@fontsource-variable/inter` |
| Charts | Hand-written SVG and CSS; no chart library |
| Backend | Node.js, Express 5, TypeScript 7 |
| File storage | Cloudflare R2 S3-compatible API, requests signed with `aws4fetch` |
| Validation and security | Zod, Helmet, CORS, express-rate-limit |
| Database | Cloud Firestore through `firebase-admin` |
| Authentication | Firebase Authentication (Google); `firebase` web SDK, ID tokens verified by the Admin SDK |
| Authorization | Server-side role and region checks in the API |
| Testing | Node's built-in `node:test`, run with `tsx` for the backend |
| Tooling | npm, TypeScript compiler, `tsx`, Vite |

There are no other external services, maps or AI integrations.

## Pages and sign-in flow

| Address | Page |
|---|---|
| `#/` | Landing page, the first screen for everyone |
| `#/signin`, `#/register` | Sign In and Create Account |
| `#/terms`, `#/privacy` | Terms of Service and Privacy Policy |
| Anything else | The application, behind the sign-in check |

Both account pages use the same Google sign-in: a first sign-in creates a
`PENDING` account, an administrator approves it, and the person lands on their
role's dashboard. In the local demonstration, Google is switched off. **Sign In**
offers ready-made identities and **Create Account** makes a new pending one from a
name. That is simulated, exists only in `backend/test/support/demoServer.ts`, and
the real server has no such route.

The legal texts are **drafts that have had no legal review**. Review them and fill
in the contact placeholders before any public launch.

## Architecture

```
Browser (React) ──/api, Bearer ID token──▶ Express API ──▶ Firestore
Device          ──/api/sensors/readings, X-Device-Key──▶      (or in-memory in demo mode)

request → rate limit → authenticate → account approved → role → region → service
reading → validate → detect (one transaction) → reading, event, alert
```

The browser never reads Firestore directly; `backend/firestore.rules` denies all
client access.

## Folder structure

```
backend/
  src/
    config/ lib/ middleware/ types/ utils/
    modules/     alerts auth complaints detection-events files health readings sensors zones
  test/          unit and API tests; support/ holds the demo server and fakes
  firestore.indexes.json  firestore.rules  firebase.json
frontend/
  src/
    app/         App and Layout
    features/    alerts analytics auth complaints dashboard network preview public simulator users
    shared/      api/ components/ lib/
  test/
scripts/         dev launcher, smoke check
DEMO.md          presentation script
```

## Prerequisites and installation

Node.js 22.18 or newer (developed on 26.1.0) and npm.

```powershell
npm run setup
```

## Interface

Colours and spacing follow the project's HTML design reference. Both themes are
variable sets at the top of `styles.css`; the choice is kept in the browser.

- Shell: `app/Layout`, `Sidebar` (a drawer below 1024 px), `Search`,
  `Notifications`, `ThemeToggle`.
- Shared pieces: `StatCard`, `Card`, `Table`, `Badge`, `Breakdown`,
  `ActivityFeed`, `EmptyState`, `Async`, and the charts.
- Sidebar groups: Command Centre, City Infrastructure, Water Intelligence,
  Field Operations, Administration. The reference's Conservation and Impact
  section is not built because there is no savings or distribution data.
- Notifications and search are built from records the role can already read;
  there is no notification service.
- **Dashboard preview** (Super Admin) shows each role's layout without data and
  without changing anyone's access.

## Sign-in records, zone filter and sensor status

- A sign-in is recorded once per authentication (the ID token's `auth_time`), so
  token refreshes and reloads are not counted. Stored: account id, email, time.
  Sign-outs and failed attempts are not recorded.
- The dashboard zone filter covers zone records, staff, complaints and sign-ins.
  Accounts with no zone (citizens, applicants) are hidden while it is set.
  System health and notifications stay system-wide.
- A sensor's stored status is a registration setting, **not connectivity**.
  Real online/offline monitoring needs devices reporting on a known interval (a
  heartbeat), a per-sensor timeout, a scheduled job that marks and alerts on
  silence, and per-device keys so a heartbeat can be trusted.

## File storage

```
browser ──file bytes + ID token──▶ API ──checks──▶ private R2 bucket
                                        └──▶ metadata on the complaint record
```

- JPEG, PNG, WebP or PDF, decided from the file's contents; 5 MB per file, 10 per
  complaint. The server generates the name and object key.
- Citizens add to their own open complaints; the assigned Worker adds repair
  photos after accepting; managers in the region add documents.
- Downloads go through the API with the same access check. There are no public or
  pre-signed links, and citizens cannot fetch internal files.
- Without R2 settings the real server refuses uploads with
  `STORAGE_UNAVAILABLE`. Demo mode keeps files in memory.
- **Never tested against a real R2 bucket.** To try it, create a private bucket
  and an API token limited to it, then set the `R2_*` variables. No browser CORS
  rule is needed because the browser never talks to R2.

## Running

Both services, from the repository root:

```powershell
npm run dev
```

Open http://localhost:5173. Stop with Ctrl+C.

**Demo mode** is used when no Firebase credentials are configured, or always with:

```powershell
npm run dev:demo
```

It keeps data **in memory** (lost on restart) and offers demo identities for each
role. These are not Google sign-in and do not exist in the real server.

To run one side only: `npm run dev` inside `backend/` (port 3000) or
`frontend/` (port 5173, proxies `/api`).

Setting `DEMO_MODE=true` in `backend/.env` makes `npm run dev` start the demo even when Firebase credentials exist; remove the line to use Firebase.

The demo starts with simulated sample data: 4 zones, 23 sensors with readings, open and resolved alerts, tickets in every status, accounts, sign-ins and audit entries. It resets on restart.

## Environment variables

Demo mode needs none. Never commit `.env` files or key files.

`backend/.env` (template: `backend/.env.example`):

| Variable | Description | Example or default |
|---|---|---|
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to a service account file. **Secret** | `C:/keys/service-account.json` |
| `FIREBASE_SERVICE_ACCOUNT` | Or the same as base64 JSON. **Secret** | `<base64>` |
| `FIREBASE_PROJECT_ID` | Firebase project | `your-project-id` |
| `SUPER_ADMIN_BOOTSTRAP_EMAIL` | Google address of the first Super Admin | `admin@example.com` |
| `DEVICE_API_KEY` | Key devices send; at least 24 characters. **Secret** | `<random string>` |
| `R2_ACCOUNT_ID`, `R2_BUCKET` | Cloudflare account and private bucket | `<account id>`, `aquasense-files` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 API token. **Secret, backend only** | `<key>` |
| `R2_ENDPOINT` | Optional override | `https://<account id>.r2.cloudflarestorage.com` |
| `HOST`, `PORT` | Listen address | `127.0.0.1`, `3000` |
| `NODE_ENV` | `production` requires credentials and CORS origins | `development` |
| `CORS_ORIGINS` | Allowed origins, comma-separated | unset (denied) |
| `RATE_LIMIT_MAX`, `WRITE_RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS` | Limits per window. Raise for simulator use | `1500`, `30`, `900000` |
| `ALERT_COOLDOWN_MS` | Quiet time after an alert | `600000` |
| `BASELINE_MAX_AGE_MS` | Oldest reading used in a baseline | `604800000` |
| `TRUST_PROXY`, `READINESS_TIMEOUT_MS` | Proxy trust, health probe timeout | `false`, `3000` |

`frontend/.env` (template: `frontend/.env.example`). Everything `VITE_` is public.

| Variable | Description |
|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | Web app config; all four switch Google sign-in on |
| `VITE_API_BASE_URL` | Backend origin; empty uses the dev proxy |
| `VITE_POLL_MS` | Refresh interval, default `60000` |
| `API_PROXY_TARGET` | Dev proxy target, default `http://127.0.0.1:3000` |

## npm scripts (root)

| Script | Does |
|---|---|
| `setup` | Install both apps from their lockfiles |
| `dev`, `dev:demo` | Run both apps |
| `typecheck`, `test`, `build` | Both apps |
| `smoke` | Check the alert workflow against the running demo |

## API overview

All routes are under `/api`. Except health, every route needs a bearer token from
an approved account (`/me` accepts any signed-in account).

| Route | Who |
|---|---|
| `GET /health`, `GET /health/ready` | Anyone |
| `GET /me` | Any signed-in account |
| `GET /users`, `PATCH /users/:uid/access` | Super Admin, Admin |
| `GET /audit`, `GET /sign-ins` | Super Admin |
| `GET /zones`, `/sensors`, `/readings`, `/detection-events`, `/alerts` | Super Admin, Admin, Region Officer |
| `POST /zones` | Super Admin |
| `POST /sensors` | Super Admin, Admin |
| `PATCH /alerts/:id/acknowledge`, `/resolve` | Super Admin, Admin, Region Officer |
| `POST /sensors/readings` | Device key, or Super Admin and Admin (simulator) |
| `GET /areas` | Any approved account (area names only) |
| `GET /workers` | Super Admin, Admin, Region Officer |
| `GET /complaints` | Every role, filtered to what it may see |
| `POST /complaints` | Citizen |
| `PATCH /complaints/:id` | Assigned Worker, or Super Admin, Admin, Region Officer |

| `POST /complaints/:id/files` | Citizen (own), assigned Worker, managers in region |
| `GET /complaints/:id/files/:fileId` | Anyone who can see the complaint; citizens only their own uploads |

Success is `{ "data": ... }`; failure is `{ "error": { "code", "message" } }`.
Reading ingestion and detection are described in [backend/README.md](backend/README.md).

## Authentication and access control

1. A person signs in with Google; the browser sends the Firebase ID token.
2. The backend verifies signature, expiry and revocation, and requires a verified
   Google address.
3. A new account is `PENDING` until approved. Rejected accounts stay blocked.
4. The configured bootstrap address becomes Super Admin once, in a transaction.
5. Every request checks the role and region. Nobody can change their own access,
   no one can assign Super Admin, and only a Super Admin can restore a rejected
   account. Hiding pages in the browser is cosmetic.

## Testing and building

```powershell
npm run typecheck
```

```powershell
npm test
```

```powershell
npm run build
```

With the demo running, in a second terminal:

```powershell
npm run smoke
```

## Implementation status

| Item | Status |
|---|---|
| Monitoring, detection, alerts, simulator | Working in demo mode |
| Roles, approval, region limits, complaints | Working in demo mode, covered by automated tests |
| Google sign-in | Built, **never run against Firebase** (not configured) |
| Real Firestore, indexes, rules, emulator tests | **Not verified, not deployed** |
| Landing, account and legal pages | Built; legal text is a draft |
| Attachments | Working in demo mode; **R2 never tested live** |
| Water advisories, notifications, nearby offices | Not built (no verified data) |
| Pipeline source-to-destination map | Not built (no route data provided) |
| Physical devices | Not built |

## Known limitations and next steps

- Demo data resets on restart.
- Lists are unpaginated or capped: users and complaints 500, history views 1000.
- All devices share one key.
- Files are not virus-scanned, cannot be deleted from the app, and photo
  metadata (including GPS) is not stripped.
- Alert acknowledgement and complaint changes are not in the audit log
  (complaints keep their own history).
- Any Admin can see and approve pending accounts, which have no region yet.
- Sensor "online" status is set at registration and does not track connectivity.
- Next: connect Firebase and test sign-in end to end, deploy indexes, test R2
  with a real bucket, then the map once route data exists.

## Security considerations

- The demo lets anyone on this computer choose any identity. It listens on
  loopback only and refuses `NODE_ENV=production`. Never expose it.
- Keep service account files and `DEVICE_API_KEY` out of Git and out of
  `frontend/`.
- Deploying the Firestore rules replaces the project's whole ruleset.
- The default rate limits are low and in memory, per server instance.

## Map, tanks and simulator scenarios

- **2D / 3D map.** Both draw the one dataset in `backend/assets/network-map.json`
  (from the supplied schematic). The 3D view is an orthographic SVG projection of
  those same paths: no 3D library, no WebGL. It has no real coordinates, depths,
  diameters or distances; thickness and depth are illustrative. Verified GIS data
  would replace the drawing coordinates in that file and `features/map/geometry.ts`.
- **Tanks.** A sensor may be registered with warning, critical and emergency levels
  (and capacity if known). Its device may send `tankLevelPct` and
  `downstreamFlowRate`. Rules are in `backend/src/modules/readings/tank.ts`:
  three readings in a row; blockage is downstream below 60% of inflow; a rising
  tank escalates it. Alerts are "suspected" and nothing controls valves or pumps.
- **Simulator.** Normal, gradual and sudden pressure drop, blockage, rising tank,
  overflow risk, recovery and disconnected. All go through the ingestion API. In
  the demo, choose `K-02` for the tank scenarios. To reset, switch to Recovery,
  resolve the alert, or restart the demo.
