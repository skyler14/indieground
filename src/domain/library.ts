import type { Source, SourceKind, Track, UnifiedTrack } from "./models";

const sourcePriorityOrder: SourceKind[] = [
  "local-import",
  "local-cache",
  "authorized-device",
  "user-remote",
  "public-manifest",
  "external-video",
];

export const mergeUnifiedLibrary = (tracks: Track[], sources: Source[]): UnifiedTrack[] => {
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  const merged = new Map<string, UnifiedTrack>();

  for (const track of tracks) {
    const key = track.contentHash ?? track.id;
    const sourceKind = sourceMap.get(track.sourceId)?.kind ?? "public-manifest";
    const existing = merged.get(key);

    if (!existing) {
      merged.set(key, {
        canonicalId: key,
        track,
        availability: [sourceKind],
        resolvedSource: sourceKind,
      });
      continue;
    }

    if (!existing.availability.includes(sourceKind)) {
      existing.availability.push(sourceKind);
    }

    const existingRank = sourcePriorityOrder.indexOf(existing.resolvedSource);
    const incomingRank = sourcePriorityOrder.indexOf(sourceKind);

    if (incomingRank !== -1 && incomingRank < existingRank) {
      existing.track = track;
      existing.resolvedSource = sourceKind;
    }
  }

  return [...merged.values()].sort((left, right) =>
    left.track.artist.localeCompare(right.track.artist) || left.track.title.localeCompare(right.track.title),
  );
};

export const sourceKindLabel: Record<SourceKind, string> = {
  "local-import": "Imported",
  "local-cache": "Cached",
  "authorized-device": "On another device",
  "user-remote": "On my server",
  "public-manifest": "Public",
  "external-video": "Video stream",
};

export const sourceOriginLabel: Record<SourceKind, string> = {
  "local-import": "Playing imported local file",
  "local-cache": "Playing from cache",
  "authorized-device": "Streaming from authorized device",
  "user-remote": "Streaming from remote storage",
  "public-manifest": "Streaming from public rail",
  "external-video": "Streaming from external video",
};
