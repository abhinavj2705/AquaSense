# AquaSense — project brief

## In one paragraph

Water leaks in a city network are often noticed late, and residents' complaints
are hard to follow up. AquaSense compares each sensor's flow and pressure with
its zone's limits and its own recent behaviour, raises a **suspected** leak after
three abnormal readings in a row, shows it on a network map, and tracks every
repair from report to verification. Five roles each see only what they need.

It is a hackathon prototype: no physical sensors, not an official service.

## Demo in two minutes

1. `npm run dev:demo` (no Google or database needed), open the address it prints.
2. Sign In → Super Admin. Or Create Account → pick a name and role.
3. **Simulator**: choose `MH-104`, mode "High flow + low pressure", Start.
4. **Live map**: MH-104 turns red. Open the alert, acknowledge, resolve.
   For tanks: simulator sensor `K-02`, mode "Blockage with water still coming
   in", then open the dashboard and the map in 3D.
5. Sign out, enter as Citizen, raise a ticket with a photo.
6. As Admin assign the worker; as Field Worker complete it; as Admin verify.

## Who sees what

| Page | Super Admin | Admin | Region Officer | Field Worker | Citizen |
|---|:-:|:-:|:-:|:-:|:-:|
| Dashboard, live map, zones, sensors, alerts, analytics | ✓ | ✓ | ✓ | | |
| Tickets (assign, verify) | ✓ | ✓ | ✓ | | |
| Simulator, users | ✓ | ✓ | | | |
| Audit log, view other roles | ✓ | | | | |
| My jobs | | | | ✓ | |
| Raise a ticket and follow it | ✓ | ✓ | ✓ | ✓ | ✓ |

The map is withheld from residents and field workers because pipe layouts are
sensitive. It covers the whole network, so officers see all of it, while records
(sensors, readings, alerts) stay limited to their zones.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript 7, Vite 8, plain CSS with design tokens, hand-written SVG charts and map |
| Backend | Node.js, Express 5, TypeScript, Zod validation, Helmet, express-rate-limit |
| Database | Cloud Firestore (Admin SDK); in-memory stand-in for the demo |
| Sign-in | Firebase Authentication with Google; tokens verified on the server |
| Files | Cloudflare R2 (private bucket), signed with `aws4fetch` |
| Detection | Rule-based thresholds and rolling baseline. Not machine learning |
| Tests | `node:test` (backend and frontend) and an end-to-end smoke script |

```
Browser ──/api──> Express ──> Firestore / R2 / Firebase Auth
Sensor or simulator ──> POST /api/sensors/readings ──> detection ──> alert ──> map
```

## Setting up Firebase (not done yet)

Run `npm run check:firebase` at any time; it lists what is still missing,
including the database, indexes and Google sign-in.

1. At console.firebase.google.com create a project.
2. **Build → Firestore Database → Create database**, production mode.
3. **Build → Authentication → Sign-in method → Google → Enable**.
4. **Project settings → Your apps → Web**: copy the four values into
   `frontend/.env` (see `frontend/.env.example`).
5. **Project settings → Service accounts → Generate new private key**. Keep the
   file outside this folder and set in `backend/.env`:
   `GOOGLE_APPLICATION_CREDENTIALS=C:/path/to/the-key.json`
6. Keep `SUPER_ADMIN_BOOTSTRAP_EMAIL` set to your Google address.
7. Publish the rules and indexes:
   `cd backend` then `npx firebase-tools deploy --only firestore --project YOUR_ID`
8. `npm run dev`, then Sign in with Google. That first sign-in makes you Super
   Admin. The demo role buttons do not exist outside demo mode.

A real database starts empty: create a zone, then a sensor. Use `MH-104` or
another map name as the device ID to link it to the map.

## Honest limits

- Google sign-in, Firestore and R2 have never been run against real services.
- The map is a reference drawing. Marker colours come from records; the picture
  itself is not live.
- No device heartbeat, so there is no true online/offline status.
- Lists stop at 100 records (500 for users and complaints).
