# AquaGuard AI — Backend

Node.js + Express + TypeScript API using Firebase Cloud Firestore through the
Firebase Admin SDK. This repository currently contains the Stage 2.6 security and
reliability hardening increment (foundation, health, zones, sensors only).

## Status: NOT production-ready

**The zone and sensor endpoints are unauthenticated and remain local/demo-only.**
There is no user authentication, no API-key system, and no sensor-device
authentication in this increment. Do not expose this API publicly or use it for
real infrastructure until authentication and authorization are implemented and
reviewed.

This increment hardens configuration, error handling, readiness, and rate
limiting. It does not make the service production-ready.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Lightweight liveness (does not touch Firestore) |
| `GET` | `/api/health/ready` | Readiness; performs a bounded Firestore probe and returns `503` when unavailable |
| `GET` | `/api/zones` | List pipeline zones (cursor pagination) |
| `POST` | `/api/zones` | Create a zone |
| `GET` | `/api/sensors` | List sensors (cursor pagination) |
| `POST` | `/api/sensors` | Register a sensor (atomic device-ID uniqueness) |

Error responses use the envelope `{ "error": { "code": "...", "message": "..." } }`.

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
- Never commit `.env`, service account files, or credentials.

## Scripts

```powershell
npm run typecheck   # type-check source and tests
npm run build       # compile to dist/
npm start           # run the compiled server
npm test            # node:test suite via tsx
```

## Security notes

- Zone and sensor endpoints are unauthenticated; see the status warning above.
- CORS is allowlist-driven; `*` is rejected in production.
- Malformed JSON returns `400 INVALID_JSON`; oversized payloads return
  `413 PAYLOAD_TOO_LARGE`.
- Rate-limit responses use the standard error envelope. Health/readiness routes
  are exempt from the API limiter; write routes have a stricter limit.
- Error logs contain only method, path, status, and a stable code. Raw request
  bodies and parser error objects are not logged.
- Firebase credentials are parsed and validated at startup; production fails
  fast instead of serving traffic without a database.
