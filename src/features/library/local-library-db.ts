export const DB_NAME = "indieground-local-library";
const DB_VERSION = 3;
export const REGISTERED_CATALOG_DB_NAME = "indieground-registered-catalog";
const REGISTERED_CATALOG_DB_VERSION = 1;

export const TRACK_STORE = "tracks";
export const BLOB_STORE = "blobs";
export const LOOP_ANALYSIS_STORE = "loop-analysis";
export const REGISTERED_TRACK_STORE = "registered-tracks";

export const openLocalLibraryDatabase = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(TRACK_STORE)) {
        db.createObjectStore(TRACK_STORE, { keyPath: "track.id" });
      }

      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE);
      }

      if (!db.objectStoreNames.contains(LOOP_ANALYSIS_STORE)) {
        db.createObjectStore(LOOP_ANALYSIS_STORE, { keyPath: "key" });
      }

      if (!db.objectStoreNames.contains(REGISTERED_TRACK_STORE)) {
        db.createObjectStore(REGISTERED_TRACK_STORE, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export const openRegisteredCatalogDatabase = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(REGISTERED_CATALOG_DB_NAME, REGISTERED_CATALOG_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(REGISTERED_TRACK_STORE)) {
        db.createObjectStore(REGISTERED_TRACK_STORE, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
