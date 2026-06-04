export type UrlImportIntent =
  | { kind: "youtube-video"; normalizedUrl: string; videoId: string; playlistId?: string }
  | { kind: "youtube-playlist"; normalizedUrl: string; playlistId: string }
  | { kind: "manifest-url"; normalizedUrl: string };

const normalizeYoutubeId = (value: string | null) => value?.trim() || null;

export const analyzeUrlImportTarget = (input: string): UrlImportIntent | null => {
  const trimmed = input.trim();

  if (!trimmed) {
    return null;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      const videoId = normalizeYoutubeId(url.pathname.split("/").filter(Boolean)[0] ?? null);

      if (videoId) {
        const playlistId = normalizeYoutubeId(url.searchParams.get("list"));
        return { kind: "youtube-video", normalizedUrl: url.toString(), playlistId: playlistId ?? undefined, videoId };
      }
    }

    if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      const playlistId = normalizeYoutubeId(url.searchParams.get("list"));
      const videoId = normalizeYoutubeId(url.searchParams.get("v"));

      if (url.pathname === "/playlist" && playlistId) {
        return { kind: "youtube-playlist", normalizedUrl: url.toString(), playlistId };
      }

      if ((url.pathname === "/watch" || url.pathname.startsWith("/shorts/")) && videoId) {
        return { kind: "youtube-video", normalizedUrl: url.toString(), playlistId: playlistId ?? undefined, videoId };
      }

      if (url.pathname.startsWith("/shorts/")) {
        const shortId = normalizeYoutubeId(url.pathname.split("/").filter(Boolean)[1] ?? null);

        if (shortId) {
          return { kind: "youtube-video", normalizedUrl: url.toString(), videoId: shortId };
        }
      }
    }

    return { kind: "manifest-url", normalizedUrl: url.toString() };
  } catch {
    return null;
  }
};
