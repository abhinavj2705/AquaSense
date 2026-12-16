import { env } from './config/env';
import { createApp } from './app';
import { initFirebase } from './lib/firebase';

function main(): void {
  try {
    initFirebase();
    // eslint-disable-next-line no-console
    console.log('[firebase] Admin SDK initialized');
  } catch (err) {
    // Never print credentials or credential contents.
    const name = err instanceof Error ? err.name : 'Error';
    const message = err instanceof Error ? err.message : 'unknown error';

    if (env.NODE_ENV === 'production') {
      // eslint-disable-next-line no-console
      console.error(`[firebase] initialization failed (${name}); refusing to start in production.`);
      process.exit(1);
    }

    // Development only: run degraded so local work and tests can continue.
    // eslint-disable-next-line no-console
    console.warn(
      `[firebase] not initialized (${name}): ${message}. Running in degraded mode (development only).`,
    );
  }

  const app = createApp();
  app.listen(env.PORT, env.HOST, (error?: Error) => {
    // Express 5 reports a failed listen (port in use) to this callback.
    if (error) {
      // eslint-disable-next-line no-console
      console.error(`[server] could not listen on ${env.HOST}:${env.PORT}: ${error.message}`);
      process.exit(1);
    }
    // eslint-disable-next-line no-console
    console.log(
      `[server] AquaGuard AI API listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`,
    );
  });
}

main();
