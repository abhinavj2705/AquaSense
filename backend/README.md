# AquaSense backend

Express + TypeScript API over Cloud Firestore (Firebase Admin SDK). Setup, roles,
environment variables and the endpoint list are in the [root README](../README.md).
This file is the reference for reading ingestion and leak detection.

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
composite indexes in [`backend/firestore.indexes.json`](firestore.indexes.json)
before using filtered lists in a real project. [`backend/firebase.json`](firebase.json)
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
[`backend/firestore.rules`](firestore.rules) denies every client read
and write; the backend is unaffected because the Admin SDK bypasses rules. This
does not replace the API's own authentication.

Deploying **replaces the project's whole ruleset**. First save a copy of the
current rules from the Firebase console and confirm that no other app uses this
database directly. Then, from `backend/`:

```powershell
firebase deploy --only firestore:rules --project <your-project-id>
```

## Tests

`npm test` uses in-memory stand-ins for Firestore and Firebase Auth. Emulator
tests in `test/integration/` need Java and the Firebase CLI and **have not been
run**: `firebase emulators:exec --only firestore --project demo-aquaguard "npm run test:emulator"`.
