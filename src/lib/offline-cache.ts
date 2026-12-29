const DB_NAME = "listening_index_offline_v1";
const STORE_NAME = "snapshots";

function openSnapshotDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflineSnapshot<T>(key: string, payload: T): Promise<void> {
  const record = { savedAt: new Date().toISOString(), payload };
  const db = await openSnapshotDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return;
    } catch {
      // Fallback below
    }
  }
  try {
    window.localStorage.setItem(`li_offline_${key}`, JSON.stringify(record));
  } catch {
    // Ignore quota errors
  }
}

export async function loadOfflineSnapshot<T>(key: string): Promise<{ savedAt: string; payload: T } | null> {
  const db = await openSnapshotDb();
  if (db) {
    try {
      const res = await new Promise<{ savedAt: string; payload: T } | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as { savedAt: string; payload: T }) ?? null);
        req.onerror = () => resolve(null);
      });
      if (res) return res;
    } catch {
      // Fallback below
    }
  }
  try {
    const raw = window.localStorage.getItem(`li_offline_${key}`);
    return raw ? (JSON.parse(raw) as { savedAt: string; payload: T }) : null;
  } catch {
    return null;
  }
}
