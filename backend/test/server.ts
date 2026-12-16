import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';

export interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

/**
 * Set env overrides BEFORE loading the app (env is read once at module load),
 * then start a server on an ephemeral port. Each test file runs in its own
 * process, so overrides are isolated. `require` is used deliberately so the
 * CommonJS app module is loaded lazily after the env override.
 */
export async function startServerWithEnv(env: Record<string, string>): Promise<TestServer> {
  Object.assign(process.env, env);
  const { createApp } = require('../src/app') as { createApp: () => Express };
  const app = createApp();
  const server: Server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
