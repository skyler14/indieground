import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import type { CacheEntry, ImportRouteDraft, Playlist, Source, SourceConnectionMode, SourceKind, Track, UnifiedTrack } from "../../domain/models";
import { playlists as seedPlaylists } from "../../domain/mock-data";
import { baseSources, buildCacheEntries, buildUnifiedTracks, localLibraryStore, type SourcePlaybackIssue } from "./local-library";
import { METADATA_PREFETCH_VERSION, prefetchRemoteTrackMetadata } from "./remote-metadata-prefetch";

interface LocalLibraryContextValue {
  importedTracks: Track[];
  unifiedTracks: UnifiedTrack[];
  sources: Source[];
  registeredSources: Source[];
  cacheEntries: CacheEntry[];
  playlists: Playlist[];
  archivedTrackIds: string[];
  isReady: boolean;
  isImporting: boolean;
  lastImportError: string | null;
  lastImportSummary: { added: number; ignored: number; skipped: number } | null;
  importedStorageMb: number;
  importDrafts: ImportRouteDraft[];
  sourceIssues: SourcePlaybackIssue[];
  importFiles: (files: File[]) => Promise<void>;
  registerRemoteSource: (input: {
    connectionMode: SourceConnectionMode;
    kind: SourceKind;
    location: string;
    name: string;
  }) => Promise<void>;
  registerResolvedSourceTracks: (input: {
    draft: ImportRouteDraft;
    source: Source;
    tracks: Track[];
  }) => Promise<void>;
  updateRegisteredSource: (input: { sourceId: string; name: string }) => Promise<void>;
  updateRegisteredSourceStreamBase: (input: { sourceId: string; streamBaseUrl: string }) => Promise<void>;
  bindTrackStreamBase: (input: { trackId: string; streamBaseUrl: string }) => Promise<void>;
  clearTrackStreamBinding: (trackId: string) => Promise<void>;
  updateTrackMetadata: (trackId: string, updates: Partial<Track>) => Promise<void>;
  prefetchTrackMetadata: (trackId: string) => Promise<void>;
  removeRegisteredSource: (sourceId: string) => Promise<void>;
  resolveTrackStream: (trackId: string) => Promise<string>;
  resolveTrackStreamCandidates: (trackId: string) => Promise<string[]>;
  resolveTrackBlob: (trackId: string) => Promise<Blob>;
  reportSourcePlaybackIssue: (input: { sourceId: string; trackId: string; message: string; failedUrl: string; relativePath?: string }) => Promise<void>;
  clearSourcePlaybackIssue: (sourceId: string) => Promise<void>;
  createPlaylist: (input: { title: string; trackIds?: string[] }) => Playlist;
  addTracksToPlaylist: (playlistId: string, trackIds: string[]) => void;
  removeTracksFromPlaylist: (playlistId: string, trackIds: string[]) => void;
  setTracksArchived: (trackIds: string[], archived?: boolean) => void;
  clearImportSummary: () => void;
}

const LocalLibraryContext = createContext<LocalLibraryContextValue | null>(null);
const PLAYLIST_STORAGE_KEY = "indieground:playlists";
const ARCHIVED_TRACK_STORAGE_KEY = "indieground:archived-track-ids";

const readJsonStorage = <T,>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJsonStorage = (key: string, value: unknown) => {
  window.localStorage.setItem(key, JSON.stringify(value));
};

const loadPlaylists = (): Playlist[] => {
  const stored = readJsonStorage<Playlist[]>(PLAYLIST_STORAGE_KEY, []);
  const byId = new Map<string, Playlist>();

  for (const playlist of seedPlaylists) {
    byId.set(playlist.id, playlist);
  }

  for (const playlist of stored) {
    byId.set(playlist.id, playlist);
  }

  return [...byId.values()];
};

const savePlaylists = (playlists: Playlist[]) => {
  const seedIds = new Set(seedPlaylists.map((playlist) => playlist.id));
  writeJsonStorage(
    PLAYLIST_STORAGE_KEY,
    playlists.filter((playlist) => !seedIds.has(playlist.id) || playlist.createdAt || playlist.updatedAt),
  );
};

const loadArchivedTrackIds = () => readJsonStorage<string[]>(ARCHIVED_TRACK_STORAGE_KEY, []);
const saveArchivedTrackIds = (trackIds: string[]) => writeJsonStorage(ARCHIVED_TRACK_STORAGE_KEY, trackIds);

const createPlaylistId = (title: string) =>
  `playlist:${title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "untitled"}:${Date.now().toString(36)}`;

export const LocalLibraryProvider = ({ children }: PropsWithChildren) => {
  const [importedTracks, setImportedTracks] = useState<Track[]>([]);
  const [unifiedTracks, setUnifiedTracks] = useState<UnifiedTrack[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [registeredSources, setRegisteredSources] = useState<Source[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>(() => loadPlaylists());
  const [archivedTrackIds, setArchivedTrackIds] = useState<string[]>(() => loadArchivedTrackIds());
  const [importDrafts, setImportDrafts] = useState<ImportRouteDraft[]>([]);
  const [sourceIssues, setSourceIssues] = useState<SourcePlaybackIssue[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [lastImportError, setLastImportError] = useState<string | null>(null);
  const [lastImportSummary, setLastImportSummary] = useState<{ added: number; ignored: number; skipped: number } | null>(null);
  const metadataPrefetchInFlightRef = useRef(new Set<string>());

  useEffect(() => {
    let active = true;

    void localLibraryStore
      .load()
      .then((result) => {
        if (!active) {
          return;
        }

        setImportDrafts(result.importDrafts);
        setImportedTracks(result.importedTracks);
        setRegisteredSources(result.registeredSources);
        setSourceIssues(result.sourceIssues ?? []);
        setUnifiedTracks(result.unifiedTracks);
        setSources(result.sources);
        setIsReady(true);
      })
      .catch((error) => {
        if (!active) {
          return;
        }

        setLastImportError(error instanceof Error ? error.message : "Local library storage failed to load");
        setImportedTracks([]);
        setRegisteredSources([]);
        setUnifiedTracks(buildUnifiedTracks([], []));
        setSources(baseSources);
        setIsReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const importFiles = useCallback(async (files: File[]) => {
    if (!files.length) {
      return;
    }

    setIsImporting(true);

    try {
      setLastImportError(null);
      const result = await localLibraryStore.importFiles(files);
      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources ?? []);
      setSourceIssues(result.sourceIssues ?? []);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
      setLastImportSummary({ added: result.added, ignored: result.ignored, skipped: result.skipped });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import failed";
      setLastImportError(message);
    } finally {
      setIsImporting(false);
    }
  }, []);

  const registerRemoteSource = useCallback(
    async (input: { connectionMode: SourceConnectionMode; kind: SourceKind; location: string; name: string }) => {
      setIsImporting(true);

      try {
        setLastImportError(null);
        const result = await localLibraryStore.registerRemoteSource(input);
        setImportDrafts(result.importDrafts);
        setImportedTracks(result.importedTracks);
        setRegisteredSources(result.registeredSources ?? []);
        setSourceIssues(result.sourceIssues ?? []);
        setUnifiedTracks(result.unifiedTracks);
        setSources(result.sources);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Remote source registration failed";
        setLastImportError(message);
      } finally {
        setIsImporting(false);
      }
    },
    [],
  );

  const registerResolvedSourceTracks = useCallback(async (input: { draft: ImportRouteDraft; source: Source; tracks: Track[] }) => {
    setIsImporting(true);

    try {
      setLastImportError(null);
      const result = await localLibraryStore.registerResolvedSourceTracks(input);
      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources ?? []);
      setSourceIssues(result.sourceIssues ?? []);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
      setLastImportSummary({ added: result.added, ignored: result.ignored, skipped: result.skipped });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Resolved source registration failed";
      setLastImportError(message);
      throw error;
    } finally {
      setIsImporting(false);
    }
  }, []);

  const updateRegisteredSource = useCallback(async (input: { sourceId: string; name: string }) => {
    setIsImporting(true);
    try {
      setLastImportError(null);
      const result = await localLibraryStore.updateRegisteredSource(input);
      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources ?? []);
      setSourceIssues(result.sourceIssues ?? []);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
    } catch (error) {
      setLastImportError(error instanceof Error ? error.message : "Registered source update failed");
    } finally {
      setIsImporting(false);
    }
  }, []);

  const updateRegisteredSourceStreamBase = useCallback(async (input: { sourceId: string; streamBaseUrl: string }) => {
    setIsImporting(true);
    try {
      setLastImportError(null);
      const result = await localLibraryStore.updateRegisteredSourceStreamBase(input);
      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources ?? []);
      setSourceIssues(result.sourceIssues ?? []);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
    } catch (error) {
      setLastImportError(error instanceof Error ? error.message : "Source stream root update failed");
    } finally {
      setIsImporting(false);
    }
  }, []);

  const removeRegisteredSource = useCallback(async (sourceId: string) => {
    setIsImporting(true);
    try {
      setLastImportError(null);
      const result = await localLibraryStore.removeRegisteredSource(sourceId);
      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources ?? []);
      setSourceIssues(result.sourceIssues ?? []);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
    } catch (error) {
      setLastImportError(error instanceof Error ? error.message : "Registered source removal failed");
    } finally {
      setIsImporting(false);
    }
  }, []);

  const bindTrackStreamBase = useCallback(async (input: { trackId: string; streamBaseUrl: string }) => {
    setIsImporting(true);
    try {
      setLastImportError(null);
      const result = await localLibraryStore.bindTrackStreamBase(input);
      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources ?? []);
      setSourceIssues(result.sourceIssues ?? []);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
    } catch (error) {
      setLastImportError(error instanceof Error ? error.message : "Track stream binding failed");
    } finally {
      setIsImporting(false);
    }
  }, []);

  const clearTrackStreamBinding = useCallback(async (trackId: string) => {
    const result = await localLibraryStore.clearTrackStreamBinding(trackId);
    setSourceIssues(result.sourceIssues ?? []);
  }, []);
  const updateTrackMetadata = useCallback(async (trackId: string, updates: Partial<Track>) => {
    const updatedTrack = await localLibraryStore.updateTrackMetadata(trackId, updates);

    if (!updatedTrack) {
      return;
    }

    setImportedTracks((current) => current.map((track) => (track.id === trackId ? updatedTrack : track)));
    setUnifiedTracks((current) =>
      current.map((entry) =>
        entry.track.id === trackId
          ? { ...entry, track: updatedTrack }
          : entry,
      ),
    );
  }, []);

  const resolveTrackStream = useCallback((trackId: string) => localLibraryStore.resolveTrackStream(trackId), []);
  const resolveTrackStreamCandidates = useCallback((trackId: string) => localLibraryStore.resolveTrackStreamCandidates(trackId), []);
  const resolveTrackBlob = useCallback((trackId: string) => localLibraryStore.resolveTrackBlob(trackId), []);
  const prefetchTrackMetadata = useCallback(async (trackId: string) => {
    const track = unifiedTracks.find((entry) => entry.track.id === trackId)?.track;

    if (
      !track ||
      track.localOnly ||
      track.metadataPrefetchVersion === METADATA_PREFETCH_VERSION ||
      metadataPrefetchInFlightRef.current.has(trackId)
    ) {
      return;
    }

    metadataPrefetchInFlightRef.current.add(trackId);

    try {
      if (track.streamResolver || track.externalStream) {
        await updateTrackMetadata(trackId, {
          metadataPrefetchVersion: METADATA_PREFETCH_VERSION,
          metadataPrefetchStatus: "unsupported",
          metadataPrefetchedAt: new Date().toISOString(),
        });
        return;
      }

      const candidates = await resolveTrackStreamCandidates(trackId);
      const url = candidates.find((candidate) => /^https?:\/\//i.test(candidate));

      if (!url) {
        throw new Error("No HTTP metadata source is available.");
      }

      const updates = await prefetchRemoteTrackMetadata(track, url);
      await updateTrackMetadata(trackId, updates);
    } catch {
      await updateTrackMetadata(trackId, {
        metadataPrefetchVersion: METADATA_PREFETCH_VERSION,
        metadataPrefetchStatus: "failed",
        metadataPrefetchedAt: new Date().toISOString(),
      });
    } finally {
      metadataPrefetchInFlightRef.current.delete(trackId);
    }
  }, [resolveTrackStreamCandidates, unifiedTracks, updateTrackMetadata]);
  const reportSourcePlaybackIssue = useCallback(async (input: { sourceId: string; trackId: string; message: string; failedUrl: string; relativePath?: string }) => {
    const result = await localLibraryStore.reportSourcePlaybackIssue(input);
    setSourceIssues(result.sourceIssues);
  }, []);
  const clearSourcePlaybackIssue = useCallback(async (sourceId: string) => {
    const result = await localLibraryStore.clearSourcePlaybackIssue(sourceId);
    setImportDrafts(result.importDrafts);
    setImportedTracks(result.importedTracks);
    setRegisteredSources(result.registeredSources ?? []);
    setSourceIssues(result.sourceIssues ?? []);
    setUnifiedTracks(result.unifiedTracks);
    setSources(result.sources);
  }, []);

  const clearImportSummary = useCallback(() => {
    setLastImportSummary(null);
    setLastImportError(null);
  }, []);

  const createPlaylist = useCallback((input: { title: string; trackIds?: string[] }) => {
    const now = new Date().toISOString();
    const title = input.title.trim() || "Untitled Playlist";
    const firstTrack = input.trackIds?.[0]
      ? unifiedTracks.find((entry) => entry.track.id === input.trackIds?.[0])?.track
      : undefined;
    const playlist: Playlist = {
      id: createPlaylistId(title),
      title,
      description: "User playlist",
      artworkUrl: firstTrack?.artworkThumbUrl || firstTrack?.artworkUrl || "",
      trackIds: [...new Set(input.trackIds ?? [])],
      sourceId: "local-import-device",
      createdAt: now,
      updatedAt: now,
    };

    setPlaylists((current) => {
      const next = [playlist, ...current];
      savePlaylists(next);
      return next;
    });

    return playlist;
  }, [unifiedTracks]);

  const addTracksToPlaylist = useCallback((playlistId: string, trackIds: string[]) => {
    if (!trackIds.length) {
      return;
    }

    setPlaylists((current) => {
      const now = new Date().toISOString();
      const next = current.map((playlist) =>
        playlist.id === playlistId
          ? {
              ...playlist,
              artworkUrl:
                playlist.artworkUrl ||
                unifiedTracks.find((entry) => entry.track.id === trackIds[0])?.track.artworkThumbUrl ||
                unifiedTracks.find((entry) => entry.track.id === trackIds[0])?.track.artworkUrl ||
                "",
              trackIds: [...new Set([...playlist.trackIds, ...trackIds])],
              updatedAt: now,
            }
          : playlist,
      );
      savePlaylists(next);
      return next;
    });
  }, [unifiedTracks]);

  const removeTracksFromPlaylist = useCallback((playlistId: string, trackIds: string[]) => {
    const removeIds = new Set(trackIds);

    setPlaylists((current) => {
      const now = new Date().toISOString();
      const next = current.map((playlist) =>
        playlist.id === playlistId
          ? {
              ...playlist,
              trackIds: playlist.trackIds.filter((trackId) => !removeIds.has(trackId)),
              updatedAt: now,
            }
          : playlist,
      );
      savePlaylists(next);
      return next;
    });
  }, []);

  const setTracksArchived = useCallback((trackIds: string[], archived = true) => {
    if (!trackIds.length) {
      return;
    }

    setArchivedTrackIds((current) => {
      const next = new Set(current);

      for (const trackId of trackIds) {
        if (archived) {
          next.add(trackId);
        } else {
          next.delete(trackId);
        }
      }

      const value = [...next];
      saveArchivedTrackIds(value);
      return value;
    });
  }, []);

  const cacheEntries = useMemo(() => buildCacheEntries(importedTracks, []), [importedTracks]);
  const importedStorageMb = useMemo(
    () =>
      importedTracks.reduce((sum, track) => {
        const nextValue = Number(track.byteSizeMb);
        return sum + (Number.isFinite(nextValue) ? nextValue : 0);
      }, 0),
    [importedTracks],
  );

  const value = useMemo<LocalLibraryContextValue>(
    () => ({
      importedTracks,
      unifiedTracks,
      sources,
      registeredSources,
      cacheEntries,
      playlists,
      archivedTrackIds,
      isReady,
      isImporting,
      lastImportError,
      lastImportSummary,
      importedStorageMb,
      importDrafts,
      sourceIssues,
      importFiles,
      registerRemoteSource,
      registerResolvedSourceTracks,
      updateRegisteredSource,
      updateRegisteredSourceStreamBase,
      bindTrackStreamBase,
      clearTrackStreamBinding,
      updateTrackMetadata,
      prefetchTrackMetadata,
      removeRegisteredSource,
      resolveTrackBlob,
      resolveTrackStream,
      resolveTrackStreamCandidates,
      reportSourcePlaybackIssue,
      clearSourcePlaybackIssue,
      createPlaylist,
      addTracksToPlaylist,
      removeTracksFromPlaylist,
      setTracksArchived,
      clearImportSummary,
    }),
    [
      addTracksToPlaylist,
      archivedTrackIds,
      cacheEntries,
      bindTrackStreamBase,
      clearTrackStreamBinding,
      createPlaylist,
      updateTrackMetadata,
      prefetchTrackMetadata,
      clearImportSummary,
      importFiles,
      importedStorageMb,
      importDrafts,
      importedTracks,
      isImporting,
      isReady,
      lastImportError,
      lastImportSummary,
      playlists,
      registerRemoteSource,
      registerResolvedSourceTracks,
      reportSourcePlaybackIssue,
      resolveTrackBlob,
      resolveTrackStream,
      resolveTrackStreamCandidates,
      sources,
      sourceIssues,
      registeredSources,
      removeTracksFromPlaylist,
      unifiedTracks,
      clearSourcePlaybackIssue,
      removeRegisteredSource,
      setTracksArchived,
      updateRegisteredSource,
      updateRegisteredSourceStreamBase,
    ],
  );

  return <LocalLibraryContext.Provider value={value}>{children}</LocalLibraryContext.Provider>;
};

export const useLocalLibrary = () => {
  const context = useContext(LocalLibraryContext);

  if (!context) {
    throw new Error("useLocalLibrary must be used within LocalLibraryProvider");
  }

  return context;
};
