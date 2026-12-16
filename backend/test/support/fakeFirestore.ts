/**
 * Minimal in-memory stand-in for the Firestore calls the services make, so unit
 * tests can run the REAL service code. It is NOT a Firestore integration test:
 * transactions are simply serialised, there are no locks, retries or indexes.
 * See test/integration/ for the emulator tests.
 */
type Data = Record<string, unknown>;

function comparable(value: unknown): number {
  return (value as { toMillis(): number }).toMillis();
}

type Filter = [field: string, op: '==' | '>=' | 'in', value: unknown];

/** Supports dotted paths such as `detection.anomalous`. */
function fieldOf(data: Data | undefined, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (value as Data | undefined)?.[key], data);
}

function matches(data: Data | undefined, [field, op, value]: Filter): boolean {
  const actual = fieldOf(data, field);
  if (op === '==') return actual === value;
  if (op === 'in') return (value as unknown[]).includes(actual);
  return actual !== undefined && comparable(actual) >= comparable(value);
}

export class FakeFirestore {
  readonly docs = new Map<string, Data>();
  /** Runs once before the next commit, to simulate a concurrent writer. */
  beforeNextCommit: (() => void) | null = null;
  /** Filters of every query executed, so tests can see which ran. */
  readonly queries: string[] = [];
  /** Set to a field name to make queries filtering on it fail like a missing index. */
  failQueryOn: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  seed(path: string, data: Data): void {
    this.docs.set(path, data);
  }

  ids(collection: string): string[] {
    return [...this.docs.keys()]
      .filter((path) => path.startsWith(`${collection}/`))
      .map((path) => path.slice(collection.length + 1));
  }

  private snapshot(path: string) {
    const data = this.docs.get(path);
    return {
      id: path.slice(path.indexOf('/') + 1),
      ref: this.ref(path),
      exists: data !== undefined,
      data: () => (data === undefined ? undefined : { ...data }),
    };
  }

  private ref(path: string) {
    return {
      id: path.slice(path.indexOf('/') + 1),
      path,
      get: async () => this.snapshot(path),
    };
  }

  private query(
    name: string,
    filters: Filter[],
    order: string | null,
    max: number,
    after: string | null,
  ) {
    return {
      doc: (id: string) => this.ref(`${name}/${id}`),
      where: (field: string, op: '==' | '>=' | 'in', value: unknown) =>
        this.query(name, [...filters, [field, op, value]], order, max, after),
      // Only descending order is used by the services.
      orderBy: (field: string) => this.query(name, filters, field, max, after),
      limit: (n: number) => this.query(name, filters, order, n, after),
      startAfter: (snap: { id: string }) => this.query(name, filters, order, max, snap.id),
      get: async () => {
        if (filters.some(([field]) => field === this.failQueryOn)) {
          throw Object.assign(new Error('The query requires an index.'), { code: 9 });
        }
        this.queries.push(`${name}:${filters.map(([field, op]) => field + op).join(',')}`);
        const sorted = this.ids(name).sort((a, b) => {
          if (!order) return a.localeCompare(b);
          const left = comparable(this.docs.get(`${name}/${a}`)?.[order]);
          const right = comparable(this.docs.get(`${name}/${b}`)?.[order]);
          return right - left || b.localeCompare(a);
        });
        const docs = sorted
          .slice(after ? sorted.indexOf(after) + 1 : 0)
          .filter((id) =>
            filters.every((filter) => matches(this.docs.get(`${name}/${id}`), filter)),
          )
          .slice(0, max)
          .map((id) => this.snapshot(`${name}/${id}`));
        return { docs };
      },
    };
  }

  collection(name: string) {
    return this.query(name, [], null, Number.POSITIVE_INFINITY, null);
  }

  runTransaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const writes: { kind: 'create' | 'set' | 'update'; path: string; data: Data }[] = [];
      const push = (kind: 'create' | 'set' | 'update') => (ref: { path: string }, data: Data) =>
        writes.push({ kind, path: ref.path, data });
      const result = await work({
        get: (target: { get: () => Promise<unknown> }) => target.get(),
        create: push('create'),
        set: push('set'),
        update: push('update'),
      });
      this.beforeNextCommit?.();
      this.beforeNextCommit = null;
      if (writes.some((w) => w.kind === 'create' && this.docs.has(w.path))) {
        throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
      }
      for (const { kind, path, data } of writes) {
        this.docs.set(path, kind === 'update' ? { ...this.docs.get(path), ...data } : { ...data });
      }
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
