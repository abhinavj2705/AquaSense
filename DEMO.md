# AquaSense: demo guide

The demo uses **simulated sensors**. Say so when presenting. Alerts are
**suspected** leaks, never confirmed ones.

## Startup

Needs Node.js 22.18 or newer (tested on v26.1.0). Install once, from the
repository root:

```powershell
npm run setup
```

Then:

```powershell
npm run dev
```

Open http://localhost:5173. **Ctrl+C** stops both services.

With no Firebase credentials configured, this starts **demo mode**: the real
routes, validation and detection over an **in-memory stand-in for Firestore**,
with 2 zones, 2 sensors and no readings. The terminal says `DEMO MODE` and the
sidebar says **Demo: simulated sensors, in memory**. Restart for a clean slate.

If credentials are configured in `backend/.env`, `npm run dev` uses Firestore
and never falls back to demo data. Use `npm run dev:demo` to force demo mode.

To check the whole workflow while the demo runs (in a second terminal):

```powershell
npm run smoke
```

It adds a "Smoke zone" and sensor, so restart before presenting.

## Demo sequence (about 4 minutes)

| # | Do | Point out |
|---|---|---|
| 1 | Dashboard | Zones, sensors, health says "Demo", no readings yet |
| 2 | Zones, then Sensors | Configured ranges; sensors marked "(simulated)" |
| 3 | Simulator: choose **North inlet**, mode **Normal flow**, **Start** | Readings go through the same API an ESP32 would use |
| 4 | Wait 20 s (about 4 readings), open Dashboard | Live charts, "normal" rows, SIMULATED labels |
| 5 | Simulator: mode **High flow**, wait 15 s | The **third** abnormal reading raises the alert |
| 6 | Dashboard, then **Review** on the alert | Suspected leak, measured values, limit, detection event |
| 7 | Simulator: mode **Normal flow** | Readings return to normal |
| 8 | Alert page: **Acknowledge**, then **Resolve** | Lifecycle and timestamps |
| 9 | Wait 10 s, open Analytics | History, zone table, **estimated** water loss (calculated, not measured) |
| 10 | Simulator: **Stop** | |

To run it again: switch to Normal for one reading, then back to High flow.

**During the demo**

- Do not reload the browser tab while the simulator runs; it stops the run.
- Keep the tab visible. Browsers slow timers in background tabs.
- A run stops after 100 readings (about 8 minutes at 5 s).
- While an alert is open, more abnormal readings raise no new alert.

Start at the landing page and choose **Sign In**. To show approval, choose
**Create Account**, enter a name, then sign in as Super Admin and approve it under
Users.

Attachments can be added to open complaints; in the demo they stay in memory.

## Complaint walkthrough (about 2 minutes)

Sign out between identities.

1. **Citizen**: report a leakage in **Harbour District**.
2. **Region Officer**: Complaints, assign the Field Worker.
3. **Field Worker**: Accept, Start, add a repair note, Mark complete.
4. **Region Officer**: Verify completion.
5. **Citizen**: the complaint shows Resolved, without internal notes.

## Environment variables

Demo mode needs **none**. It fixes its own rate limits, cooldown and port.

For real Firestore, copy `backend/.env.example` to `backend/.env` (ignored by Git):

| Variable | Purpose | Default |
|---|---|---|
| `GOOGLE_APPLICATION_CREDENTIALS` or `FIREBASE_SERVICE_ACCOUNT` | Credentials: key file path, or base64 JSON. **Secret.** | none |
| `SUPER_ADMIN_BOOTSTRAP_EMAIL` | Google address of the first Super Admin | none |
| `DEVICE_API_KEY` | At least 24 characters, for devices. **Secret.** | none |
| `FIREBASE_PROJECT_ID` | Your project; replace the placeholder | none |
| `HOST` / `PORT` | Listen address and port | `127.0.0.1` / `3000` |
| `NODE_ENV` | `production` requires credentials and CORS origins | `development` |
| `CORS_ORIGINS` | Allowed browser origins (not needed with the dev proxy) | none |
| `RATE_LIMIT_MAX` / `WRITE_RATE_LIMIT_MAX` | Per 15 minutes. **Raise for a demo** (10000 / 1000) | 1500 / 30 |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window | 900000 |
| `ALERT_COOLDOWN_MS` | Quiet time after an alert; `0` to repeat a demo | 600000 |
| `BASELINE_MAX_AGE_MS` | Oldest reading used for a baseline | 604800000 |
| `TRUST_PROXY` / `READINESS_TIMEOUT_MS` | Proxy trust; health probe timeout | false / 3000 |

Frontend (`frontend/.env`, optional, never put secrets here):
`VITE_API_BASE_URL` (empty uses the proxy), `VITE_POLL_MS` (60000; demo mode
uses 5000), `API_PROXY_TARGET` (`http://127.0.0.1:3000`).

With Firebase configured, `npm run dev` starts both services against it. Deploy `backend/firestore.indexes.json` to your project first. **This path has
never been run against real Firestore.**

## Sign-in, roles and regions

Demo mode shows **demo identities** to pick from. They are not Google sign-in
and exist only in the in-memory server. Start the sequence below as
**Super Admin**.

| Role | Sees and does |
|---|---|
| Super Admin | Everything, every region, audit log |
| Admin | Own region: approve accounts, assign Region Officers and Workers, register sensors, alerts, simulator |
| Region Officer | Own region: alerts, assign work, verify repairs |
| Worker | Accept, start and complete assigned work |
| Citizen | Report a problem and follow it |

A region is the set of zones assigned to a user. The backend checks every
request; hiding pages in the browser is only cosmetic. New Google accounts wait
for approval.

**Google sign-in has never been run against Firebase.** To try it you need:
Google enabled under Authentication, the four `VITE_FIREBASE_*` values in
`frontend/.env`, and backend credentials plus `SUPER_ADMIN_BOOTSTRAP_EMAIL` in
`backend/.env`. That address becomes Super Admin on its first verified sign-in,
once.

Devices post readings with an `X-Device-Key` header equal to `DEVICE_API_KEY`.
The key only allows posting readings.

## Security

The demo lets anyone on this computer pick any identity. Both servers listen on
localhost only. Do not set `HOST=0.0.0.0` on venue Wi-Fi, tunnel the ports, or
deploy the demo. Never commit `.env` or key files.

## Known limitations and missing features

- No real hardware or ESP32 firmware. All devices share one key.
- Acknowledging and resolving alerts is not written to the audit log.
- Attachments are not stored in the cloud; no advisories, pipeline map or office finder yet.
- Real Firestore, emulator tests, index deployment and security rules are unverified.
- No AI model: detection is a threshold-and-baseline heuristic. No Gemini integration.
- No notifications (email, SMS, push), maps, or work orders.
- Water loss is an estimate from one sensor's excess flow, not a measurement.
- No date filtering in the API: history views load at most 1,000 readings.
- Lists and counts cover the newest page (up to 100 items).
- Sensor "registry status" never changes; use "Last seen".
- Alerts and events do not themselves record whether their readings were simulated.
- Cannot edit or delete zones or sensors.
