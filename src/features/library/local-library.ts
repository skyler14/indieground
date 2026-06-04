import type { CacheEntry, ImportRouteDraft, Source, SourceConnectionMode, SourceKind, Track, UnifiedTrack } from "../../domain/models";
import { createArtworkBundle } from "../../domain/artwork";
import { mergeUnifiedLibrary } from "../../domain/library";
import { cacheEntries as seedCacheEntries, sources as seedSources, tracks as seedTracks } from "../../domain/mock-data";
import { resolveYouTubeTrackStream } from "../../sources/youtube/youtube-adapter";
import { buildSidecarImageMap, extractImportedTrackMetadata, isLikelySidecarImage } from "./import-artwork";
import { BLOB_STORE, TRACK_STORE, openLocalLibraryDatabase } from "./local-library-db";

const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "webm"]);
const REGISTERED_SOURCE_STORAGE_KEY = "indieground:registered-sources";
const REGISTERED_TRACK_STORAGE_KEY = "indieground:registered-tracks";
const IMPORT_DRAFT_STORAGE_KEY = "indieground:import-drafts";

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

interface RegisteredRemoteSource {
  id: string;
  name: string;
  groupLabel?: string;
  connectionMode: SourceConnectionMode;
  kind: SourceKind;
  location: string;
  online: boolean;
  priority: number;
}

const slugify = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "source";

const buildRegisteredSourceId = (connectionMode: SourceConnectionMode, name: string) => `${connectionMode}:${slugify(name)}`;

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

const buildImportedArtwork = (artist: string, album: string) => createArtworkBundle(album || artist, "#f2c063", "#2a755f");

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

const readJsonStorage = <T>(key: string, fallback: T): T => {
  const raw = window.localStorage.getItem(key);

  if (!raw) {
    return fallback;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    window.localStorage.removeItem(key);
    return fallback;
  }
};

const writeJsonStorage = (key: string, value: unknown) => {
  window.localStorage.setItem(key, JSON.stringify(value));
};

const loadRegisteredSources = () => readJsonStorage<RegisteredRemoteSource[]>(REGISTERED_SOURCE_STORAGE_KEY, []);
const saveRegisteredSources = (sources: RegisteredRemoteSource[]) => writeJsonStorage(REGISTERED_SOURCE_STORAGE_KEY, sources);
const loadRegisteredTracks = () => readJsonStorage<Track[]>(REGISTERED_TRACK_STORAGE_KEY, []);
const saveRegisteredTracks = (tracks: Track[]) => writeJsonStorage(REGISTERED_TRACK_STORAGE_KEY, tracks);

const loadImportDrafts = () => readJsonStorage<ImportRouteDraft[]>(IMPORT_DRAFT_STORAGE_KEY, []);
const saveImportDrafts = (drafts: ImportRouteDraft[]) => writeJsonStorage(IMPORT_DRAFT_STORAGE_KEY, drafts);

const loadImportedTracks = async () => {
  const db = await openLocalLibraryDatabase();
  const records = await listStoredTrackRecords(db);
  db.close();
  return records.map(
    (record) =>
      ({
        ...record.track,
        streamUrl: "",
        artworkUrl: record.track.artworkUrl || buildImportedArtwork(record.track.artist, record.track.album).artworkUrl,
      }) satisfies Track,
  );
};

const findRegisteredTrack = (trackId: string) => loadRegisteredTracks().find((track) => track.id === trackId);

const resolveImportedTrackStream = async (trackId: string) => {
  const db = await openLocalLibraryDatabase();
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

const resolveDynamicTrackStream = async (trackId: string) => {
  const track = findRegisteredTrack(trackId);

  if (!track?.streamResolver) {
    throw new Error(`Dynamic stream resolver missing for: ${trackId}`);
  }

  switch (track.streamResolver) {
    case "youtube":
      return resolveYouTubeTrackStream(track);
    default:
      throw new Error(`Unsupported stream resolver for: ${trackId}`);
  }
};

const resolveImportedTrackBlob = async (trackId: string) => {
  const db = await openLocalLibraryDatabase();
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

  return blob;
};

const storeImportedFiles = async (files: File[]) => {
  const db = await openLocalLibraryDatabase();
  const existingRecords = await listStoredTrackRecords(db);
  const existingHashes = new Set(existingRecords.map((record) => record.track.contentHash).filter(Boolean));
  const audioFiles = files.filter(isAudioFile);
  const sidecarImages = buildSidecarImageMap(files);
  const preparedImports: PreparedImport[] = [];

  let added = 0;
  let ignored = files.filter((file) => !isAudioFile(file) && !isLikelySidecarImage(file)).length;
  let skipped = 0;

  for (const file of audioFiles) {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    const contentHash = `sha256:${hex(digest)}`;

    if (existingHashes.has(contentHash)) {
      skipped += 1;
      continue;
    }

    const inferred = splitName(file.name);
    const parsedMetadata = await extractImportedTrackMetadata(file, sidecarImages);
    const artist = parsedMetadata.artist?.trim() || inferred.artist;
    const title = parsedMetadata.title?.trim() || inferred.title;
    const album = parsedMetadata.album?.trim() || deriveAlbum(file);
    const duration = parsedMetadata.durationSeconds && parsedMetadata.durationSeconds > 0
      ? parsedMetadata.durationSeconds
      : await readDuration(file);
    const blobKey = crypto.randomUUID();
    const trackId = `import-${blobKey}`;
    const relativePath = (file as FileWithRelativePath).webkitRelativePath ?? file.name;
    const generatedArtwork = buildImportedArtwork(artist, album);

    preparedImports.push({
      blobKey,
      file,
      track: {
        id: trackId,
        title,
        artist,
        album,
        duration,
        artworkUrl: parsedMetadata.artwork?.artworkUrl ?? generatedArtwork.artworkUrl,
        artworkThumbUrl: parsedMetadata.artwork?.artworkThumbUrl ?? generatedArtwork.artworkThumbUrl,
        artworkMimeType: parsedMetadata.artwork?.artworkMimeType ?? generatedArtwork.artworkMimeType,
        artworkSource: parsedMetadata.artwork?.artworkSource ?? generatedArtwork.artworkSource,
        artworkTheme: parsedMetadata.artwork?.artworkTheme ?? generatedArtwork.artworkTheme,
        streamUrl: "",
        sourceId: LOCAL_IMPORT_SOURCE_ID,
        contentHash,
        year: parsedMetadata.year,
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
  mergeUnifiedLibrary([...importedTracks, ...loadRegisteredTracks(), ...seedTracks], [...baseSources, ...loadRegisteredSources()]);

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
    const registeredSources = loadRegisteredSources();
    const importDrafts = loadImportDrafts();
    return {
      importDrafts,
      importedTracks,
      registeredSources,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: [...baseSources, ...registeredSources],
    };
  },
  async resolveTrackStream(trackId: string) {
    const registeredTrack = findRegisteredTrack(trackId);

    if (registeredTrack?.streamResolver) {
      return resolveDynamicTrackStream(trackId);
    }

    return resolveImportedTrackStream(trackId);
  },
  async resolveTrackBlob(trackId: string) {
    return resolveImportedTrackBlob(trackId);
  },
  async importFiles(files: File[]) {
    const summary = await storeImportedFiles(files);
    const importedTracks = await loadImportedTracks();
    const drafts = loadImportDrafts();
    const nextDrafts = [
      {
        id: crypto.randomUUID(),
        kind: files.some((file) => (file as FileWithRelativePath).webkitRelativePath) ? "local-folder" : "local-files",
        label: files.some((file) => (file as FileWithRelativePath).webkitRelativePath) ? "Local folder import" : "Local file import",
        target: files.some((file) => (file as FileWithRelativePath).webkitRelativePath)
          ? ((files[0] as FileWithRelativePath).webkitRelativePath?.split("/")[0] ?? `${files.length} files`)
          : `${files.length} file${files.length === 1 ? "" : "s"}`,
        description: `Imported ${summary.added} track${summary.added === 1 ? "" : "s"} into browser storage`,
        status: "imported",
        createdAt: new Date().toISOString(),
      } satisfies ImportRouteDraft,
      ...drafts,
    ].slice(0, 18);
    saveImportDrafts(nextDrafts);
    return {
      ...summary,
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: loadRegisteredSources(),
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: [...baseSources, ...loadRegisteredSources()],
    };
  },
  async registerRemoteSource(input: {
    connectionMode: SourceConnectionMode;
    kind: SourceKind;
    location: string;
    name: string;
  }) {
    const existingSources = loadRegisteredSources();
    const sourceId = buildRegisteredSourceId(input.connectionMode, input.name);
    const nextSource: RegisteredRemoteSource = {
      id: sourceId,
      name: input.name,
      kind: input.kind,
      connectionMode: input.connectionMode,
      location: input.location,
      online: true,
      priority: 10 + existingSources.length,
    };
    const nextSources = existingSources.some((source) => source.id === sourceId)
      ? existingSources.map((source) => (source.id === sourceId ? { ...source, ...nextSource } : source))
      : [nextSource, ...existingSources];
    saveRegisteredSources(nextSources);

    const drafts = loadImportDrafts();
    const nextDrafts = [
      {
        id: crypto.randomUUID(),
        kind: input.connectionMode === "remote-filesystem" ? "remote-root" : "manifest-url",
        label: input.name,
        target: input.location,
        description:
          input.connectionMode === "remote-filesystem"
            ? "Registered as a remote library root. No media bytes fetched yet."
            : "Registered as a manifest route. No media bytes fetched yet.",
        status: "registered",
        createdAt: new Date().toISOString(),
      } satisfies ImportRouteDraft,
      ...drafts,
    ].slice(0, 18);
    saveImportDrafts(nextDrafts);

    const importedTracks = await loadImportedTracks();
    return {
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: nextSources,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async registerResolvedSourceTracks(input: {
    draft: ImportRouteDraft;
    source: Source;
    tracks: Track[];
  }) {
    const existingSources = loadRegisteredSources();
    const existingTracks = loadRegisteredTracks();
    const nextSources = existingSources.some((source) => source.id === input.source.id)
      ? existingSources.map((source) => (source.id === input.source.id ? input.source : source))
      : [input.source, ...existingSources];
    const nextTracksById = new Map(existingTracks.map((track) => [track.id, track]));

    for (const track of input.tracks) {
      nextTracksById.set(track.id, track);
    }

    const nextTracks = [...nextTracksById.values()];
    saveRegisteredSources(nextSources);
    saveRegisteredTracks(nextTracks);

    const drafts = loadImportDrafts();
    const nextDrafts = [input.draft, ...drafts.filter((draft) => draft.id !== input.draft.id)].slice(0, 18);
    saveImportDrafts(nextDrafts);

    const importedTracks = await loadImportedTracks();
    return {
      added: input.tracks.length,
      ignored: 0,
      skipped: 0,
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: nextSources,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async updateRegisteredSource(input: { sourceId: string; name: string }) {
    const existingSources = loadRegisteredSources();
    const source = existingSources.find((entry) => entry.id === input.sourceId);

    if (!source) {
      throw new Error(`Registered source not found: ${input.sourceId}`);
    }

    const nextSourceId = buildRegisteredSourceId(source.connectionMode, input.name);
    const nextSources = existingSources
      .filter((entry) => entry.id !== input.sourceId && entry.id !== nextSourceId)
      .concat({
        ...source,
        id: nextSourceId,
        name: input.name,
      });

    const nextTracks = loadRegisteredTracks().map((track) =>
      track.sourceId === input.sourceId ? { ...track, sourceId: nextSourceId } : track,
    );

    saveRegisteredSources(nextSources);
    saveRegisteredTracks(nextTracks);

    const importedTracks = await loadImportedTracks();
    return {
      importDrafts: loadImportDrafts(),
      importedTracks,
      registeredSources: nextSources,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async removeRegisteredSource(sourceId: string) {
    const nextSources = loadRegisteredSources().filter((source) => source.id !== sourceId);
    const nextTracks = loadRegisteredTracks().filter((track) => track.sourceId !== sourceId);
    saveRegisteredSources(nextSources);
    saveRegisteredTracks(nextTracks);

    const nextDrafts = loadImportDrafts().filter((draft) => {
      const targetSource = nextSources.find((source) => source.location === draft.target || source.name === draft.label);
      return Boolean(targetSource) || draft.status !== "imported";
    });
    saveImportDrafts(nextDrafts);

    const importedTracks = await loadImportedTracks();
    return {
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: nextSources,
      unifiedTracks: buildUnifiedTracks(importedTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
};
