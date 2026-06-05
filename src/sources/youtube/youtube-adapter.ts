import type { ImportRouteDraft, Source, Track } from "../../domain/models";

interface YouTubeVideoIntent {
  kind: "youtube-video";
  normalizedUrl: string;
  playlistId?: string;
  videoId: string;
}

interface YouTubePlaylistIntent {
  kind: "youtube-playlist";
  normalizedUrl: string;
  playlistId: string;
}

type YouTubeIntent = YouTubeVideoIntent | YouTubePlaylistIntent;

type InnertubeModule = typeof import("youtubei.js");

let clientPromise: Promise<InstanceType<InnertubeModule["Innertube"]>> | null = null;

const slugify = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "youtube";

const getYouTubeClient = async () => {
  if (!clientPromise) {
    clientPromise = import("youtubei.js").then(({ Innertube }) => Innertube.create());
  }

  return clientPromise;
};

const asText = (value: unknown) => {
  if (typeof value === "string") {
    return value;
  }

  if (value && typeof value === "object") {
    if ("text" in value && typeof value.text === "string") {
      return value.text;
    }

    if ("toString" in value && typeof value.toString === "function") {
      const rendered = value.toString();

      if (typeof rendered === "string" && rendered !== "[object Object]") {
        return rendered;
      }
    }
  }

  return "";
};

const pickBestThumbnail = (thumbnails: Array<{ height?: number; url?: string; width?: number }> | undefined) =>
  [...(thumbnails ?? [])].sort((left, right) => (right.width ?? 0) * (right.height ?? 0) - (left.width ?? 0) * (left.height ?? 0))[0]?.url ?? "";

const makeYoutubeSource = (intent: YouTubeIntent, name?: string): Source => ({
  connectionMode: "youtube",
  id: `youtube:${slugify(name?.trim() || "YouTube")}`,
  groupLabel: name?.trim() || "YouTube",
  kind: "external-video",
  location: intent.normalizedUrl,
  name: name?.trim() || "YouTube",
  online: true,
  priority: 12,
});

const makeDraft = (intent: YouTubeIntent, label: string, trackCount: number): ImportRouteDraft => ({
  createdAt: new Date().toISOString(),
  description:
    intent.kind === "youtube-playlist"
      ? `Registered ${trackCount} YouTube playlist track${trackCount === 1 ? "" : "s"} for external playback.`
      : "Registered a YouTube video for external playback.",
  id: crypto.randomUUID(),
  kind: "youtube-url",
  label,
  status: "imported",
  target: intent.normalizedUrl,
});

const buildYoutubeTrack = (input: {
  album: string;
  artist: string;
  duration: number;
  playlistId?: string;
  sourceId: string;
  thumbnailUrl: string;
  title: string;
  videoId: string;
  url: string;
}): Track => ({
  album: input.album,
  artist: input.artist,
  artworkSource: "remote-thumbnail",
  artworkThumbUrl: input.thumbnailUrl,
  artworkUrl: input.thumbnailUrl,
  duration: input.duration,
  externalStream: {
    id: input.videoId,
    playlistId: input.playlistId,
    provider: "youtube",
    url: input.url,
  },
  fileName: `${input.videoId}.youtube`,
  id: `youtube:${input.videoId}`,
  mimeType: "audio/webm",
  sourceId: input.sourceId,
  streamResolver: "youtube",
  streamUrl: "",
  tags: ["youtube"],
  title: input.title,
});

const resolveYouTubeVideoImport = async (intent: YouTubeVideoIntent, name?: string) => {
  const youtube = await getYouTubeClient();
  const info = await youtube.getBasicInfo(intent.videoId);
  const source = makeYoutubeSource(intent, name);
  const artist = asText(info.basic_info.author) || asText(info.basic_info.channel) || "YouTube";
  const title = asText(info.basic_info.title) || intent.videoId;
  const thumbnailUrl = pickBestThumbnail(info.basic_info.thumbnail);
  const playlistLabel = intent.playlistId ? `YouTube Mix ${intent.playlistId}` : "YouTube";
  const duration = typeof info.basic_info.duration === "number" ? info.basic_info.duration : 0;
  const track = buildYoutubeTrack({
    album: playlistLabel,
    artist,
    duration,
    playlistId: intent.playlistId,
    sourceId: source.id,
    thumbnailUrl,
    title,
    url: intent.normalizedUrl,
    videoId: intent.videoId,
  });

  return {
    draft: makeDraft(intent, name?.trim() || title, 1),
    source,
    tracks: [track],
  };
};

const resolveYouTubePlaylistImport = async (intent: YouTubePlaylistIntent, name?: string) => {
  const youtube = await getYouTubeClient();
  let playlist = await youtube.getPlaylist(intent.playlistId);
  const source = makeYoutubeSource(intent, name);
  const tracks: Track[] = [];
  const maxItems = 100;

  const pushItems = (items: Array<any>) => {
    for (const item of items) {
      if (!item?.id || item.is_live || item.is_upcoming || item.is_playable === false) {
        continue;
      }

      tracks.push(
        buildYoutubeTrack({
          album: playlist.info.title || source.name,
          artist: asText(item.author?.name) || "YouTube",
          duration: Number.isFinite(item.duration?.seconds) ? item.duration.seconds : 0,
          playlistId: intent.playlistId,
          sourceId: source.id,
          thumbnailUrl: pickBestThumbnail(item.thumbnails),
          title: asText(item.title) || `Video ${item.id}`,
          url: item.endpoint?.metadata?.url || intent.normalizedUrl,
          videoId: item.id,
        }),
      );

      if (tracks.length >= maxItems) {
        break;
      }
    }
  };

  pushItems(playlist.items as Array<any>);

  while (playlist.has_continuation && tracks.length < maxItems) {
    playlist = await playlist.getContinuation();
    pushItems(playlist.items as Array<any>);
  }

  const label = name?.trim() || "YouTube";
  source.name = label;

  return {
    draft: makeDraft(intent, name?.trim() || playlist.info.title || label, tracks.length),
    source,
    tracks,
  };
};

export const resolveYouTubeImport = async (intent: YouTubeIntent, name?: string) => {
  if (intent.kind === "youtube-playlist") {
    return resolveYouTubePlaylistImport(intent, name);
  }

  return resolveYouTubeVideoImport(intent, name);
};

export const resolveYouTubeTrackStream = async (track: Track) => {
  const videoId = track.externalStream?.id;

  if (!videoId) {
    throw new Error(`YouTube track is missing a video id: ${track.id}`);
  }

  const youtube = await getYouTubeClient();
  const info = await youtube.getBasicInfo(videoId);
  const format = info.chooseFormat({ format: "any", quality: "best", type: "audio" });

  if (format.url) {
    return format.url;
  }

  try {
    const deciphered = await format.decipher(youtube.session.player);

    if (deciphered) {
      return deciphered;
    }
  } catch {
    // Fall through to byte-stream fallback.
  }

  const stream = await youtube.download(videoId, { format: "any", quality: "best", type: "audio" });
  const blob = await new Response(stream).blob();
  return URL.createObjectURL(blob);
};
