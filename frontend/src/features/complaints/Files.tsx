import { useState } from 'react';
import { ACCEPTED, downloadFile, uploadFile } from '../../shared/api/files.ts';
import type { Complaint } from '../../shared/api/types.ts';

const KINDS = { report: 'From the citizen', repair: 'Repair photo', document: 'Document' };

/** Attachments of one complaint. `add` is the upload label, when uploading is allowed. */
export function Files({ complaint, add, onUploaded }: { complaint: Complaint; add?: string; onUploaded?: () => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const files = complaint.files ?? [];

  async function run(work: () => Promise<void>) {
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setProgress(null);
    }
  }

  if (!files.length && !add) return null;
  return (
    <div className="files">
      {files.map((f) => (
        <button key={f.id} className="file" onClick={() => run(() => downloadFile(complaint.id, f.id, f.name))}>
          {KINDS[f.kind]} · {f.name} · {Math.max(1, Math.round(f.size / 1024))} KB
        </button>
      ))}
      {add && (
        <label className="field">
          <span>{add} (JPEG, PNG, WebP or PDF, up to 5 MB)</span>
          <input
            type="file"
            accept={ACCEPTED}
            disabled={progress !== null}
            onChange={(e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              void run(async () => {
                setProgress(0);
                await uploadFile(complaint.id, file, setProgress);
                input.value = '';
                onUploaded?.();
              });
            }}
          />
        </label>
      )}
      {progress !== null && <p role="status"><progress max={100} value={progress} /> Uploading {progress}%</p>}
      {error && <p className="notice critical" role="alert">{error}</p>}
    </div>
  );
}
