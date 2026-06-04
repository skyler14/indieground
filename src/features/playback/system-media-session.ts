import type { Track } from "../../domain/models";

export interface SystemMediaSessionControls {
  nextTrack: () => void;
  pause: () => void;
  play: () => void;
  previousTrack: () => void;
  seek: (valueMs: number) => void;
  seekRelative: (deltaMs: number) => void;
}

export interface SystemMediaSessionSnapshot {
  durationMs: number;
  isPlaying: boolean;
  progressMs: number;
  track: Track;
}

export interface SystemMediaSessionOptions {
  shortSkips?: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const supportsMediaSession = () => typeof navigator !== "undefined" && "mediaSession" in navigator;

const inferArtworkMimeType = (track: Track) => {
  if (track.artworkMimeType) {
    return track.artworkMimeType;
  }

  if (track.artworkUrl.startsWith("data:image/")) {
    return track.artworkUrl.slice("data:".length, track.artworkUrl.indexOf(";"));
  }

  if (track.artworkUrl.includes(".webp")) {
    return "image/webp";
  }

  if (track.artworkUrl.includes(".png")) {
    return "image/png";
  }

  return "image/jpeg";
};

const setActionHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // Browser/device support differs per action.
  }
};

export const bindSystemMediaSessionControls = (
  controls: SystemMediaSessionControls,
  options: SystemMediaSessionOptions = {},
) => {
  if (!supportsMediaSession()) {
    return () => {};
  }

  const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
    play: () => controls.play(),
    pause: () => controls.pause(),
    previoustrack: () => controls.previousTrack(),
    nexttrack: () => controls.nextTrack(),
    seekto: (details) => {
      if (typeof details.seekTime === "number") {
        controls.seek(details.seekTime * 1000);
      }
    },
  };

  if (options.shortSkips) {
    actions.seekbackward = (details) => controls.seekRelative(-((details.seekOffset ?? 10) * 1000));
    actions.seekforward = (details) => controls.seekRelative((details.seekOffset ?? 10) * 1000);
  }

  for (const [action, handler] of Object.entries(actions) as [MediaSessionAction, MediaSessionActionHandler][]) {
    setActionHandler(action, handler);
  }

  return () => {
    for (const action of Object.keys(actions) as MediaSessionAction[]) {
      setActionHandler(action, null);
    }
  };
};

export const syncSystemMediaSession = ({ durationMs, isPlaying, progressMs, track }: SystemMediaSessionSnapshot) => {
  if (!supportsMediaSession()) {
    return;
  }

  if ("MediaMetadata" in window) {
    const artworkMimeType = inferArtworkMimeType(track);
    const artworkSrc = track.artworkThumbUrl || track.artworkUrl;

    navigator.mediaSession.metadata = new MediaMetadata({
      album: track.album,
      artist: track.artist,
      artwork: artworkSrc
        ? [
            { src: artworkSrc, sizes: "96x96", type: artworkMimeType },
            { src: artworkSrc, sizes: "256x256", type: artworkMimeType },
            { src: artworkSrc, sizes: "512x512", type: artworkMimeType },
          ]
        : [],
      title: track.title,
    });
  }

  navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";

  if ("setPositionState" in navigator.mediaSession && Number.isFinite(durationMs) && durationMs > 0) {
    try {
      navigator.mediaSession.setPositionState({
        duration: durationMs / 1000,
        playbackRate: 1,
        position: clamp(progressMs, 0, durationMs) / 1000,
      });
    } catch {
      // Some browsers reject position updates before the audio element has enough state.
    }
  }
};
