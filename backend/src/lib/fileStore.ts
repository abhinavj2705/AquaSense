/** Where attachment bytes live. Records keep only metadata and the object key. */
import { AwsClient } from 'aws4fetch';
import { env } from '../config/env';
import { HttpError } from '../utils/httpError';

export interface FileStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
}

const failed = () => new HttpError(502, 'STORAGE_ERROR', 'File storage did not accept the request');

export interface R2Settings {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Cloudflare R2 through its S3-compatible API. The bucket stays private. */
export function createR2Store(settings: R2Settings): FileStore {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    service: 's3',
    region: 'auto',
  });
  const url = (key: string) =>
    `${settings.endpoint.replace(/\/$/, '')}/${settings.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;

  return {
    async put(key, body, contentType) {
      const response = await client
        .fetch(url(key), { method: 'PUT', body: new Uint8Array(body), headers: { 'content-type': contentType } })
        .catch(() => null);
      if (!response?.ok) throw failed();
    },
    async get(key) {
      const response = await client.fetch(url(key)).catch(() => null);
      if (!response?.ok) throw failed();
      return Buffer.from(await response.arrayBuffer());
    },
  };
}

/** The configured store, or null: uploads are then refused, never faked. */
export function storeFromEnv(): FileStore | null {
  const { R2_ACCOUNT_ID, R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env;
  const endpoint =
    R2_ENDPOINT ?? (R2_ACCOUNT_ID ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined);
  if (!endpoint || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  return createR2Store({
    endpoint,
    bucket: R2_BUCKET,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  });
}
