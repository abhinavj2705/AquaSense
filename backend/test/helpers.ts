import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, type AppServices } from '../src/app';
import { asSuperAdmin } from './support/testAuth';

export interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

/** Start the Express app on an ephemeral port for black-box HTTP tests. */
export async function startTestServer(services: AppServices = {}): Promise<TestServer> {
  const app = createApp({ authenticate: asSuperAdmin, ...services });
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
