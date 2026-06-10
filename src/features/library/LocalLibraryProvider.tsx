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
import type { CacheEntry, ImportRouteDraft, Source, SourceConnectionMode, SourceKind, Track, UnifiedTrack } from "../../domain/models";
import { playlists as seedPlaylists } from "../../domain/mock-data";
import { baseSources, buildCacheEntries, buildUnifiedTracks, localLibraryStore, type SourcePlaybackIssue } from "./local-library";
import { METADATA_PREFETCH_VERSION, prefetchRemoteTrackMetadata } from "./remote-metadata-prefetch";

interface LocalLibraryContextValue {
  importedTracks: Track[];
  unifiedTracks: UnifiedTrack[];
  sources: Source[];
  registeredSources: Source[];
  cacheEntries: CacheEntry[];
  playlists: typeof seedPlaylists;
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
  clearImportSummary: () => void;
}

const LocalLibraryContext = createContext<LocalLibraryContextValue | null>(null);

export const LocalLibraryProvider = ({ children }: PropsWithChildren) => {
  const [importedTracks, setImportedTracks] = useState<Track[]>([]);
  const [unifiedTracks, setUnifiedTracks] = useState<UnifiedTrack[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [registeredSources, setRegisteredSources] = useState<Source[]>([]);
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
      playlists: seedPlaylists,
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
      clearImportSummary,
    }),
    [
      cacheEntries,
      bindTrackStreamBase,
      clearTrackStreamBinding,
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
      registerRemoteSource,
      registerResolvedSourceTracks,
      reportSourcePlaybackIssue,
      resolveTrackBlob,
      resolveTrackStream,
      resolveTrackStreamCandidates,
      sources,
      sourceIssues,
      registeredSources,
      unifiedTracks,
      clearSourcePlaybackIssue,
      removeRegisteredSource,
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
