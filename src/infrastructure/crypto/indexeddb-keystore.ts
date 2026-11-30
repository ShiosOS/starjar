import type { KeyStorePort } from "../../application/privacy/crypto-port";

const DB_NAME = "our-points-keystore";
const DB_VERSION = 1;
const STORE_NAME = "keys";

function openKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(new Error("Failed to open IndexedDB keystore."));
    };
  });
}

function readRawRecord(db: IDBDatabase, scope: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(scope);
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(new Error("Failed to read encryption key from IndexedDB."));
    };
  });
}

function writeRawRecord(db: IDBDatabase, scope: string, rawKey: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put(new Uint8Array(rawKey), scope);
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(new Error("Failed to store encryption key in IndexedDB."));
    };
  });
}

function deleteRawRecord(db: IDBDatabase, scope: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.delete(scope);
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(new Error("Failed to delete encryption key from IndexedDB."));
    };
  });
}

export function createIndexedDbKeyStore(): KeyStorePort {
  const memoryFallback = new Map<string, Uint8Array>();

  return {
    async loadKey(scope: string): Promise<Uint8Array | null> {
      try {
        const db = await openKeyDatabase();
        const result = await readRawRecord(db, scope);
        db.close();
        if (result instanceof Uint8Array && result.length === 32) {
          return new Uint8Array(result);
        }
        return null;
      } catch {
        const cached = memoryFallback.get(scope);
        return cached === undefined ? null : new Uint8Array(cached);
      }
    },

    async saveKey(scope: string, rawKey: Uint8Array): Promise<void> {
      memoryFallback.set(scope, new Uint8Array(rawKey));
      try {
        const db = await openKeyDatabase();
        await writeRawRecord(db, scope, rawKey);
        db.close();
      } catch {
        return;
      }
    },

    async clearKey(scope: string): Promise<void> {
      memoryFallback.delete(scope);
      try {
        const db = await openKeyDatabase();
        await deleteRawRecord(db, scope);
        db.close();
      } catch {
        return;
      }
    },
  };
}
