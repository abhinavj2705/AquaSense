# AquaGuard AI frontend

Vite + React + TypeScript dashboard for the backend in `../backend`.

To run the whole app, use `npm run dev` in the repository root. To run only the
frontend:

```powershell
npm run dev
```

It serves http://localhost:5173 and proxies `/api` to a backend on port 3000.
Settings are in `.env.example`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

The app shows monitoring data, creates zones and sensors, and acknowledges or
resolves alerts.

The **Simulator** page stands in for hardware: it posts readings to
`/api/sensors/readings`, with `clientReadingId` starting `sim-`. Detection is
entirely the backend's. It runs while the browser tab is open. Raise the
backend's `RATE_LIMIT_MAX` and `WRITE_RATE_LIMIT_MAX` before using it: the
defaults allow only 30 readings per 15 minutes.

There is no authentication: do not host it publicly.
