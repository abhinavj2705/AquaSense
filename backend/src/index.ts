import { env } from './config/env';
import { createApp } from './app';
import { initFirebase } from './lib/firebase';

function main(): void {
  try {
    initFirebase();
    // eslint-disable-next-line no-console
    console.log('[firebase] Admin SDK initialized');
  } catch (err) {
    // Non-fatal: health checks and validation still work. Firestore-backed
    // routes will return 500 until credentials are provided.
    // eslint-disable-next-line no-console
    console.warn(`[firebase] Not initialized: ${(err as Error).message}`);
  }

  const app = createApp();
  app.listen(env.PORT, () => {
    // eslint-disable-next-line no-console
    console.log(
      `[server] AquaGuard AI API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
    );
  });
}

main();
