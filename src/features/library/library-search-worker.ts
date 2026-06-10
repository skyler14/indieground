import type { Source, Track } from "../../domain/models";
import {
  REGISTERED_TRACK_STORE,
  TRACK_STORE,
  openLocalLibraryDatabase,
  openRegisteredCatalogDatabase,
} from "./local-library-db";

interface LibrarySearchDocument {
  id: string;
  text: string;
  title: string;
}

interface StoredTrackRecord {
  track: Track;
}

type SearchWorkerRequest =
  | { type: "reload"; sources: Source[]; supplementalTracks: Track[] }
  | { type: "search"; query: string; requestId: number; limit: number };

type SearchWorkerResponse =
  | { type: "ready"; count: number }
  | { type: "results"; ids: string[]; requestId: number }
  | { type: "error"; message: string };

const records: LibrarySearchDocument[] = [];
let tokenEntries: Array<[string, number[]]> = [];

const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase();

// Mirrors TLMC's Bloodhound tokenizer: words stay intact while CJK and symbols remain searchable.
const tokenize = (value: string) =>
  (normalize(value).match(/[^\s\w[\]]|([^\s\W]+)/gi) ?? [])
    .filter((token) => token.length <= 64)
    .slice(0, 96);

const requestToPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const loadStoreRecords = async <T>(openDatabase: () => Promise<IDBDatabase>, storeName: string) => {
  const db = await openDatabase();

  try {
    if (!db.objectStoreNames.contains(storeName)) {
      return [];
    }

    const transaction = db.transaction(storeName, "readonly");
    return await requestToPromise(transaction.objectStore(storeName).getAll() as IDBRequest<T[]>);
  } finally {
    db.close();
  }
};

const buildDocument = (track: Track, source?: Source): LibrarySearchDocument => ({
  id: track.id,
  text: [
    track.title.slice(0, 256),
    track.artist.slice(0, 192),
    track.album.slice(0, 256),
    track.albumArtist?.slice(0, 192) ?? "",
    track.genres?.join(" ") ?? "",
    track.composer?.slice(0, 192) ?? "",
    track.relativePath?.slice(0, 512) ?? "",
    track.tags?.join(" ") ?? "",
    track.externalStream?.provider ?? "",
    source?.name ?? "",
    source?.groupLabel ?? "",
    source?.kind ?? "",
    source?.connectionMode ?? "",
  ].join(" "),
  title: track.title,
});

const loadDocuments = async (sources: Source[], supplementalTracks: Track[]) => {
  const [registeredTracks, localRecords] = await Promise.all([
    loadStoreRecords<Track>(openRegisteredCatalogDatabase, REGISTERED_TRACK_STORE),
    loadStoreRecords<StoredTrackRecord>(openLocalLibraryDatabase, TRACK_STORE),
  ]);
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  const tracks = [
    ...registeredTracks,
    ...localRecords.map((record) => record.track),
    ...supplementalTracks,
  ];
  const uniqueTracks = new Map(tracks.map((track) => [track.id, track]));
  return [...uniqueTracks.values()].map((track) => buildDocument(track, sourceMap.get(track.sourceId)));
};

const lowerBound = (value: string) => {
  let low = 0;
  let high = tokenEntries.length;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if (tokenEntries[middle][0] < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
};

const matchingRecordIds = (prefix: string) => {
  const matches = new Set<number>();

  for (let index = lowerBound(prefix); index < tokenEntries.length; index += 1) {
    const [token, recordIds] = tokenEntries[index];

    if (!token.startsWith(prefix)) {
      break;
    }

    for (const recordId of recordIds) {
      matches.add(recordId);
    }
  }

  return matches;
};

const buildIndex = (nextRecords: LibrarySearchDocument[]) => {
  records.length = 0;

  for (const record of nextRecords) {
    records.push({ ...record, text: normalize(record.text), title: normalize(record.title) });
  }

  const tokenMap = new Map<string, number[]>();

  records.forEach((record, recordId) => {
    for (const token of new Set(tokenize(record.text))) {
      const postings = tokenMap.get(token);

      if (postings) {
        postings.push(recordId);
      } else {
        tokenMap.set(token, [recordId]);
      }
    }
  });

  tokenEntries = [...tokenMap.entries()].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
};

const search = (query: string, limit: number) => {
  const normalizedQuery = normalize(query.trim());
  const queryTokens = [...new Set(tokenize(normalizedQuery))];

  if (!queryTokens.length) {
    return records.slice(0, limit).map((record) => record.id);
  }

  const tokenMatches = queryTokens.map(matchingRecordIds).sort((left, right) => left.size - right.size);
  const candidates = tokenMatches[0] ?? new Set<number>();

  for (const candidate of [...candidates]) {
    if (tokenMatches.some((matches) => !matches.has(candidate))) {
      candidates.delete(candidate);
    }
  }

  return [...candidates]
    .map((recordId) => ({
      recordId,
      score:
        (records[recordId].title.startsWith(normalizedQuery) ? 4 : 0) +
        (records[recordId].text.includes(normalizedQuery) ? 2 : 0),
    }))
    .sort((left, right) => right.score - left.score || left.recordId - right.recordId)
    .slice(0, limit)
    .map(({ recordId }) => records[recordId].id);
};

self.addEventListener("message", (event: MessageEvent<SearchWorkerRequest>) => {
  if (event.data.type === "reload") {
    void loadDocuments(event.data.sources, event.data.supplementalTracks)
      .then((documents) => {
        buildIndex(documents);
        self.postMessage({ type: "ready", count: records.length } satisfies SearchWorkerResponse);
      })
      .catch((error) => {
        self.postMessage({
          type: "error",
          message: error instanceof Error ? error.message : "Search index failed to load.",
        } satisfies SearchWorkerResponse);
      });
    return;
  }

  self.postMessage({
    type: "results",
    ids: search(event.data.query, event.data.limit),
    requestId: event.data.requestId,
  } satisfies SearchWorkerResponse);
});

export {};
