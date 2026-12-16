import { HttpError } from './httpError';

function codeOf(err: unknown): unknown {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  return (err as { code?: unknown }).code;
}

export function isAlreadyExistsError(err: unknown): boolean {
  const code = codeOf(err);
  return code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS';
}

export function isTransactionConflictError(err: unknown): boolean {
  const code = codeOf(err);
  return code === 10 || code === 'aborted' || code === 'ABORTED';
}

export function isDatabaseUnavailableError(err: unknown): boolean {
  const code = codeOf(err);
  return (
    code === 4 ||
    code === 8 ||
    code === 14 ||
    code === 'deadline-exceeded' ||
    code === 'resource-exhausted' ||
    code === 'unavailable' ||
    code === 'DEADLINE_EXCEEDED' ||
    code === 'RESOURCE_EXHAUSTED' ||
    code === 'UNAVAILABLE'
  );
}

/** FAILED_PRECONDITION has other causes; only index errors mention an index. */
export function isMissingIndexError(err: unknown): boolean {
  const code = codeOf(err);
  if (code !== 9 && code !== 'failed-precondition' && code !== 'FAILED_PRECONDITION') {
    return false;
  }
  const message = (err as { message?: unknown }).message;
  return typeof message === 'string' && /requires? (an |a )?([a-z_-]+ )?index/i.test(message);
}

export function isNotFoundError(err: unknown): boolean {
  const code = codeOf(err);
  return code === 5 || code === 'not-found' || code === 'NOT_FOUND';
}

/**
 * Map infrastructure failures to stable API errors. Unknown errors are
 * re-thrown and handled as a generic internal error by the central handler.
 */
export function mapFirestoreError(err: unknown): never {
  if (err instanceof HttpError) {
    throw err;
  }
  if (isAlreadyExistsError(err)) {
    throw new HttpError(409, 'ALREADY_EXISTS', 'The resource already exists');
  }
  if (isTransactionConflictError(err)) {
    throw new HttpError(
      503,
      'TRANSACTION_CONFLICT',
      'The operation conflicted with a concurrent update; retry the request',
    );
  }
  if (isMissingIndexError(err)) {
    // Server misconfiguration. The raw message holds a console URL with the
    // project id, so it is not forwarded.
    throw new HttpError(
      500,
      'INDEX_CONFIGURATION_REQUIRED',
      'A required database index is not available on the server',
    );
  }
  if (isNotFoundError(err)) {
    // For example the Firestore database has not been created, or a document
    // was deleted while it was being updated.
    throw new HttpError(
      503,
      'DATABASE_RESOURCE_NOT_FOUND',
      'A required database resource was not found',
    );
  }
  if (isDatabaseUnavailableError(err)) {
    throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'The database is unavailable');
  }
  throw err;
}
