import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { FakeFirestore } from './fakeFirestore';

const sentinel = FieldValue.serverTimestamp();

const stamp = (data: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      value instanceof FieldValue && value.isEqual(sentinel) ? Timestamp.now() : value,
    ]),
  );

/** Adds add() and ref.create(), which zone and sensor creation use. */
export class DemoFirestore extends FakeFirestore {
  override collection(name: string) {
    const query = super.collection(name);
    const ref = (id: string) => ({
      ...query.doc(id),
      create: async (data: Record<string, unknown>) => {
        if (this.docs.has(`${name}/${id}`)) {
          throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
        }
        this.docs.set(`${name}/${id}`, stamp(data));
      },
    });
    return {
      ...query,
      doc: ref,
      add: async (data: Record<string, unknown>) => {
        const id = `demo${this.docs.size + 1}`;
        this.docs.set(`${name}/${id}`, stamp(data));
        return ref(id);
      },
    };
  }
}

/** Replaces the Firebase module with this database. Call before loading the app. */
export function useAsFirebase(db: DemoFirestore): void {
  const firebase = require.resolve('../../src/lib/firebase');
  require.cache[firebase] = {
    id: firebase,
    filename: firebase,
    loaded: true,
    exports: {
      getDb: () => db,
      initFirebase: () => {},
      isFirebaseReady: () => true,
      checkFirestoreHealth: async () => ({ ok: true, reason: 'ok' }),
    },
  } as unknown as NodeJS.Module;
}
