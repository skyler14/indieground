import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";
import type { CacheEntry, ImportRouteDraft, Source, SourceConnectionMode, SourceKind, Track, UnifiedTrack } from "../../domain/models";
import { playlists as seedPlaylists } from "../../domain/mock-data";
import { buildCacheEntries, localLibraryStore } from "./local-library";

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
  removeRegisteredSource: (sourceId: string) => Promise<void>;
  resolveTrackStream: (trackId: string) => Promise<string>;
  resolveTrackBlob: (trackId: string) => Promise<Blob>;
  clearImportSummary: () => void;
}

const LocalLibraryContext = createContext<LocalLibraryContextValue | null>(null);

export const LocalLibraryProvider = ({ children }: PropsWithChildren) => {
  const [importedTracks, setImportedTracks] = useState<Track[]>([]);
  const [unifiedTracks, setUnifiedTracks] = useState<UnifiedTrack[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [registeredSources, setRegisteredSources] = useState<Source[]>([]);
  const [importDrafts, setImportDrafts] = useState<ImportRouteDraft[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [lastImportError, setLastImportError] = useState<string | null>(null);
  const [lastImportSummary, setLastImportSummary] = useState<{ added: number; ignored: number; skipped: number } | null>(null);

  useEffect(() => {
    let active = true;

    void localLibraryStore.load().then((result) => {
      if (!active) {
        return;
      }

      setImportDrafts(result.importDrafts);
      setImportedTracks(result.importedTracks);
      setRegisteredSources(result.registeredSources);
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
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
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
      setLastImportSummary({ added: result.added, ignored: result.ignored, skipped: result.skipped });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Resolved source registration failed";
      setLastImportError(message);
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
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
    } catch (error) {
      setLastImportError(error instanceof Error ? error.message : "Registered source update failed");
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
      setUnifiedTracks(result.unifiedTracks);
      setSources(result.sources);
    } catch (error) {
      setLastImportError(error instanceof Error ? error.message : "Registered source removal failed");
    } finally {
      setIsImporting(false);
    }
  }, []);

  const resolveTrackStream = useCallback((trackId: string) => localLibraryStore.resolveTrackStream(trackId), []);
  const resolveTrackBlob = useCallback((trackId: string) => localLibraryStore.resolveTrackBlob(trackId), []);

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
      importFiles,
      registerRemoteSource,
      registerResolvedSourceTracks,
      updateRegisteredSource,
      removeRegisteredSource,
      resolveTrackBlob,
      resolveTrackStream,
      clearImportSummary,
    }),
    [
      cacheEntries,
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
      resolveTrackBlob,
      resolveTrackStream,
      sources,
      registeredSources,
      unifiedTracks,
      removeRegisteredSource,
      updateRegisteredSource,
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
