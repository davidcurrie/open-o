import type { OEvent } from './lib/types.ts';

const STORE = 'events';
let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('open-o', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => {
      // Android can close the database behind our back. Open it again next time.
      request.result.onclose = () => (database = null);
      resolve(request.result);
    };
    request.onerror = () => {
      database = null;
      reject(request.error);
    };
  });
  return database;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    // Strict: finished means it's really on the disk, even if the battery then dies.
    const tx = db.transaction(STORE, mode, { durability: 'strict' });
    const request = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Could not save'));
  });
}

export const listEvents = () => run<OEvent[]>('readonly', (s) => s.getAll());
export const loadEvent = (id: string) => run<OEvent | undefined>('readonly', (s) => s.get(id));
export const saveEvent = (e: OEvent) => run('readwrite', (s) => s.put(e));
export const removeEvent = (id: string) => run('readwrite', (s) => s.delete(id));
