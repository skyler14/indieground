import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { playbackSession, tracks } from "../../domain/mock-data";
import { sourceOriginLabel } from "../../domain/library";
import type { SourceKind, Track } from "../../domain/models";
import { useLocalLibrary } from "../library/LocalLibraryProvider";
import { getPlaybackAudio, syncResolvedObjectUrl } from "./playback-engine";

type RepeatMode = "off" | "all" | "one";
type BackdropMode = "artwork" | "theme";

interface PlaybackContextValue {
  library: Track[];
  currentTrack: Track;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  playerOpen: boolean;
  backdropMode: BackdropMode;
  cacheBudgetMb: number;
  pinnedTrackIds: string[];
  sourceStatus: string;
  playTrack: (track: Track, queue?: Track[]) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  seek: (value: number) => void;
  seekRelative: (deltaMs: number) => void;
  togglePlayer: (value?: boolean) => void;
  togglePinned: (trackId: string) => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;
  setBackdropMode: (mode: BackdropMode) => void;
  setCacheBudgetMb: (value: number) => void;
}

const STORAGE_KEY = "indieground:playback-state";

const PlaybackContext = createContext<PlaybackContextValue | null>(null);

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export const PlaybackProvider = ({ children }: PropsWithChildren) => {
  const { resolveTrackStream, unifiedTracks } = useLocalLibrary();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasRestoredStateRef = useRef(false);
  const isPlayingRef = useRef(false);
  const allTracks = useMemo(() => unifiedTracks.map((entry) => entry.track), [unifiedTracks]);
  const [queue, setQueue] = useState<Track[]>(
    playbackSession.queueTrackIds
      .map((trackId) => tracks.find((candidate) => candidate.id === trackId))
      .filter((track): track is Track => Boolean(track)),
  );
  const [queueIndex, setQueueIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progressMs, setProgressMs] = useState(0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [backdropMode, setBackdropMode] = useState<BackdropMode>("artwork");
  const [cacheBudgetMb, setCacheBudgetMb] = useState(1024);
  const [pinnedTrackIds, setPinnedTrackIds] = useState<string[]>(["cache-signal-06"]);

  const currentTrack = queue[queueIndex] ?? allTracks[0];
  const durationMs = currentTrack.duration * 1000;
  const currentSource = unifiedTracks.find((entry) => entry.track.id === currentTrack.id)?.resolvedSource ?? "public-manifest";
  const sourceStatus = sourceOriginLabel[currentSource as SourceKind];

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const audio = getPlaybackAudio();
    audioRef.current = audio;

    const handleTimeUpdate = () => {
      setProgressMs(audio.currentTime * 1000);
    };

    audio.addEventListener("timeupdate", handleTimeUpdate);

    const storedState = window.localStorage.getItem(STORAGE_KEY);

    if (storedState) {
      try {
        const parsed = JSON.parse(storedState) as Partial<{
          queueIds: string[];
          queueIndex: number;
          progressMs: number;
          repeatMode: RepeatMode;
          shuffleEnabled: boolean;
          backdropMode: BackdropMode;
          cacheBudgetMb: number;
          pinnedTrackIds: string[];
        }>;

        setProgressMs(audio.currentTime ? audio.currentTime * 1000 : (parsed.progressMs ?? playbackSession.positionMs));
        setRepeatMode(parsed.repeatMode ?? "off");
        setShuffleEnabled(parsed.shuffleEnabled ?? false);
        setBackdropMode(parsed.backdropMode ?? "artwork");
        setCacheBudgetMb(parsed.cacheBudgetMb ?? 1024);
        setPinnedTrackIds(parsed.pinnedTrackIds ?? ["cache-signal-06"]);
        setIsPlaying(!audio.paused);
      } catch {
        setProgressMs(audio.currentTime ? audio.currentTime * 1000 : playbackSession.positionMs);
        setIsPlaying(!audio.paused);
      }
    } else {
      setProgressMs(audio.currentTime ? audio.currentTime * 1000 : playbackSession.positionMs);
      setIsPlaying(audio.src ? !audio.paused : playbackSession.playing);
    }

    return () => {
      audio.removeEventListener("timeupdate", handleTimeUpdate);
    };
  }, []);

  useEffect(() => {
    if (!allTracks.length || hasRestoredStateRef.current) {
      return;
    }

    const storedState = window.localStorage.getItem(STORAGE_KEY);

    if (storedState) {
      try {
        const parsed = JSON.parse(storedState) as Partial<{
          queueIds: string[];
          queueIndex: number;
        }>;

        if (parsed.queueIds?.length) {
          const restoredQueue = parsed.queueIds
            .map((trackId) => allTracks.find((track) => track.id === trackId))
            .filter((track): track is Track => Boolean(track));

          if (restoredQueue.length) {
            setQueue(restoredQueue);
            setQueueIndex(clamp(parsed.queueIndex ?? 0, 0, restoredQueue.length - 1));
            hasRestoredStateRef.current = true;
            return;
          }
        }
      } catch {
        // Fall through to default hydration.
      }
    }

    setQueue((currentQueue) => {
      const hydratedQueue = currentQueue
        .map((queuedTrack) => allTracks.find((candidate) => candidate.id === queuedTrack.id) ?? queuedTrack)
        .filter((track): track is Track => Boolean(track));

      const nextQueue = hydratedQueue.length ? hydratedQueue : [allTracks[0]];
      const isSameQueue =
        currentQueue.length === nextQueue.length &&
        currentQueue.every((track, index) => track.id === nextQueue[index]?.id);

      if (isSameQueue) {
        return currentQueue;
      }

      return nextQueue;
    });
    hasRestoredStateRef.current = true;
  }, [allTracks]);

  useEffect(() => {
    const audio = audioRef.current;

    if (!audio) {
      return;
    }

    const handleEnded = () => {
      if (repeatMode === "one") {
        audio.currentTime = 0;
        void audio.play();
        return;
      }

      if (queueIndex < queue.length - 1) {
        setQueueIndex((index) => index + 1);
        setProgressMs(0);
        return;
      }

      if (repeatMode === "all") {
        setQueueIndex(0);
        setProgressMs(0);
        return;
      }

      setIsPlaying(false);
    };

    audio.addEventListener("ended", handleEnded);
    return () => audio.removeEventListener("ended", handleEnded);
  }, [queue.length, queueIndex, repeatMode]);

  useEffect(() => {
    const audio = audioRef.current;

    if (!audio) {
      return;
    }

    let active = true;

    const setSource = async () => {
      const needsResolvedStream = currentTrack.localOnly && !currentTrack.streamUrl;
      const nextStreamUrl = needsResolvedStream ? await resolveTrackStream(currentTrack.id) : currentTrack.streamUrl;

      if (!active) {
        if (needsResolvedStream) {
          syncResolvedObjectUrl(null);
          URL.revokeObjectURL(nextStreamUrl);
        }
        return;
      }

      if (needsResolvedStream) {
        syncResolvedObjectUrl(nextStreamUrl);
      } else {
        syncResolvedObjectUrl(null);
      }

      if (audio.src !== nextStreamUrl) {
        audio.pause();
        audio.src = nextStreamUrl;
        audio.currentTime = progressMs / 1000;
      }

      if (isPlayingRef.current) {
        void audio.play().catch(() => {
          setIsPlaying(false);
        });
      }
    };

    void setSource().catch(() => {
      setIsPlaying(false);
    });

    return () => {
      active = false;
    };
  }, [currentTrack.id, currentTrack.localOnly, currentTrack.streamUrl, resolveTrackStream]);

  useEffect(() => {
    const audio = audioRef.current;

    if (!audio) {
      return;
    }

    if (isPlaying) {
      if (audio.src) {
        void audio.play().catch(() => {
          setIsPlaying(false);
        });
      }
    } else {
      audio.pause();
    }
  }, [isPlaying]);

  useEffect(() => {
    if (!queue.length && allTracks.length) {
      setQueue([allTracks[0]]);
      setQueueIndex(0);
    }
  }, [allTracks, queue.length]);

  useEffect(() => {
    if (!queue.length) {
      setIsPlaying(false);
    }
  }, [queue.length]);

  useEffect(() => {
    if (queueIndex >= queue.length && queue.length) {
      setQueueIndex(queue.length - 1);
    }
  }, [queue.length, queueIndex]);

  useEffect(() => {
    const payload = JSON.stringify({
      queueIds: queue.map((track) => track.id),
      queueIndex,
      progressMs,
      repeatMode,
      shuffleEnabled,
      backdropMode,
      cacheBudgetMb,
      pinnedTrackIds,
    });

    window.localStorage.setItem(STORAGE_KEY, payload);
  }, [backdropMode, cacheBudgetMb, pinnedTrackIds, progressMs, queue, queueIndex, repeatMode, shuffleEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    const backdropImage =
      backdropMode === "artwork" ? `url("${currentTrack.artworkUrl}")` : "var(--theme-gradients-shell)";
    const backdropOpacity = backdropMode === "artwork" ? "0.44" : "0.26";

    root.style.setProperty("--playback-backdrop-image", backdropImage);
    root.style.setProperty("--playback-backdrop-opacity", backdropOpacity);
  }, [backdropMode, currentTrack.artworkUrl]);

  const playTrack = (track: Track, nextQueue?: Track[]) => {
    const effectiveQueue = nextQueue?.length ? nextQueue : queue;
    const targetQueue = effectiveQueue.some((candidate) => candidate.id === track.id)
      ? effectiveQueue
      : [track, ...effectiveQueue];
    const nextIndex = targetQueue.findIndex((candidate) => candidate.id === track.id);

    setQueue(targetQueue);
    setQueueIndex(Math.max(nextIndex, 0));
    setProgressMs(0);
    setIsPlaying(true);
  };

  const nextTrack = () => {
    if (shuffleEnabled && queue.length > 1) {
      setQueueIndex(Math.floor(Math.random() * queue.length));
      setProgressMs(0);
      return;
    }

    if (queueIndex < queue.length - 1) {
      setQueueIndex((index) => index + 1);
      setProgressMs(0);
      return;
    }

    if (repeatMode === "all") {
      setQueueIndex(0);
      setProgressMs(0);
    }
  };

  const previousTrack = () => {
    if (progressMs > 4_000) {
      seek(0);
      return;
    }

    if (queueIndex > 0) {
      setQueueIndex((index) => index - 1);
      setProgressMs(0);
    }
  };

  const seek = (value: number) => {
    const clamped = clamp(value, 0, durationMs);
    setProgressMs(clamped);

    if (audioRef.current) {
      audioRef.current.currentTime = clamped / 1000;
    }
  };

  const seekRelative = (deltaMs: number) => {
    seek(progressMs + deltaMs);
  };

  const cycleRepeatMode = () => {
    setRepeatMode((mode) => (mode === "off" ? "all" : mode === "all" ? "one" : "off"));
  };

  const contextValue = useMemo<PlaybackContextValue>(
    () => ({
      library: allTracks,
      currentTrack,
      queue,
      queueIndex,
      isPlaying,
      progressMs,
      durationMs,
      repeatMode,
      shuffleEnabled,
      playerOpen,
      backdropMode,
      cacheBudgetMb,
      pinnedTrackIds,
      sourceStatus,
      playTrack,
      togglePlay: () => setIsPlaying((value) => !value),
      nextTrack,
      previousTrack,
      seek,
      seekRelative,
      togglePlayer: (value) => setPlayerOpen((current) => value ?? !current),
      togglePinned: (trackId) =>
        setPinnedTrackIds((current) =>
          current.includes(trackId)
            ? current.filter((candidate) => candidate !== trackId)
            : [...current, trackId],
        ),
      cycleRepeatMode,
      toggleShuffle: () => setShuffleEnabled((value) => !value),
      setBackdropMode,
      setCacheBudgetMb,
    }),
    [
      backdropMode,
      cacheBudgetMb,
      currentTrack,
      durationMs,
      isPlaying,
      pinnedTrackIds,
      playerOpen,
      progressMs,
      queue,
      queueIndex,
      repeatMode,
      shuffleEnabled,
      sourceStatus,
    ],
  );

  return <PlaybackContext.Provider value={contextValue}>{children}</PlaybackContext.Provider>;
};

export const usePlayback = () => {
  const context = useContext(PlaybackContext);

  if (!context) {
    throw new Error("usePlayback must be used within PlaybackProvider");
  }

  return context;
};
