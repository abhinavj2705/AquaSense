/** Attachment upload (with progress) and authorised download. Browser only. */
import { getToken } from '../../features/auth/session.ts';

const BASE = `${(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')}/api/complaints`;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const ACCEPTED = 'image/jpeg,image/png,image/webp,application/pdf';

const messageOf = (text: string) => {
  try {
    return (JSON.parse(text) as { error: { message: string } }).error.message;
  } catch {
    return 'The server did not answer';
  }
};

export async function uploadFile(complaintId: string, file: File, onProgress: (percent: number) => void) {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 5 MB`);
  const token = await getToken();
  // XMLHttpRequest, because fetch cannot report upload progress.
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `${BASE}/${encodeURIComponent(complaintId)}/files`);
    request.setRequestHeader('authorization', `Bearer ${token}`);
    request.setRequestHeader('content-type', file.type || 'application/octet-stream');
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    request.onload = () =>
      request.status === 201 ? resolve() : reject(new Error(messageOf(request.responseText)));
    request.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    request.send(file);
  });
}

/** Fetched with the token, so there is never a public link to a file. */
export async function downloadFile(complaintId: string, fileId: string, name: string) {
  const response = await fetch(`${BASE}/${encodeURIComponent(complaintId)}/files/${fileId}`, {
    headers: { authorization: `Bearer ${await getToken()}` },
  });
  if (!response.ok) throw new Error(messageOf(await response.text()));
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}
