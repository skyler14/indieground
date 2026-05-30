import type { CacheEntry, Source, Track, UnifiedTrack } from "../../domain/models";
import { createArtwork } from "../../domain/artwork";
import { mergeUnifiedLibrary } from "../../domain/library";
import { cacheEntries as seedCacheEntries, sources as seedSources, tracks as seedTracks } from "../../domain/mock-data";

const DB_NAME = "indieground-local-library";
const DB_VERSION = 1;
const TRACK_STORE = "tracks";
const BLOB_STORE = "blobs";
const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "webm"]);

export const LOCAL_IMPORT_SOURCE_ID = "local-import-device";

type FileWithRelativePath = File & {
  webkitRelativePath?: string;
};

interface StoredTrackRecord {
  track: Track;
  blobKey: string;
}

interface ImportSummary {
  added: number;
  ignored: number;
  skipped: number;
}

interface PreparedImport {
  blobKey: string;
  file: File;
  track: Track;
}

const requestToPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const transactionDone = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });

const openDatabase = () =>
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
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const readDuration = (file: File) =>
  new Promise<number>((resolve) => {
    const audio = document.createElement("audio");
    const url = URL.createObjectURL(file);

    const cleanup = () => {
      URL.revokeObjectURL(url);
      audio.removeAttribute("src");
      audio.load();
    };

    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0;
      cleanup();
      resolve(duration);
    };
    audio.onerror = () => {
      cleanup();
      resolve(0);
    };
    audio.src = url;
  });

const splitName = (input: string) => {
  const cleaned = input.replace(/\.[^.]+$/, "");
  const pair = cleaned.split(" - ");

  if (pair.length >= 2) {
    return {
      artist: pair[0].trim() || "Unknown Artist",
      title: pair.slice(1).join(" - ").trim() || cleaned,
    };
  }

  return {
    artist: "Unknown Artist",
    title: cleaned,
  };
};

const deriveAlbum = (file: File) => {
  const relativePath = (file as FileWithRelativePath).webkitRelativePath ?? "";
  const parts = relativePath.split("/").filter(Boolean);

  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }

  return "Imported Tracks";
};

const buildImportedArtwork = (artist: string, album: string) => createArtwork(album || artist, "#f2c063", "#2a755f");

const isAudioFile = (file: File) => {
  if (file.type.startsWith("audio/")) {
    return true;
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return AUDIO_EXTENSIONS.has(extension);
};

const listStoredTrackRecords = async (db: IDBDatabase) => {
  const transaction = db.transaction(TRACK_STORE, "readonly");
  const store = transaction.objectStore(TRACK_STORE);
  const records = await requestToPromise(store.getAll() as IDBRequest<StoredTrackRecord[]>);
  await transactionDone(transaction);
  return records;
};

const loadImportedTracks = async () => {
  const db = await openDatabase();
  const records = await listStoredTrackRecords(db);
  db.close();
  return records.map(
    (record) =>
      ({
        ...record.track,
        streamUrl: "",
        artworkUrl: record.track.artworkUrl || buildImportedArtwork(record.track.artist, record.track.album),
      }) satisfies Track,
  );
};

const resolveImportedTrackStream = async (trackId: string) => {
  const db = await openDatabase();
  const trackTransaction = db.transaction(TRACK_STORE, "readonly");
  const trackStore = trackTransaction.objectStore(TRACK_STORE);
  const record = await requestToPromise(trackStore.get(trackId) as IDBRequest<StoredTrackRecord | undefined>);
  await transactionDone(trackTransaction);

  if (!record) {
    db.close();
    throw new Error(`Imported track not found: ${trackId}`);
  }

  const blobTransaction = db.transaction(BLOB_STORE, "readonly");
  const blobStore = blobTransaction.objectStore(BLOB_STORE);
  const blob = await requestToPromise(blobStore.get(record.blobKey) as IDBRequest<Blob | undefined>);
  await transactionDone(blobTransaction);
  db.close();

  if (!blob) {
    throw new Error(`Imported audio payload missing for: ${trackId}`);
  }

  return URL.createObjectURL(blob);
};

const storeImportedFiles = async (files: File[]) => {
  const db = await openDatabase();
  const existingRecords = await listStoredTrackRecords(db);
  const existingHashes = new Set(existingRecords.map((record) => record.track.contentHash).filter(Boolean));
  const audioFiles = files.filter(isAudioFile);
  const preparedImports: PreparedImport[] = [];

  let added = 0;
  let ignored = files.length - audioFiles.length;
  let skipped = 0;

  for (const file of audioFiles) {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    const contentHash = `sha256:${hex(digest)}`;

    if (existingHashes.has(contentHash)) {
      skipped += 1;
      continue;
    }

    const { artist, title } = splitName(file.name);
    const album = deriveAlbum(file);
    const duration = await readDuration(file);
    const blobKey = crypto.randomUUID();
    const trackId = `import-${blobKey}`;
    const relativePath = (file as FileWithRelativePath).webkitRelativePath ?? file.name;

    preparedImports.push({
      blobKey,
      file,
      track: {
        id: trackId,
        title,
        artist,
        album,
        duration,
      artworkUrl: buildImportedArtwork(artist, album),
      streamUrl: "",
      sourceId: LOCAL_IMPORT_SOURCE_ID,
      contentHash,
      byteSizeMb: Number((file.size / (1024 * 1024)).toFixed(2)),
      mimeType: file.type || "audio/mpeg",
      fileName: file.name,
      relativePath,
      importedAt: new Date().toISOString(),
      localOnly: true,
        tags: ["imported"],
      },
    });
    existingHashes.add(contentHash);
  }

  const transaction = db.transaction([TRACK_STORE, BLOB_STORE], "readwrite");
  const trackStore = transaction.objectStore(TRACK_STORE);
  const blobStore = transaction.objectStore(BLOB_STORE);

  for (const prepared of preparedImports) {
    trackStore.put({ track: prepared.track, blobKey: prepared.blobKey } satisfies StoredTrackRecord);
    blobStore.put(prepared.file, prepared.blobKey);
    added += 1;
  }

  await transactionDone(transaction);
  db.close();
  return { added, ignored, skipped } satisfies ImportSummary;
};

export const baseSources: Source[] = [
  {
    id: LOCAL_IMPORT_SOURCE_ID,
    name: "Imported From This Device",
    kind: "local-import",
    connectionMode: "browser-copy",
    location: "IndexedDB media store",
    online: true,
    priority: 0,
  },
  ...seedSources,
];

export const buildUnifiedTracks = (importedTracks: Track[]): UnifiedTrack[] =>
  mergeUnifiedLibrary([...importedTracks, ...seedTracks], baseSources);

export const buildCacheEntries = (importedTracks: Track[], pinnedTrackIds: string[]): CacheEntry[] => {
  const importedEntries = importedTracks.map(
    (track) =>
      ({
        trackId: track.id,
        sourceId: track.sourceId,
        sizeMb: track.byteSizeMb ?? 0,
        pinned: pinnedTrackIds.includes(track.id),
        lastAccessedAt: track.importedAt ?? new Date().toISOString(),
      }) satisfies CacheEntry,
  );

  return [...importedEntries, ...seedCacheEntries.map((entry) => ({ ...entry, pinned: pinnedTrackIds.includes(entry.trackId) || entry.pinned }))];
};

export const localLibraryStore = {
  async load() {
    const importedTracks = await loadImportedTracks();
    return {
      importedTracks,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: baseSources,
    };
  },
  async resolveTrackStream(trackId: string) {
    return resolveImportedTrackStream(trackId);
  },
  async importFiles(files: File[]) {
    const summary = await storeImportedFiles(files);
    const importedTracks = await loadImportedTracks();
    return {
      ...summary,
      importedTracks,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: baseSources,
    };
  },
};
