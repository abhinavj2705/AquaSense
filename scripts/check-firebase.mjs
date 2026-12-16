/**
 * Says what is still missing for Firebase: settings, database, indexes and
 * Google sign-in. Prints names only, never values. Writes nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => (existsSync(root + file) ? parseEnv(readFileSync(root + file, 'utf8')) : {});
const backend = { ...read('backend/.env'), ...process.env };
const frontend = read('frontend/.env');
let missing = 0;
const report = (ok, label, fix) => {
  if (!ok) missing += 1;
  console.log(`${ok ? 'ok     ' : 'MISSING'} ${label}${ok ? '' : `\n        -> ${fix}`}`);
};

for (const name of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID']) {
  report(!!frontend[name], `frontend/.env ${name}`, 'Firebase console > Project settings > Your apps > Web app');
}
report(!!backend.SUPER_ADMIN_BOOTSTRAP_EMAIL, 'backend/.env SUPER_ADMIN_BOOTSTRAP_EMAIL', 'The Google address that becomes Super Admin');

const path = backend.GOOGLE_APPLICATION_CREDENTIALS;
const inline = backend.FIREBASE_SERVICE_ACCOUNT;
report(!!(inline || path), 'backend/.env service account', 'Project settings > Service accounts > Generate new private key, then set GOOGLE_APPLICATION_CREDENTIALS to the file');

if (inline || path) {
  try {
    const require = createRequire(root + 'backend/package.json');
    const { cert, initializeApp } = require('firebase-admin/app');
    const { getFirestore } = require('firebase-admin/firestore');
    const account = JSON.parse(
      inline ? Buffer.from(inline, 'base64').toString('utf8') : readFileSync(resolve(root, 'backend', path), 'utf8'),
    );
    if (frontend.VITE_FIREBASE_PROJECT_ID) {
      report(account.project_id === frontend.VITE_FIREBASE_PROJECT_ID, 'frontend and backend use the same project', 'Both must come from one Firebase project');
    }
    initializeApp({ credential: cert(account) });
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 10_000).unref());
    await Promise.race([getFirestore().collection('_health').doc('ping').get(), timeout]);
    report(true, 'Firestore answered');

    // One query per indexed collection: a missing index fails even when empty.
    for (const [collection, order] of [['alerts', 'createdAt'], ['detectionEvents', 'createdAt'], ['readings', 'ingestedAt']]) {
      const query = getFirestore().collection(collection).where('zoneId', '==', '-').orderBy(order, 'desc').limit(1);
      const failed = await query.get().then(() => null, (error) => error);
      report(!failed, `index for ${collection}`, `cd backend; npx firebase-tools deploy --only firestore --project ${account.project_id} (then wait a few minutes)`);
    }
  } catch (error) {
    // The error code only: messages can quote parts of the key file.
    report(false, `Firestore did not answer (${error.code ?? error.name})`, 'Create the Firestore database in the console, and check the key file path');
  }
}

if (frontend.VITE_FIREBASE_API_KEY) {
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(frontend.VITE_FIREBASE_API_KEY)}`;
  const answer = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: 'google.com', continueUri: 'http://localhost:5173' }),
    signal: AbortSignal.timeout(10_000),
  }).then((r) => r.json(), () => null);
  report(!!answer?.authUri, 'Google sign-in enabled', 'Firebase console > Build > Authentication > Get started > Google > Enable');
}

console.log(missing ? `\n${missing} thing(s) to fix. Then run this again.` : '\nFirebase is ready. Start with: npm run dev');
process.exit(missing ? 1 : 0);
