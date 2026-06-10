import type { CacheEntry, ImportRouteDraft, Source, SourceConnectionMode, SourceKind, Track, UnifiedTrack } from "../../domain/models";
import { createArtworkBundle } from "../../domain/artwork";
import { mergeUnifiedLibrary } from "../../domain/library";
import { cacheEntries as seedCacheEntries, sources as seedSources, tracks as seedTracks } from "../../domain/mock-data";
import { resolveYouTubeTrackStream } from "../../sources/youtube/youtube-adapter";
import { buildSidecarImageMap, extractImportedTrackMetadata, isLikelySidecarImage } from "./import-artwork";
import {
  BLOB_STORE,
  REGISTERED_TRACK_STORE,
  TRACK_STORE,
  openLocalLibraryDatabase,
  openRegisteredCatalogDatabase,
} from "./local-library-db";

const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "webm"]);
const REGISTERED_SOURCE_STORAGE_KEY = "indieground:registered-sources";
const IMPORT_DRAFT_STORAGE_KEY = "indieground:import-drafts";
const SOURCE_ISSUE_STORAGE_KEY = "indieground:source-playback-issues";
const TRACK_STREAM_BINDING_STORAGE_KEY = "indieground:track-stream-bindings";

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
  streamBaseUrl?: string;
  streamBaseUrls?: string[];
  online: boolean;
  priority: number;
}

export interface SourcePlaybackIssue {
  id: string;
  sourceId: string;
  trackId: string;
  message: string;
  failedUrl: string;
  relativePath?: string;
  occurredAt: string;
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

const describeStorageError = (error: unknown) => {
  if (error instanceof DOMException) {
    return `${error.name}${error.message ? `: ${error.message}` : ""}`;
  }

  return error instanceof Error ? error.message : String(error);
};

const runStoragePhase = async <T>(label: string, operation: () => Promise<T>) => {
  try {
    return await operation();
  } catch (error) {
    throw new Error(`${label} failed: ${describeStorageError(error)}`, { cause: error });
  }
};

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
const loadImportDrafts = () => readJsonStorage<ImportRouteDraft[]>(IMPORT_DRAFT_STORAGE_KEY, []);
const saveImportDrafts = (drafts: ImportRouteDraft[]) => writeJsonStorage(IMPORT_DRAFT_STORAGE_KEY, drafts);
const loadSourceIssues = () => readJsonStorage<SourcePlaybackIssue[]>(SOURCE_ISSUE_STORAGE_KEY, []);
const saveSourceIssues = (issues: SourcePlaybackIssue[]) => writeJsonStorage(SOURCE_ISSUE_STORAGE_KEY, issues);
const loadTrackStreamBindings = () => readJsonStorage<Record<string, string>>(TRACK_STREAM_BINDING_STORAGE_KEY, {});
const saveTrackStreamBindings = (bindings: Record<string, string>) => writeJsonStorage(TRACK_STREAM_BINDING_STORAGE_KEY, bindings);

const removeTrackStreamBindings = (trackIds: string[]) => {
  if (!trackIds.length) {
    return;
  }

  const bindings = loadTrackStreamBindings();
  let changed = false;

  for (const trackId of trackIds) {
    if (bindings[trackId]) {
      delete bindings[trackId];
      changed = true;
    }
  }

  if (changed) {
    saveTrackStreamBindings(bindings);
  }
};

const pruneTrackStreamBindings = (validTrackIds: ReadonlySet<string>) => {
  const bindings = loadTrackStreamBindings();
  let changed = false;

  for (const trackId of Object.keys(bindings)) {
    if (!validTrackIds.has(trackId)) {
      delete bindings[trackId];
      changed = true;
    }
  }

  if (changed) {
    saveTrackStreamBindings(bindings);
  }
};

const encodePath = (segments: string[]) => segments.map((segment) => encodeURIComponent(segment)).join("/");

const normalizeBaseUrl = (value: string) => {
  const trimmed = value.trim();

  if (!trimmed) {
    return "";
  }

  try {
    const url = new URL(trimmed);
    return url.toString();
  } catch {
    return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
  }
};

const uniqueBaseUrls = (values: Array<string | undefined>) => {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    const normalized = value ? normalizeBaseUrl(value) : "";

    if (!normalized || seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    result.push(normalized);
  }

  return result;
};

const buildTrackUrlForBase = (track: Track, baseUrl: string) => {
  if (!track.relativePath) {
    return "";
  }

  return new URL(encodePath(track.relativePath.split("/").filter(Boolean)), baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).toString();
};

const resolveTrackUrlsFromSource = (track: Track, source?: Source) => {
  if (track.relativePath) {
    const bindings = loadTrackStreamBindings();
    const baseUrls = uniqueBaseUrls([
      bindings[track.id],
      source?.streamBaseUrl,
      ...(source?.streamBaseUrls ?? []),
      track.streamUrl ? undefined : source?.location,
    ]);
    const urls = baseUrls.map((baseUrl) => buildTrackUrlForBase(track, baseUrl)).filter(Boolean);

    if (urls.length) {
      return urls;
    }
  }

  return track.streamUrl ? [track.streamUrl] : [];
};

const migrateLegacyRegisteredTracks = async (db: IDBDatabase) => {
  const legacyRaw = window.localStorage.getItem("indieground:registered-tracks");

  if (!legacyRaw) {
    return;
  }

  let legacyTracks: Track[] = [];

  try {
    legacyTracks = JSON.parse(legacyRaw) as Track[];
  } catch {
    window.localStorage.removeItem("indieground:registered-tracks");
    return;
  }

  if (!legacyTracks.length) {
    window.localStorage.removeItem("indieground:registered-tracks");
    return;
  }

  const transaction = db.transaction(REGISTERED_TRACK_STORE, "readwrite");
  const store = transaction.objectStore(REGISTERED_TRACK_STORE);

  for (const track of legacyTracks) {
    store.put(track);
  }

  await transactionDone(transaction);
  window.localStorage.removeItem("indieground:registered-tracks");
};

const loadRegisteredTracks = async () => {
  const db = await openRegisteredCatalogDatabase();
  await migrateLegacyRegisteredTracks(db);
  const transaction = db.transaction(REGISTERED_TRACK_STORE, "readonly");
  const store = transaction.objectStore(REGISTERED_TRACK_STORE);
  const tracks = await requestToPromise(store.getAll() as IDBRequest<Track[]>);
  await transactionDone(transaction);
  db.close();
  return tracks;
};

const saveRegisteredTracks = async (tracks: Track[]) => {
  const db = await openRegisteredCatalogDatabase();

  try {
    const clearTransaction = db.transaction(REGISTERED_TRACK_STORE, "readwrite");
    clearTransaction.objectStore(REGISTERED_TRACK_STORE).clear();
    await transactionDone(clearTransaction);

    for (let start = 0; start < tracks.length; start += 1_000) {
      const transaction = db.transaction(REGISTERED_TRACK_STORE, "readwrite");
      const store = transaction.objectStore(REGISTERED_TRACK_STORE);

      for (const track of tracks.slice(start, start + 1_000)) {
        store.put(track);
      }

      await transactionDone(transaction);
    }
  } finally {
    db.close();
  }
};

const writeRegisteredTrackBatch = async (db: IDBDatabase, tracks: Track[], start: number, size: number) => {
  const transaction = db.transaction(REGISTERED_TRACK_STORE, "readwrite");
  const store = transaction.objectStore(REGISTERED_TRACK_STORE);
  let recordError: DOMException | null = null;

  for (const track of tracks.slice(start, start + size)) {
    const request = store.put(track);
    request.onerror = () => {
      recordError = request.error;
    };
  }

  try {
    await transactionDone(transaction);
  } catch (error) {
    throw new Error(
      `Registered-track batch ${start + 1}-${Math.min(start + size, tracks.length)} failed (${describeStorageError(recordError ?? error)}).`,
      { cause: error },
    );
  }
};

const upsertRegisteredTracks = async (tracks: Track[]) => {
  const db = await openRegisteredCatalogDatabase();

  try {
    let start = 0;
    let batchSize = 500;

    while (start < tracks.length) {
      try {
        await writeRegisteredTrackBatch(db, tracks, start, batchSize);
        start += batchSize;
      } catch (error) {
        if (batchSize <= 25) {
          throw error;
        }

        batchSize = Math.max(25, Math.floor(batchSize / 2));
      }
    }
  } finally {
    db.close();
  }
};

const deleteRegisteredTracks = async (trackIds: string[]) => {
  if (!trackIds.length) {
    return;
  }

  const db = await openRegisteredCatalogDatabase();

  try {
    for (let start = 0; start < trackIds.length; start += 500) {
      const transaction = db.transaction(REGISTERED_TRACK_STORE, "readwrite");
      const store = transaction.objectStore(REGISTERED_TRACK_STORE);

      for (const trackId of trackIds.slice(start, start + 500)) {
        store.delete(trackId);
      }

      await transactionDone(transaction);
    }
  } finally {
    db.close();
  }
};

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

const findRegisteredTrack = async (trackId: string) => {
  const db = await openRegisteredCatalogDatabase();
  await migrateLegacyRegisteredTracks(db);
  const transaction = db.transaction(REGISTERED_TRACK_STORE, "readonly");
  const store = transaction.objectStore(REGISTERED_TRACK_STORE);
  const track = await requestToPromise(store.get(trackId) as IDBRequest<Track | undefined>);
  await transactionDone(transaction);
  db.close();
  return track;
};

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
  const track = await findRegisteredTrack(trackId);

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
        albumArtist: parsedMetadata.albumArtist,
        genres: parsedMetadata.genres,
        composer: parsedMetadata.composer,
        trackNumber: parsedMetadata.trackNumber,
        discNumber: parsedMetadata.discNumber,
        bpm: parsedMetadata.bpm,
        bitrateKbps: parsedMetadata.bitrateKbps,
        sampleRateHz: parsedMetadata.sampleRateHz,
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

export const buildUnifiedTracks = (importedTracks: Track[], registeredTracks: Track[]): UnifiedTrack[] =>
  mergeUnifiedLibrary([...importedTracks, ...registeredTracks, ...seedTracks], [...baseSources, ...loadRegisteredSources()]);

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
    const registeredTracks = await loadRegisteredTracks();
    pruneTrackStreamBindings(new Set([...importedTracks, ...registeredTracks].map((track) => track.id)));
    const registeredSources = loadRegisteredSources();
    const importDrafts = loadImportDrafts();
    return {
      importDrafts,
      importedTracks,
      registeredSources,
      sourceIssues: loadSourceIssues(),
      unifiedTracks: buildUnifiedTracks(importedTracks, registeredTracks),
      sources: [...baseSources, ...registeredSources],
    };
  },
  async resolveTrackStreamCandidates(trackId: string) {
    const registeredTrack = await findRegisteredTrack(trackId);

    if (registeredTrack?.streamResolver) {
      return [await resolveDynamicTrackStream(trackId)];
    }

    if (registeredTrack) {
      const source = [...baseSources, ...loadRegisteredSources()].find((entry) => entry.id === registeredTrack.sourceId);
      return resolveTrackUrlsFromSource(registeredTrack, source);
    }

    return [await resolveImportedTrackStream(trackId)];
  },
  async resolveTrackStream(trackId: string) {
    const candidates = await this.resolveTrackStreamCandidates(trackId);

    if (!candidates[0]) {
      throw new Error(`No playback URL candidates for: ${trackId}`);
    }

    return candidates[0];
  },
  async resolveTrackBlob(trackId: string) {
    return resolveImportedTrackBlob(trackId);
  },
  async importFiles(files: File[]) {
    const summary = await storeImportedFiles(files);
    const importedTracks = await loadImportedTracks();
    const registeredTracks = await loadRegisteredTracks();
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
      sourceIssues: loadSourceIssues(),
      unifiedTracks: buildUnifiedTracks(importedTracks, registeredTracks),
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
      groupLabel: input.name,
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
    const registeredTracks = await loadRegisteredTracks();
    return {
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: nextSources,
      sourceIssues: loadSourceIssues(),
      unifiedTracks: buildUnifiedTracks(importedTracks, registeredTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async registerResolvedSourceTracks(input: {
    draft: ImportRouteDraft;
    source: Source;
    tracks: Track[];
  }) {
    const existingSources = loadRegisteredSources();
    const existingTracks = await runStoragePhase("Catalog read", loadRegisteredTracks);
    const nextSources = existingSources.some((source) => source.id === input.source.id)
      ? existingSources.map((source) => (source.id === input.source.id ? input.source : source))
      : [input.source, ...existingSources];
    const replacedTrackIds = existingTracks.filter((track) => track.sourceId === input.source.id).map((track) => track.id);
    const nextTracksById = new Map(
      existingTracks.filter((track) => track.sourceId !== input.source.id).map((track) => [track.id, track]),
    );

    for (const track of input.tracks) {
      nextTracksById.set(track.id, track);
    }

    const nextTracks = [...nextTracksById.values()];
    await runStoragePhase("Catalog replacement cleanup", () => deleteRegisteredTracks(replacedTrackIds));
    await runStoragePhase("Catalog write", () => upsertRegisteredTracks(input.tracks));
    removeTrackStreamBindings(replacedTrackIds);
    saveRegisteredSources(nextSources);

    const drafts = loadImportDrafts();
    const nextDrafts = [input.draft, ...drafts.filter((draft) => draft.id !== input.draft.id)].slice(0, 18);
    saveImportDrafts(nextDrafts);

    const importedTracks = await runStoragePhase("Local media refresh", loadImportedTracks);
    return {
      added: input.tracks.length,
      ignored: 0,
      skipped: 0,
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: nextSources,
      sourceIssues: loadSourceIssues(),
      unifiedTracks: buildUnifiedTracks(importedTracks, nextTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async updateRegisteredSource(input: { sourceId: string; name: string }) {
    const existingSources = loadRegisteredSources();
    const source = existingSources.find((entry) => entry.id === input.sourceId);

    if (!source) {
      throw new Error(`Registered source not found: ${input.sourceId}`);
    }

    const nextSources = existingSources.map((entry) =>
      entry.id === input.sourceId
        ? {
            ...entry,
            groupLabel: input.name,
            name: input.name,
          }
        : entry,
    );

    const nextTracks = await loadRegisteredTracks();

    saveRegisteredSources(nextSources);
    await saveRegisteredTracks(nextTracks);

    const importedTracks = await loadImportedTracks();
    return {
      importDrafts: loadImportDrafts(),
      importedTracks,
      registeredSources: nextSources,
      sourceIssues: loadSourceIssues(),
      unifiedTracks: buildUnifiedTracks(importedTracks, nextTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async updateRegisteredSourceStreamBase(input: { sourceId: string; streamBaseUrl: string }) {
    const existingSources = loadRegisteredSources();
    const source = existingSources.find((entry) => entry.id === input.sourceId);

    if (!source) {
      throw new Error(`Registered source not found: ${input.sourceId}`);
    }

    const nextSources = existingSources.map((entry) =>
      entry.id === input.sourceId
        ? {
            ...entry,
            streamBaseUrl: normalizeBaseUrl(input.streamBaseUrl),
            streamBaseUrls: uniqueBaseUrls([input.streamBaseUrl, entry.streamBaseUrl, ...(entry.streamBaseUrls ?? [])]),
          }
        : entry,
    );

    saveRegisteredSources(nextSources);
    const nextIssues = loadSourceIssues().filter((issue) => issue.sourceId !== input.sourceId);
    saveSourceIssues(nextIssues);

    const importedTracks = await loadImportedTracks();
    const nextTracks = await loadRegisteredTracks();
    return {
      importDrafts: loadImportDrafts(),
      importedTracks,
      registeredSources: nextSources,
      sourceIssues: nextIssues,
      unifiedTracks: buildUnifiedTracks(importedTracks, nextTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
  async bindTrackStreamBase(input: { trackId: string; streamBaseUrl: string }) {
    const bindings = loadTrackStreamBindings();
    saveTrackStreamBindings({
      ...bindings,
      [input.trackId]: normalizeBaseUrl(input.streamBaseUrl),
    });

    const importedTracks = await loadImportedTracks();
    const registeredTracks = await loadRegisteredTracks();
    const registeredSources = loadRegisteredSources();
    const nextIssues = loadSourceIssues().filter((issue) => issue.trackId !== input.trackId);
    saveSourceIssues(nextIssues);

    return {
      importDrafts: loadImportDrafts(),
      importedTracks,
      registeredSources,
      sourceIssues: nextIssues,
      unifiedTracks: buildUnifiedTracks(importedTracks, registeredTracks),
      sources: [...baseSources, ...registeredSources],
    };
  },
  async clearTrackStreamBinding(trackId: string) {
    removeTrackStreamBindings([trackId]);
    const nextIssues = loadSourceIssues().filter((issue) => issue.trackId !== trackId);
    saveSourceIssues(nextIssues);

    return { sourceIssues: nextIssues };
  },
  async updateTrackMetadata(trackId: string, updates: Partial<Track>) {
    const registeredDb = await openRegisteredCatalogDatabase();

    try {
      const readTransaction = registeredDb.transaction(REGISTERED_TRACK_STORE, "readonly");
      const existing = await requestToPromise(
        readTransaction.objectStore(REGISTERED_TRACK_STORE).get(trackId) as IDBRequest<Track | undefined>,
      );
      await transactionDone(readTransaction);

      if (existing) {
        const track = { ...existing, ...updates, id: existing.id };
        const writeTransaction = registeredDb.transaction(REGISTERED_TRACK_STORE, "readwrite");
        writeTransaction.objectStore(REGISTERED_TRACK_STORE).put(track);
        await transactionDone(writeTransaction);
        return track;
      }
    } finally {
      registeredDb.close();
    }

    const localDb = await openLocalLibraryDatabase();

    try {
      const readTransaction = localDb.transaction(TRACK_STORE, "readonly");
      const existing = await requestToPromise(
        readTransaction.objectStore(TRACK_STORE).get(trackId) as IDBRequest<StoredTrackRecord | undefined>,
      );
      await transactionDone(readTransaction);

      if (!existing) {
        return null;
      }

      const track = { ...existing.track, ...updates, id: existing.track.id };
      const writeTransaction = localDb.transaction(TRACK_STORE, "readwrite");
      writeTransaction.objectStore(TRACK_STORE).put({ ...existing, track } satisfies StoredTrackRecord);
      await transactionDone(writeTransaction);
      return track;
    } finally {
      localDb.close();
    }
  },
  async reportSourcePlaybackIssue(input: { sourceId: string; trackId: string; message: string; failedUrl: string; relativePath?: string }) {
    const nextIssues = [
      {
        ...input,
        id: `${input.sourceId}:${input.trackId}`,
        occurredAt: new Date().toISOString(),
      },
      ...loadSourceIssues().filter((issue) => issue.sourceId !== input.sourceId),
    ].slice(0, 30);

    saveSourceIssues(nextIssues);
    return { sourceIssues: nextIssues };
  },
  async clearSourcePlaybackIssue(sourceId: string) {
    const nextIssues = loadSourceIssues().filter((issue) => issue.sourceId !== sourceId);
    saveSourceIssues(nextIssues);

    const importedTracks = await loadImportedTracks();
    const registeredTracks = await loadRegisteredTracks();
    const registeredSources = loadRegisteredSources();
    return {
      importDrafts: loadImportDrafts(),
      importedTracks,
      registeredSources,
      sourceIssues: nextIssues,
      unifiedTracks: buildUnifiedTracks(importedTracks, registeredTracks),
      sources: [...baseSources, ...registeredSources],
    };
  },
  async removeRegisteredSource(sourceId: string) {
    const nextSources = loadRegisteredSources().filter((source) => source.id !== sourceId);
    const existingTracks = await loadRegisteredTracks();
    const nextTracks = existingTracks.filter((track) => track.sourceId !== sourceId);
    const removedTrackIds = existingTracks.filter((track) => track.sourceId === sourceId).map((track) => track.id);
    saveRegisteredSources(nextSources);
    await saveRegisteredTracks(nextTracks);
    removeTrackStreamBindings(removedTrackIds);

    const nextDrafts = loadImportDrafts().filter((draft) => {
      const targetSource = nextSources.find((source) => source.location === draft.target || source.name === draft.label);
      return Boolean(targetSource) || draft.status !== "imported";
    });
    saveImportDrafts(nextDrafts);
    const nextIssues = loadSourceIssues().filter((issue) => issue.sourceId !== sourceId);
    saveSourceIssues(nextIssues);

    const importedTracks = await loadImportedTracks();
    return {
      importDrafts: nextDrafts,
      importedTracks,
      registeredSources: nextSources,
      sourceIssues: nextIssues,
      unifiedTracks: buildUnifiedTracks(importedTracks, nextTracks),
      sources: [...baseSources, ...nextSources],
    };
  },
};
