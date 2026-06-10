import { useEffect, useMemo, useRef, useState } from "react";
import type { Source, UnifiedTrack } from "../../domain/models";

interface WorkerResult {
  type: "error" | "ready" | "results";
  count?: number;
  ids?: string[];
  requestId?: number;
  message?: string;
}

const RESULT_LIMIT = 200;
const PREVIEW_LIMIT = 40;
const MIN_DEBOUNCE_MS = 120;
const MAX_DEBOUNCE_MS = 420;

export const useLibrarySearch = (items: UnifiedTrack[], sources: Source[], query: string) => {
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const requestStartedAtRef = useRef(new Map<number, number>());
  const searchLatencyMsRef = useRef(20);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [resultIds, setResultIds] = useState<string[]>([]);
  const itemMap = useMemo(() => new Map(items.map((entry) => [entry.track.id, entry])), [items]);
  const sourceSignature = useMemo(
    () =>
      sources
        .map((source) =>
          [
            source.id,
            source.name,
            source.groupLabel ?? "",
            source.kind,
            source.connectionMode,
            source.location,
            source.priority,
          ].join("\u001f"),
        )
        .join("\u001e"),
    [sources],
  );
  const supplementalTracks = useMemo(() => {
    const supplementalSourceIds = new Set(
      sources.filter((source) => source.priority > 0 && source.priority < 10).map((source) => source.id),
    );
    return items.filter((entry) => supplementalSourceIds.has(entry.track.sourceId)).map((entry) => entry.track);
  }, [items, sources]);
  const supplementalTrackIds = useMemo(
    () => supplementalTracks.map((track) => track.id).join("\u001e"),
    [supplementalTracks],
  );
  const reloadKey = `${sourceSignature}\u001d${supplementalTrackIds}`;

  useEffect(() => {
    const worker = new Worker(new URL("./library-search-worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResult>) => {
      if (event.data.type === "error") {
        const message = event.data.message ?? "Search index failed.";
        console.error("Library search index failed", message);
        setError(message);
        setReady(false);
        return;
      }

      if (event.data.type === "ready") {
        setError("");
        setReady(true);
        return;
      }

      if (event.data.requestId === requestIdRef.current) {
        setResultIds(event.data.ids ?? []);
      }

      if (event.data.requestId !== undefined) {
        const startedAt = requestStartedAtRef.current.get(event.data.requestId);

        if (startedAt !== undefined) {
          const elapsed = performance.now() - startedAt;
          searchLatencyMsRef.current = searchLatencyMsRef.current * 0.75 + elapsed * 0.25;
          requestStartedAtRef.current.delete(event.data.requestId);
        }
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!workerRef.current) {
      return;
    }

    setReady(false);
    setError("");
    workerRef.current.postMessage({ type: "reload", sources, supplementalTracks });
  }, [reloadKey]);

  useEffect(() => {
    const worker = workerRef.current;

    if (!worker || !ready) {
      return;
    }

    const previewRequestId = ++requestIdRef.current;
    requestStartedAtRef.current.set(previewRequestId, performance.now());
    worker.postMessage({ type: "search", query, requestId: previewRequestId, limit: PREVIEW_LIMIT });

    const debounceMs = Math.min(
      MAX_DEBOUNCE_MS,
      Math.max(MIN_DEBOUNCE_MS, Math.round(100 + searchLatencyMsRef.current * 4)),
    );
    const timeout = window.setTimeout(() => {
      const requestId = ++requestIdRef.current;
      requestStartedAtRef.current.set(requestId, performance.now());
      worker.postMessage({ type: "search", query, requestId, limit: RESULT_LIMIT });
    }, debounceMs);

    return () => window.clearTimeout(timeout);
  }, [query, ready]);

  return {
    error,
    isIndexing: !ready,
    results: resultIds.map((id) => itemMap.get(id)).filter((entry): entry is UnifiedTrack => Boolean(entry)),
  };
};
