import type { ImportRouteDraft, Source, Track } from "../../domain/models";

interface ManifestIntent {
  kind: "manifest-url";
  normalizedUrl: string;
}

type ManifestNode = Record<string, unknown>;

const AUDIO_EXTENSIONS = new Set(["aac", "flac", "m4a", "mp3", "ogg", "opus", "wav", "webm"]);
const MAX_MANIFEST_TRACKS = 80_000;
const MANIFEST_ARTWORK_PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

const slugify = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "manifest";

const hashString = (value: string) => {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
};

const stableTrackKey = (value: string) => `${hashString(`primary:${value}`)}${hashString(`secondary:${value}`)}`;

const isRecord = (value: unknown): value is ManifestNode =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const hasAudioExtension = (fileName: string) => {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return AUDIO_EXTENSIONS.has(extension);
};

const stripExtension = (fileName: string) => fileName.replace(/\.[^.]+$/, "");

const deriveTrackTitle = (fileName: string) =>
  stripExtension(fileName)
    .replace(/^\s*\d{1,3}\s*[-._)]\s*/, "")
    .trim() || stripExtension(fileName);

const encodePath = (segments: string[]) => segments.map((segment) => encodeURIComponent(segment)).join("/");

const buildBaseUrl = (manifestUrl: string) => new URL(".", manifestUrl).toString();

export const buildManifestTrackStreamUrl = (streamBaseUrl: string, relativePath: string) =>
  new URL(encodePath(relativePath.split("/").filter(Boolean)), streamBaseUrl.endsWith("/") ? streamBaseUrl : `${streamBaseUrl}/`).toString();

const makeManifestSource = (intent: ManifestIntent, name?: string, streamBaseUrl?: string): Source => {
  const fallbackName = new URL(intent.normalizedUrl).pathname.split("/").filter(Boolean).at(-1) || new URL(intent.normalizedUrl).host;
  const label = name?.trim() || fallbackName;
  const baseUrl = streamBaseUrl?.trim() || buildBaseUrl(intent.normalizedUrl);

  return {
    connectionMode: "remote-manifest",
    groupLabel: label,
    id: `manifest:${slugify(label)}:${hashString(intent.normalizedUrl)}`,
    kind: "public-manifest",
    location: intent.normalizedUrl,
    name: label,
    online: true,
    priority: 11,
    streamBaseUrl: baseUrl,
    streamBaseUrls: [baseUrl],
  };
};

const makeDraft = (intent: ManifestIntent, label: string, trackCount: number): ImportRouteDraft => ({
  createdAt: new Date().toISOString(),
  description: `Indexed ${trackCount} manifest track${trackCount === 1 ? "" : "s"} as remote stream metadata.`,
  id: crypto.randomUUID(),
  kind: "manifest-url",
  label,
  status: "imported",
  target: intent.normalizedUrl,
});

const collectTracks = (input: {
  manifestUrl: string;
  node: ManifestNode;
  path: string[];
  source: Source;
  tracks: Track[];
}) => {
  if (input.tracks.length >= MAX_MANIFEST_TRACKS) {
    return;
  }

  const files = Array.isArray(input.node.files) ? input.node.files : [];

  for (const file of files) {
    if (typeof file !== "string" || !hasAudioExtension(file) || input.tracks.length >= MAX_MANIFEST_TRACKS) {
      continue;
    }

    const fullPath = [...input.path, file];
    const artist = input.path[0] || input.source.name;
    const album = input.path[1] || input.source.name;
    const title = deriveTrackTitle(file);
    const pathKey = fullPath.join("/");

    input.tracks.push({
      album,
      artist,
      artworkThumbUrl: MANIFEST_ARTWORK_PLACEHOLDER,
      artworkUrl: MANIFEST_ARTWORK_PLACEHOLDER,
      duration: 0,
      fileName: file,
      id: `manifest:${stableTrackKey(`${input.source.id}:${pathKey}`)}`,
      mimeType: file.endsWith(".opus") ? "audio/opus" : undefined,
      relativePath: pathKey,
      sourceId: input.source.id,
      streamUrl: "",
      tags: ["manifest"],
      title,
    });
  }

  for (const [key, value] of Object.entries(input.node)) {
    if (key === "files" || !isRecord(value)) {
      continue;
    }

    collectTracks({
      manifestUrl: input.manifestUrl,
      node: value,
      path: [...input.path, key],
      source: input.source,
      tracks: input.tracks,
    });
  }
};

export const resolveManifestImport = async (intent: ManifestIntent, name?: string, streamBaseUrl?: string) => {
  const response = await fetch(intent.normalizedUrl);

  if (!response.ok) {
    throw new Error(`Manifest request failed with ${response.status}`);
  }

  const manifest = (await response.json()) as unknown;

  if (!isRecord(manifest)) {
    throw new Error("Manifest did not contain a JSON object.");
  }

  const source = makeManifestSource(intent, name, streamBaseUrl);
  const tracks: Track[] = [];

  collectTracks({
    manifestUrl: intent.normalizedUrl,
    node: manifest,
    path: [],
    source,
    tracks,
  });

  return {
    draft: makeDraft(intent, source.name, tracks.length),
    source,
    tracks,
  };
};
