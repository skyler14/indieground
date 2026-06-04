const DB_NAME = "indieground-local-library";
const DB_VERSION = 2;

export const TRACK_STORE = "tracks";
export const BLOB_STORE = "blobs";
export const LOOP_ANALYSIS_STORE = "loop-analysis";

export const openLocalLibraryDatabase = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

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
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
