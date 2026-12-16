# AquaGuard AI — Backend

Node.js + Express + TypeScript API using Firebase Cloud Firestore through the
Firebase Admin SDK. This repository contains the Stage 3 sensor-readings and
suspected-leak detection increment (foundation, health, zones, sensors, readings,
detection events and alerts).

## Run the whole app

From the repository root (dashboard in `frontend/`, API in `backend/`):

```powershell
npm run setup
```

```powershell
npm run dev
```

Open http://localhost:5173. Without Firebase credentials this runs a labelled,
in-memory demo. See [DEMO.md](DEMO.md) for details and environment variables.

## Status: NOT production-ready

**All data endpoints are unauthenticated and remain local/demo-only.**
There is no user authentication, no API-key system, and no sensor-device
authentication in this increment. Readings are simulated/API-submitted, not
collected from real hardware. Do not expose this API publicly or use it for real
infrastructure until authentication and authorization are implemented and
reviewed.

Detection is a heuristic that labels a **suspected** leak only. It never reports
a confirmed leak.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Lightweight liveness (does not touch Firestore) |
| `GET` | `/api/health/ready` | Readiness; performs a bounded Firestore probe and returns `503` when unavailable |
| `GET` | `/api/zones` | List pipeline zones (cursor pagination) |
| `POST` | `/api/zones` | Create a zone |
| `GET` | `/api/sensors` | List sensors (cursor pagination) |
| `POST` | `/api/sensors` | Register a sensor (atomic device-ID uniqueness) |
| `POST` | `/api/sensors/readings` | Ingest one sensor reading (validated, deduplicated, atomic) |
| `GET` | `/api/readings` | List readings (cursor pagination; `sensorId`, `zoneId`) |
| `GET` | `/api/detection-events` | List detection events (cursor pagination; `sensorId`, `zoneId`, `status`) |
| `GET` | `/api/alerts` | List suspected-leak alerts (cursor pagination; `sensorId`, `zoneId`, `status`) |
| `PATCH` | `/api/alerts/:id/acknowledge` | Acknowledge an active alert (idempotent) |
| `PATCH` | `/api/alerts/:id/resolve` | Resolve an alert (idempotent) |

Error responses use the envelope `{ "error": { "code": "...", "message": "..." } }`.
List responses use `{ "data": [...], "meta": { "nextCursor": string | null } }`.

### Ingesting a reading

`POST /api/sensors/readings` accepts exactly one of `sensorId` or `deviceId`,
plus finite non-negative `flowRate` (L/min) and `pressure` (bar). Optional
`recordedAt` is a device timestamp (ISO-8601, at most 5 minutes ahead of the
server); the server always assigns its own `ingestedAt`, and client-supplied
ingestion timestamps are rejected. There is no limit on how old `recordedAt` may
be (devices may buffer), and it does not affect ordering or detection, which use
`ingestedAt`.

`clientReadingId` is **required**: 1-128 characters from `A-Z a-z 0-9 . _ : -`,
not trimmed. It is unique per sensor. Use a new value for every measurement and
reuse it only when retrying that measurement, with the same `flowRate`,
`pressure` and `recordedAt` (the same instant, or omitted both times). A reuse
with any of these changed returns `409 CLIENT_READING_ID_CONFLICT` and writes
nothing.

```json
{
  "sensorId": "sensor-abc",
  "flowRate": 24.5,
  "pressure": 3.1,
  "recordedAt": "2026-12-16T11:59:58.000Z",
  "clientReadingId": "device-42-000123"
}
```

A new reading returns `201`; a retry returns `200` with `meta.duplicate: true`.
`data` is the stored reading. `meta` holds:

| Field | Meaning |
| --- | --- |
| `detectionEventId` | Event of the anomaly episode this reading belongs to, or `null` |
| `alertId` | Alert covering this reading (new or earlier), or `null` |
| `alertSuppressedReason` | Why no new alert was made: `active_alert`, `cooldown`, `episode_alert_resolved` or `null` |
| `eventCreated`, `alertCreated` | Whether **this request** created them; always `false` on a retry |

A retry returns the original `detectionEventId`, `alertId` and
`alertSuppressedReason`, and writes nothing.

### Identifiers

`sensorId`, `zoneId`, `cursor` and the alert `:id` must be 1-128 characters from
`A-Z a-z 0-9 _ -` (and not of the form `__x__`), which covers every id the API
generates. Anything else returns `400 VALIDATION_ERROR`. Sensor or zone documents
created by hand with other characters cannot be addressed through the API.

## Detection pipeline

1. A baseline is the median of up to 10 **eligible** prior readings from the
   sensor's current zone, ingested no more than `BASELINE_MAX_AGE_MS` ago
   (default 7 days). The current reading is excluded. At least 3 samples are
   required.
   - The newest 20 readings are searched first.
   - If they hold fewer than 3 eligible samples, the newest 10 eligible readings
     are queried directly.
   - A reading is eligible (`detection.baselineEligible`) only if it is normal
     **and**, when a reference exists, `flowRate <= 1.125 * reference.flow` and
     `pressure >= 0.925 * reference.pressure` (both inclusive).

   **Anchored reference** (`detectionStates.reference`): the first baseline with
   3 or more samples is stored with its zone and time. Ingestion never changes
   its values. It expires when no eligible reading has arrived for more than
   `BASELINE_MAX_AGE_MS`, or when the sensor's zone differs. A new one is then
   formed the same way: zone thresholds until 3 new eligible samples exist.
2. Thresholds use the approved formulas with the configured zone range as a cap:
   - `flowHigh = min(zone.expectedFlowRate.max, baselineFlow * 1.25)`
   - `pressureLow = max(zone.expectedPressure.min, baselinePressure * 0.85)`

   When a sensor moves to another zone, its next reading starts from empty
   detection state: no streak, episode, reference, alert link or cooldown is
   carried over. Old alerts and events are left as they are.
3. With fewer than 3 eligible samples, a valid reference is used as the baseline
   (`baseline.source: "anchored_reference"`) in the same formulas. Only without a
   valid reference are `zone.expectedFlowRate.max` and
   `zone.expectedPressure.min` used directly.
   The stored zone is validated before detection: a name, a known `status`, and
   flow (`L/min`) and pressure (`bar`) ranges with finite numbers and
   `0 <= min < max`. Otherwise ingestion returns `500
   INVALID_ZONE_CONFIGURATION` and writes nothing.
4. A reading is anomalous when `flowRate > flowHigh` or `pressure < pressureLow`
   (strict comparisons). Reasons are `HIGH_FLOW` and `LOW_PRESSURE`.
   The first anomalous reading freezes its baseline and thresholds in
   `detectionStates.episode`. Every following reading is judged against them,
   up to and including the normal reading that clears them. A record without the
   field (or from another zone) takes a snapshot on its next reading.
5. Three **consecutive** anomalous readings open one detection event. One or two
   anomalous readings never create an event or alert, and any normal reading
   resets the streak to zero.
6. One alert per continuous anomaly episode. An episode starts at the third
   consecutive anomalous reading and ends **only** at a normal reading.
   Acknowledging or resolving the alert does not end it; later readings report
   `active_alert` or `episode_alert_resolved`.
7. A new episode gets no new alert while any alert for the sensor is `active` or
   `acknowledged` (`active_alert`), or within `ALERT_COOLDOWN_MS` of the last
   alert creation (`cooldown`, default 10 minutes). If an episode suppressed by
   cooldown is still running when it expires, the alert is then created.
8. Alerts are always `kind: "suspected_leak"` and `confirmed: false`. Normal
   readings do not auto-resolve an alert; an operator must resolve it.

### Detection event status

| `status` | `alertRelation` | Meaning |
| --- | --- | --- |
| `linked` | `created` | This episode's event has its own alert |
| `linked` | `existing` | Covered by an earlier, still open alert (`suppressionReason: active_alert`) |
| `suppressed` | `none` | No alert covers it (cooldown) |
| `open` | `none` | Not produced by the current code; fallback for a record with no stored status |

`alertRelation` is derived when reading, so stored records need no migration.
Statuses describe how the event relates to an alert, not whether that alert is
still open; read the alert for its status.

### Detection limitations

- **A sustained borderline leak can be learned after expiry.** A level that
  stays normal but outside the band for longer than `BASELINE_MAX_AGE_MS`, or
  the first normal readings after a longer leak, form the next reference. Slow
  step-by-step creep across several expiries is therefore still possible.
- A sensor whose normal demand varies by more than the band (for example day
  against night) learns only from readings inside it.
- A leak present before any reference exists can become the reference.
- 7 days and the 12.5% / 7.5% bands are judgements, not validated values: no
  sampling interval or retention policy is defined.
- The age limit applies when an episode starts. A running episode keeps its
  frozen values however long it lasts.
- **A lasting change above the limit stays anomalous** until one reading
  satisfies the old thresholds. There is no operator reset.
- Readings stored before `baselineEligible` existed are not used as samples.
- A zero flow baseline (no night flow) gives `flowHigh = 0`: any flow is
  anomalous.
- Sensor `status` (`offline`, `maintenance`) and zone `status` (`inactive`,
  `maintenance`) are **not** consulted; readings are detected and alerted as usual.

## Firestore model

All state is durable in Firestore; nothing relies on process memory.

| Collection | Document ID | Purpose |
| --- | --- | --- |
| `readings` | deterministic hash id | Stored reading plus its detection snapshot |
| `detectionStates` | `sensorId` | Streak, episode baseline snapshot, anchored reference, last reading/event/alert, last alert time |
| `detectionEvents` | deterministic hash of reading id | One event per anomaly episode at streak 3 |
| `alerts` | deterministic hash of event id | Suspected-leak alert and lifecycle timestamps |

The `sensors` document `lastSeenAt`/`updatedAt` are refreshed in the same
transaction. Reading ids hash the sensor id and `clientReadingId`; event and alert
ids derive from their parent reading/event. Each reading also stores its
`outcome` so retries can return the original ids.

### Atomicity and concurrency

- One Firestore transaction persists the reading, detection state, detection
  event (when created), alert (when created), and sensor `lastSeenAt` together.
  A detection failure therefore cannot leave an orphaned reading.
- The transaction reads sensor, zone, reading, baseline window, state and any
  active alert before writing. The per-sensor `detectionStates` document makes
  concurrent readings for one sensor serialise.
- Reading/event/alert creation uses `create()` on deterministic IDs. A
  concurrent duplicate insert that loses the race is recovered and returned as
  `meta.duplicate: true`; it never produces a second event or alert.
- Firestore automatically retries aborted transactions. Exhausted conflicts map
  to `503 TRANSACTION_CONFLICT` (retryable); unavailable/deadline errors map to
  `503 DATABASE_UNAVAILABLE`. Neither is silently discarded. A missing composite
  index returns `500 INDEX_CONFIGURATION_REQUIRED`, and Firestore `NOT_FOUND`
  returns `503 DATABASE_RESOURCE_NOT_FOUND`.

### Required indexes

The list queries combine equality filters with a descending order. Deploy the
composite indexes in [`backend/firestore.indexes.json`](backend/firestore.indexes.json)
before using filtered lists in a real project. [`backend/firebase.json`](backend/firebase.json)
references that file; from `backend/`, with the Firebase CLI installed:

```powershell
firebase deploy --only firestore:indexes --project <your-project-id>
```

Readings need `sensorId`/`zoneId` + `ingestedAt DESC`, plus `sensorId` +
`zoneId` + `detection.baselineEligible` + `ingestedAt DESC` for the older-sample
search. **Deploy
indexes and wait for them to finish building before running this code:** that
search runs only when recent samples are scarce, so a missing index would otherwise first
fail ingestion during a suspected leak; events and alerts need
`sensorId`/`zoneId`/`status` combinations + `createdAt DESC`.

### Security rules

Clients never access Firestore directly.
[`backend/firestore.rules`](backend/firestore.rules) denies every client read
and write; the backend is unaffected because the Admin SDK bypasses rules. This
does not protect the API itself, which is still unauthenticated.

Deploying **replaces the project's whole ruleset**. First save a copy of the
current rules from the Firebase console and confirm that no other app uses this
database directly. Then, from `backend/`:

```powershell
firebase deploy --only firestore:rules --project <your-project-id>
```

## Setup

```powershell
cd backend
npm install
Copy-Item .env.example .env
npm run dev
```

Requirements: Node.js (see the installed toolchain), npm, and a Firebase project
with Cloud Firestore enabled for any endpoint that reads or writes data.

### Environment

See [`.env.example`](backend/.env.example) for every setting. Key points:

- `CORS_ORIGINS` is a comma-separated allowlist. It has **no wildcard default**;
  when unset, cross-origin requests are denied.
- In production, `CORS_ORIGINS` must list explicit origins and must not contain
  `*`. The server refuses to start otherwise.
- In production, set exactly one Firebase credential source:
  `FIREBASE_SERVICE_ACCOUNT` (base64 service account JSON) or
  `GOOGLE_APPLICATION_CREDENTIALS` (path to a service account JSON file outside
  Git). Invalid or missing credentials stop startup in production.
- Development may run without Firebase credentials, with a clear degraded
  warning. Data endpoints will then fail; `/api/health` stays up and
  `/api/health/ready` returns `503`.
- `TRUST_PROXY` defaults to `false`. Set it explicitly only when you know your
  platform's proxy topology.
- `ALERT_COOLDOWN_MS` controls the post-alert suppression window (default
  `600000`, ten minutes).
- `BASELINE_MAX_AGE_MS` is how old a normal reading may be and still count
  towards a baseline, and how long the anchored reference lasts without an
  eligible reading: whole milliseconds, default `604800000` (7 days), minimum
  `3600000` (1 hour), maximum `2592000000` (30 days). Empty, decimal, malformed
  or out-of-range values stop startup; nothing is clamped. It is read once, so
  restart the backend after changing it.
- Never commit `.env`, service account files, or credentials.

## Scripts

```powershell
npm run typecheck   # type-check source and tests
npm run build       # compile to dist/
npm start           # run the compiled server
npm test            # node:test suite via tsx
npm run test:emulator  # needs a running Firestore Emulator, see below
```

## Security notes

- All data endpoints, including reading ingestion and alerts, are unauthenticated;
  see the status warning above. Anyone who can reach the API can submit simulated
  readings.
- CORS is allowlist-driven; `*` is rejected in production.
- Malformed JSON returns `400 INVALID_JSON`; oversized payloads return
  `413 PAYLOAD_TOO_LARGE`.
- Rate-limit responses use the standard error envelope. Health/readiness routes
  are exempt from the API limiter; write routes, including reading ingestion and
  alert transitions, have a stricter limit.
- Error logs contain only method, path, status, and a stable code. Raw request
  bodies and parser error objects are not logged.
- Device-supplied `recordedAt` is preserved but never trusted as the ingestion
  time, and timestamps more than five minutes in the future are rejected.
- Firebase credentials are parsed and validated at startup; production fails
  fast instead of serving traffic without a database.

## Testing and current limitations

- `npm test` uses fake/in-memory Firestore stand-ins. No credentials or emulator
  are required, and it must never be treated as a Firestore integration run.
- Emulator integration tests are in `backend/test/integration/`. They need Java
  and the Firebase CLI; from `backend/`:
  `firebase emulators:exec --only firestore --project demo-aquaguard "npm run test:emulator"`.
  **They have not been run yet.** The emulator does not enforce composite indexes.
- The Stage 3 pipeline has been verified with type-checking, a production build,
  the full test suite, and `npm audit`. Live Firestore transaction/index
  behaviour has **not** been exercised in this environment because no credentials
  or emulator are configured.
- There is no sensor-device authentication. Reading ingestion is demo/simulated
  only.
- Detection is heuristic and reports suspected leaks only. There is no confirmed
  leak workflow, no machine learning or generative AI, no frontend, and no
  automatic alert resolution.
- Episodes are per sensor. Multi-sensor correlation, offline-sensor detection,
  alert assignment/ownership, and notification delivery are out of scope.
- Composite indexes must be deployed before filtered list queries run against a
  real Firestore project.
