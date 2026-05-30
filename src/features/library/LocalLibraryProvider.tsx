import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";
import type { CacheEntry, Source, Track, UnifiedTrack } from "../../domain/models";
import { playlists as seedPlaylists } from "../../domain/mock-data";
import { buildCacheEntries, localLibraryStore } from "./local-library";

interface LocalLibraryContextValue {
  importedTracks: Track[];
  unifiedTracks: UnifiedTrack[];
  sources: Source[];
  cacheEntries: CacheEntry[];
  playlists: typeof seedPlaylists;
  isReady: boolean;
  isImporting: boolean;
  lastImportError: string | null;
  lastImportSummary: { added: number; ignored: number; skipped: number } | null;
  importedStorageMb: number;
  importFiles: (files: File[]) => Promise<void>;
  resolveTrackStream: (trackId: string) => Promise<string>;
  clearImportSummary: () => void;
}

const LocalLibraryContext = createContext<LocalLibraryContextValue | null>(null);

export const LocalLibraryProvider = ({ children }: PropsWithChildren) => {
  const [importedTracks, setImportedTracks] = useState<Track[]>([]);
  const [unifiedTracks, setUnifiedTracks] = useState<UnifiedTrack[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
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

      setImportedTracks(result.importedTracks);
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
      setImportedTracks(result.importedTracks);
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

  const resolveTrackStream = useCallback((trackId: string) => localLibraryStore.resolveTrackStream(trackId), []);

  const clearImportSummary = useCallback(() => {
    setLastImportSummary(null);
    setLastImportError(null);
  }, []);

  const cacheEntries = useMemo(() => buildCacheEntries(importedTracks, []), [importedTracks]);
  const importedStorageMb = useMemo(
    () => importedTracks.reduce((sum, track) => sum + (track.byteSizeMb ?? 0), 0),
    [importedTracks],
  );

  const value = useMemo<LocalLibraryContextValue>(
    () => ({
      importedTracks,
      unifiedTracks,
      sources,
      cacheEntries,
      playlists: seedPlaylists,
      isReady,
      isImporting,
      lastImportError,
      lastImportSummary,
      importedStorageMb,
      importFiles,
      resolveTrackStream,
      clearImportSummary,
    }),
    [
      cacheEntries,
      clearImportSummary,
      importFiles,
      importedStorageMb,
      importedTracks,
      isImporting,
      isReady,
      lastImportError,
      lastImportSummary,
      resolveTrackStream,
      sources,
      unifiedTracks,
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
