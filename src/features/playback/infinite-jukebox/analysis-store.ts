import type { InfiniteJukeboxSettings, Track, TrackLoopAnalysis } from "../../../domain/models";
import { LOOP_ANALYSIS_STORE, openLocalLibraryDatabase } from "../../library/local-library-db";
import { decodeAudioBlobForLoopAnalysis } from "./audio-analysis-utils";
import type { SpotifyLikeAnalysis } from "./graph-builder";

interface CachedLoopAnalysisRecord {
  analysis: TrackLoopAnalysis;
  key: string;
}

interface EnsureLoopAnalysisOptions {
  graphSettings?: Pick<InfiniteJukeboxSettings, "centralityExclusionRadiusBeats">;
  resolveTrackBlob: (trackId: string) => Promise<Blob>;
  resolveTrackStreamCandidates?: (trackId: string) => Promise<string[]>;
}

interface WorkerFailureMessage {
  error: string;
  id: string;
  ok: false;
}

interface WorkerSuccessMessage {
  analysis: TrackLoopAnalysis;
  id: string;
  ok: true;
}

const memoryCache = new Map<string, TrackLoopAnalysis>();
const inflight = new Map<string, Promise<TrackLoopAnalysis | null>>();
const unavailableKeys = new Set<string>();

let analysisWorker: Worker | null = null;
const workerCallbacks = new Map<
  string,
  { reject: (reason?: unknown) => void; resolve: (analysis: TrackLoopAnalysis) => void }
>();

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

const getAnalysisWorker = () => {
  if (!analysisWorker) {
    analysisWorker = new Worker(new URL("./analysis-worker.ts", import.meta.url), { type: "module" });
    analysisWorker.onmessage = (event: MessageEvent<WorkerSuccessMessage | WorkerFailureMessage>) => {
      const callback = workerCallbacks.get(event.data.id);

      if (!callback) {
        return;
      }

      workerCallbacks.delete(event.data.id);

      if (event.data.ok) {
        callback.resolve(event.data.analysis);
        return;
      }

      callback.reject(new Error(event.data.error));
    };
  }

  return analysisWorker;
};

const runWorkerAnalysis = (payload: {
  durationSeconds: number;
  format: TrackLoopAnalysis["format"];
  graphOptions?: EnsureLoopAnalysisOptions["graphSettings"];
  sampleRate?: number;
  samples?: Float32Array;
  spotifyAnalysis?: SpotifyLikeAnalysis;
  trackKey: string;
}) =>
  new Promise<TrackLoopAnalysis>((resolve, reject) => {
    const worker = getAnalysisWorker();
    const id = crypto.randomUUID();
    workerCallbacks.set(id, { reject, resolve });

    worker.postMessage(
      {
        durationSeconds: payload.durationSeconds,
        format: payload.format,
        graphOptions: payload.graphOptions,
        id,
        sampleRate: payload.sampleRate,
        samples: payload.samples?.buffer,
        spotifyAnalysis: payload.spotifyAnalysis,
        trackKey: payload.trackKey,
      },
      payload.samples ? [payload.samples.buffer] : [],
    );
  });

const loadCachedLoopAnalysis = async (key: string) => {
  const db = await openLocalLibraryDatabase();
  const transaction = db.transaction(LOOP_ANALYSIS_STORE, "readonly");
  const store = transaction.objectStore(LOOP_ANALYSIS_STORE);
  const record = await requestToPromise(store.get(key) as IDBRequest<CachedLoopAnalysisRecord | undefined>);
  await transactionDone(transaction);
  db.close();
  return record?.analysis ?? null;
};

const saveCachedLoopAnalysis = async (analysis: TrackLoopAnalysis) => {
  const db = await openLocalLibraryDatabase();
  const transaction = db.transaction(LOOP_ANALYSIS_STORE, "readwrite");
  const store = transaction.objectStore(LOOP_ANALYSIS_STORE);
  store.put({ analysis, key: analysis.trackKey } satisfies CachedLoopAnalysisRecord);
  await transactionDone(transaction);
  db.close();
};

const getTrackBaseKey = (track: Track) => track.contentHash ?? track.id;
const getTrackKey = (track: Track, options: EnsureLoopAnalysisOptions) =>
  `${getTrackBaseKey(track)}:loop-v2:centrality-radius-${Math.max(0, Math.round(options.graphSettings?.centralityExclusionRadiusBeats ?? 2))}`;

const fetchPrecomputedAnalysis = async (track: Track) => {
  if (!track.analysisUrl || track.analysisFormat !== "spotify-audio-analysis") {
    return null;
  }

  const response = await fetch(track.analysisUrl);

  if (!response.ok) {
    throw new Error(`Unable to load precomputed analysis for ${track.title}`);
  }

  return (await response.json()) as SpotifyLikeAnalysis;
};

const loadTrackBlob = async (track: Track, resolveTrackBlob: (trackId: string) => Promise<Blob>) => {
  if (track.localOnly) {
    return resolveTrackBlob(track.id);
  }

  if (!track.streamUrl) {
    throw new Error(`Track ${track.title} has no available media source for analysis`);
  }

  const response = await fetch(track.streamUrl);

  if (!response.ok) {
    throw new Error(`Unable to fetch media for ${track.title}`);
  }

  return response.blob();
};

const loadResolvableTrackBlob = async (track: Track, options: EnsureLoopAnalysisOptions) => {
  if (track.localOnly) {
    return options.resolveTrackBlob(track.id);
  }

  const candidates = options.resolveTrackStreamCandidates
    ? await options.resolveTrackStreamCandidates(track.id)
    : [track.streamUrl].filter(Boolean);

  for (const candidate of candidates) {
    if (!/^https?:\/\//i.test(candidate) && !candidate.startsWith("blob:")) {
      continue;
    }

    try {
      const response = await fetch(candidate);

      if (response.ok) {
        return response.blob();
      }
    } catch {
      // Try the next resolved candidate.
    }
  }

  return loadTrackBlob(track, options.resolveTrackBlob);
};

const buildLoopAnalysis = async (track: Track, options: EnsureLoopAnalysisOptions, trackKey: string) => {
  const precomputedAnalysis = await fetchPrecomputedAnalysis(track).catch(() => null);

  if (precomputedAnalysis) {
    return runWorkerAnalysis({
      durationSeconds: track.duration,
      format: "spotify-audio-analysis",
      graphOptions: options.graphSettings,
      spotifyAnalysis: precomputedAnalysis,
      trackKey,
    });
  }

  const blob = await loadResolvableTrackBlob(track, options);
  const decoded = await decodeAudioBlobForLoopAnalysis(blob);

  return runWorkerAnalysis({
    durationSeconds: decoded.durationSeconds || track.duration,
    format: "indie-fast-v1",
    graphOptions: options.graphSettings,
    sampleRate: decoded.sampleRate,
    samples: decoded.samples,
    trackKey,
  });
};

export const ensureTrackLoopAnalysis = async (track: Track, options: EnsureLoopAnalysisOptions) => {
  const trackKey = getTrackKey(track, options);

  if (memoryCache.has(trackKey)) {
    return memoryCache.get(trackKey) ?? null;
  }

  if (unavailableKeys.has(trackKey)) {
    return null;
  }

  const pending = inflight.get(trackKey);

  if (pending) {
    return pending;
  }

  const promise = (async () => {
    const cached = await loadCachedLoopAnalysis(trackKey);

    if (cached) {
      memoryCache.set(trackKey, cached);
      return cached;
    }

    try {
      const analysis = await buildLoopAnalysis(track, options, trackKey);
      memoryCache.set(trackKey, analysis);
      await saveCachedLoopAnalysis(analysis);
      return analysis;
    } catch {
      unavailableKeys.add(trackKey);
      return null;
    } finally {
      inflight.delete(trackKey);
    }
  })();

  inflight.set(trackKey, promise);
  return promise;
};
