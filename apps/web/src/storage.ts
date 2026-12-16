import { ENGINE_VERSION } from '../../../packages/simulator/src/profile.js';
import type { SavedRun } from '../../../packages/session/src/index.js';
export interface StoredRun { id: string; savedAt: string; run: SavedRun }
// Isolate incompatible engine recordings; never overwrite the v0.1 browser store.
const DB = `kafka-flight-lab-engine-${ENGINE_VERSION}`;
let connection: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('runs', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error ?? new Error('Browser storage unavailable. Use Export instead.')); };
    request.onblocked = () => { connection = null; reject(new Error('Storage upgrade blocked by another tab. Close it and retry.')); };
  });
  return connection;
}
export async function storeRun(run: SavedRun, id = 'checkpoint'): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('runs', 'readwrite');
    tx.objectStore('runs').put({ id, savedAt: new Date().toISOString(), run } satisfies StoredRun);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save. Storage may be full. Export the run instead.'));
    tx.onabort = () => reject(tx.error ?? new Error('Save was interrupted.'));
  });
}
export async function readRun(id = 'checkpoint'): Promise<StoredRun | null> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('runs', 'readonly');
    const request = tx.objectStore('runs').get(id);
    request.onsuccess = () => resolve((request.result as StoredRun | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error('Could not load the saved run.'));
  });
}
