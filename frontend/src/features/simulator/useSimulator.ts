import { useSyncExternalStore } from 'react';
import { api } from '../../shared/api/index.ts';
import { createSimulator } from './simulator.ts';

// One instance for the whole app: it keeps running across pages and there can
// never be a second loop.
export const simulator = createSimulator({ send: api.sendReading });
import.meta.hot?.dispose(() => simulator.stop());

export const useSimulator = () => useSyncExternalStore(simulator.subscribe, simulator.getSnapshot);
