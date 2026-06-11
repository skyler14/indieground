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
import type { InfiniteJukeboxSettings, RepeatMode, SourceKind, Track, TrackLoopAnalysis } from "../../domain/models";
import { appTheme } from "../../theme/app-theme";
import { useLocalLibrary } from "../library/LocalLibraryProvider";
import { ensureTrackLoopAnalysis } from "./infinite-jukebox/analysis-store";
import { DEFAULT_INFINITE_JUKEBOX_SETTINGS, InfiniteBeatPlanner } from "./infinite-jukebox/runner";
import { getPlaybackAudio, syncResolvedObjectUrl } from "./playback-engine";
import { bindSystemMediaSessionControls, syncSystemMediaSession } from "./system-media-session";

type BackdropMode = "artwork" | "theme";
type InfiniteLoopAvailability = "idle" | "analyzing" | "ready" | "unavailable";

interface PlaybackContextValue {
  library: Track[];
  currentTrack: Track;
  queue: Track[];
  queueIndex: number;
  explicitQueueTrackIds: string[];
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
  infiniteLoopAvailability: InfiniteLoopAvailability;
  infiniteLoopAnalysis: TrackLoopAnalysis | null;
  infiniteJukeboxSettings: InfiniteJukeboxSettings;
  volume: number;
  isMuted: boolean;
  playTrack: (track: Track, queue?: Track[]) => void;
  playNext: (tracks: Track[]) => void;
  addToQueue: (tracks: Track[]) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  seek: (value: number) => void;
  seekRelative: (deltaMs: number) => void;
  togglePlayer: (value?: boolean) => void;
  togglePinned: (trackId: string) => void;
  setPinnedTracks: (trackIds: string[], pinned?: boolean) => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;
  setBackdropMode: (mode: BackdropMode) => void;
  setCacheBudgetMb: (value: number) => void;
  setInfiniteJukeboxSettings: (updates: Partial<InfiniteJukeboxSettings>) => void;
  setVolume: (value: number) => void;
  adjustVolume: (delta: number) => void;
  toggleMute: () => void;
}

const STORAGE_KEY = "indieground:playback-state";

const PlaybackContext = createContext<PlaybackContextValue | null>(null);

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const readMediaDurationMs = (audio: HTMLAudioElement) => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    return audio.duration * 1000;
  }

  if (audio.seekable.length) {
    const seekableEnd = audio.seekable.end(audio.seekable.length - 1);
    return Number.isFinite(seekableEnd) && seekableEnd > 0 ? seekableEnd * 1000 : 0;
  }

  return 0;
};

export const PlaybackProvider = ({ children }: PropsWithChildren) => {
  const {
    clearTrackStreamBinding,
    reportSourcePlaybackIssue,
    resolveTrackBlob,
    resolveTrackStreamCandidates,
    unifiedTracks,
    updateTrackMetadata,
  } = useLocalLibrary();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasRestoredStateRef = useRef(false);
  const isPlayingRef = useRef(false);
  const resolvedStreamUrlRef = useRef("");
  const streamCandidatesRef = useRef<string[]>([]);
  const streamCandidateIndexRef = useRef(0);
  const pendingSeekMsRef = useRef<number | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  const persistedDurationRef = useRef(new Map<string, number>());
  const infiniteLoopPlannerRef = useRef<InfiniteBeatPlanner | null>(null);
  const infiniteLoopFrameRef = useRef<number | null>(null);
  const infiniteLoopDebounceRef = useRef<number | null>(null);
  const mediaSessionHandlersRef = useRef({
    nextTrack: () => {},
    pause: () => {},
    play: () => {},
    previousTrack: () => {},
    seek: (_value: number) => {},
    seekRelative: (_deltaMs: number) => {},
  });
  const allTracks = useMemo(() => unifiedTracks.map((entry) => entry.track), [unifiedTracks]);
  const [queue, setQueue] = useState<Track[]>(
    playbackSession.queueTrackIds
      .map((trackId) => tracks.find((candidate) => candidate.id === trackId))
      .filter((track): track is Track => Boolean(track)),
  );
  const [queueIndex, setQueueIndex] = useState(0);
  const [explicitQueueTrackIds, setExplicitQueueTrackIds] = useState<string[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progressMs, setProgressMs] = useState(0);
  const [mediaDurationMs, setMediaDurationMs] = useState(0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [backdropMode, setBackdropMode] = useState<BackdropMode>("artwork");
  const [cacheBudgetMb, setCacheBudgetMb] = useState(1024);
  const [pinnedTrackIds, setPinnedTrackIds] = useState<string[]>(["cache-signal-06"]);
  const [infiniteLoopAvailability, setInfiniteLoopAvailability] = useState<InfiniteLoopAvailability>("idle");
  const [infiniteLoopAnalysis, setInfiniteLoopAnalysis] = useState<TrackLoopAnalysis | null>(null);
  const [infiniteJukeboxSettings, setInfiniteJukeboxSettingsState] = useState<InfiniteJukeboxSettings>(DEFAULT_INFINITE_JUKEBOX_SETTINGS);
  const [volume, setVolumeState] = useState(0.72);
  const [isMuted, setIsMuted] = useState(false);
  const lastAudibleVolumeRef = useRef(0.72);

  const currentTrack = queue[queueIndex] ?? allTracks[0];
  currentTrackRef.current = currentTrack;
  const durationMs = mediaDurationMs || currentTrack.duration * 1000;
  const currentSource = unifiedTracks.find((entry) => entry.track.id === currentTrack.id)?.resolvedSource ?? "public-manifest";
  const sourceStatus = sourceOriginLabel[currentSource as SourceKind];

  const syncInfiniteLoopPlanner = (playheadMs = 0) => {
    if (repeatMode !== "infinite") {
      infiniteLoopPlannerRef.current = null;
      return;
    }

    infiniteLoopPlannerRef.current?.syncToTime(playheadMs / 1000);
  };

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const audio = getPlaybackAudio();
    audioRef.current = audio;

    const handleTimeUpdate = () => {
      setProgressMs(audio.currentTime * 1000);
    };

    const syncMediaTimeline = () => {
      const nextDurationMs = readMediaDurationMs(audio);

      if (nextDurationMs > 0) {
        setMediaDurationMs(nextDurationMs);
        const track = currentTrackRef.current;
        const metadataDuration =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.round(audio.duration)
            : 0;

        if (
          track &&
          metadataDuration > 0 &&
          Math.abs(metadataDuration - track.duration) > 1 &&
          persistedDurationRef.current.get(track.id) !== metadataDuration
        ) {
          persistedDurationRef.current.set(track.id, metadataDuration);
          void updateTrackMetadata(track.id, { duration: metadataDuration });
        }
      }

      if (pendingSeekMsRef.current !== null && audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        const targetMs = nextDurationMs
          ? clamp(pendingSeekMsRef.current, 0, nextDurationMs)
          : Math.max(0, pendingSeekMsRef.current);
        audio.currentTime = targetMs / 1000;
        setProgressMs(targetMs);
        pendingSeekMsRef.current = null;
      }
    };

    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("loadedmetadata", syncMediaTimeline);
    audio.addEventListener("durationchange", syncMediaTimeline);
    audio.addEventListener("progress", syncMediaTimeline);

    const storedState = window.localStorage.getItem(STORAGE_KEY);

    if (storedState) {
      try {
        const parsed = JSON.parse(storedState) as Partial<{
          queueIds: string[];
          queueIndex: number;
          explicitQueueIds: string[];
          progressMs: number;
          repeatMode: RepeatMode;
          shuffleEnabled: boolean;
          backdropMode: BackdropMode;
          cacheBudgetMb: number;
          pinnedTrackIds: string[];
          infiniteJukeboxSettings: Partial<InfiniteJukeboxSettings>;
          volume: number;
          isMuted: boolean;
        }>;

        setProgressMs(audio.currentTime ? audio.currentTime * 1000 : (parsed.progressMs ?? playbackSession.positionMs));
        setRepeatMode(parsed.repeatMode ?? "off");
        setShuffleEnabled(parsed.shuffleEnabled ?? false);
        setBackdropMode(parsed.backdropMode ?? "artwork");
        setCacheBudgetMb(parsed.cacheBudgetMb ?? 1024);
        setPinnedTrackIds(parsed.pinnedTrackIds ?? ["cache-signal-06"]);
        setInfiniteJukeboxSettingsState({ ...DEFAULT_INFINITE_JUKEBOX_SETTINGS, ...parsed.infiniteJukeboxSettings });
        const restoredVolume = typeof parsed.volume === "number" ? clamp(parsed.volume, 0, 1) : 0.72;
        setVolumeState(restoredVolume);
        lastAudibleVolumeRef.current = restoredVolume > 0 ? restoredVolume : 0.72;
        setIsMuted(Boolean(parsed.isMuted));
        setIsPlaying(!audio.paused);
      } catch {
        setProgressMs(audio.currentTime ? audio.currentTime * 1000 : playbackSession.positionMs);
        setIsPlaying(!audio.paused);
      }
    } else {
      setProgressMs(audio.currentTime ? audio.currentTime * 1000 : playbackSession.positionMs);
      setIsPlaying(audio.src ? !audio.paused : playbackSession.playing);
    }

    audio.volume = volume;
    audio.muted = isMuted;

    return () => {
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("loadedmetadata", syncMediaTimeline);
      audio.removeEventListener("durationchange", syncMediaTimeline);
      audio.removeEventListener("progress", syncMediaTimeline);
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
          explicitQueueIds: string[];
        }>;

        if (parsed.queueIds?.length) {
          const restoredQueue = parsed.queueIds
            .map((trackId) => allTracks.find((track) => track.id === trackId))
            .filter((track): track is Track => Boolean(track));

          if (restoredQueue.length) {
            setQueue(restoredQueue);
            setQueueIndex(clamp(parsed.queueIndex ?? 0, 0, restoredQueue.length - 1));
            setExplicitQueueTrackIds(parsed.explicitQueueIds ?? []);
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
      if (repeatMode === "one" || repeatMode === "infinite") {
        audio.currentTime = 0;
        syncInfiniteLoopPlanner(0);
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
      const needsResolvedStream = Boolean(currentTrack.streamResolver) || (currentTrack.localOnly && !currentTrack.streamUrl) || currentTrack.tags?.includes("manifest") || !currentTrack.streamUrl;
      const candidates = needsResolvedStream ? await resolveTrackStreamCandidates(currentTrack.id) : [currentTrack.streamUrl];
      const nextStreamUrl = candidates[0] ?? "";
      streamCandidatesRef.current = candidates;
      streamCandidateIndexRef.current = 0;
      resolvedStreamUrlRef.current = nextStreamUrl;

      if (!active) {
        if (needsResolvedStream && nextStreamUrl.startsWith("blob:")) {
          syncResolvedObjectUrl(null);
          URL.revokeObjectURL(nextStreamUrl);
        }
        return;
      }

      if (needsResolvedStream && nextStreamUrl.startsWith("blob:")) {
        syncResolvedObjectUrl(nextStreamUrl);
      } else {
        syncResolvedObjectUrl(null);
      }

      if (!nextStreamUrl) {
        throw new Error(`No playback URL candidates for: ${currentTrack.id}`);
      }

      if (audio.src !== nextStreamUrl) {
        audio.pause();
        audio.src = nextStreamUrl;
        audio.load();

        if (progressMs > 0) {
          pendingSeekMsRef.current = progressMs;
        }
      }

      if (isPlayingRef.current) {
        void audio.play().catch(() => {
          setIsPlaying(false);
        });
      }
    };

    void setSource().catch((error) => {
      void reportSourcePlaybackIssue({
        failedUrl: resolvedStreamUrlRef.current || currentTrack.streamUrl,
        message: error instanceof Error ? error.message : "Unable to resolve playback URL.",
        relativePath: currentTrack.relativePath,
        sourceId: currentTrack.sourceId,
        trackId: currentTrack.id,
      });
      setIsPlaying(false);
    });

    return () => {
      active = false;
    };
  }, [currentTrack.id, currentTrack.localOnly, currentTrack.relativePath, currentTrack.sourceId, currentTrack.streamUrl, reportSourcePlaybackIssue, resolveTrackStreamCandidates]);

  useEffect(() => {
    setMediaDurationMs(0);
    pendingSeekMsRef.current = null;
  }, [currentTrack.id]);

  useEffect(() => {
    const audio = audioRef.current;

    if (!audio) {
      return;
    }

    const handleAudioError = () => {
      if (!audio.src) {
        return;
      }

      const nextIndex = streamCandidateIndexRef.current + 1;
      const nextCandidate = streamCandidatesRef.current[nextIndex];

      if (nextCandidate) {
        if (streamCandidateIndexRef.current === 0) {
          void clearTrackStreamBinding(currentTrack.id);
        }

        streamCandidateIndexRef.current = nextIndex;
        resolvedStreamUrlRef.current = nextCandidate;
        audio.src = nextCandidate;
        audio.currentTime = 0;

        if (isPlayingRef.current) {
          void audio.play().catch(() => {
            setIsPlaying(false);
          });
        }

        return;
      }

      void reportSourcePlaybackIssue({
        failedUrl: audio.src,
        message: "The browser could not load this audio URL.",
        relativePath: currentTrack.relativePath,
        sourceId: currentTrack.sourceId,
        trackId: currentTrack.id,
      });
    };

    audio.addEventListener("error", handleAudioError);
    return () => audio.removeEventListener("error", handleAudioError);
  }, [clearTrackStreamBinding, currentTrack.id, currentTrack.relativePath, currentTrack.sourceId, reportSourcePlaybackIssue]);

  useEffect(() => {
    const audio = audioRef.current;

    if (!audio) {
      return;
    }

    audio.volume = volume;
    audio.muted = isMuted;
  }, [isMuted, volume]);

  useEffect(() => {
    if (repeatMode !== "infinite") {
      if (infiniteLoopDebounceRef.current !== null) {
        window.clearTimeout(infiniteLoopDebounceRef.current);
        infiniteLoopDebounceRef.current = null;
      }
      setInfiniteLoopAvailability("idle");
      setInfiniteLoopAnalysis(null);
      infiniteLoopPlannerRef.current = null;
      return;
    }

    let active = true;
    setInfiniteLoopAvailability("idle");
    setInfiniteLoopAnalysis(null);
    infiniteLoopPlannerRef.current = null;

    infiniteLoopDebounceRef.current = window.setTimeout(() => {
      setInfiniteLoopAvailability("analyzing");

      void ensureTrackLoopAnalysis(currentTrack, {
        graphSettings: {
          centralityExclusionRadiusBeats: infiniteJukeboxSettings.centralityExclusionRadiusBeats,
        },
        resolveTrackBlob,
        resolveTrackStreamCandidates,
      }).then((analysis) => {
        if (!active) {
          return;
        }

        if (!analysis) {
          setInfiniteLoopAvailability("unavailable");
          return;
        }

        const planner = new InfiniteBeatPlanner(analysis, infiniteJukeboxSettings);
        planner.syncToTime(audioRef.current?.currentTime ?? 0);
        infiniteLoopPlannerRef.current = planner;
        setInfiniteLoopAnalysis(analysis);
        setInfiniteLoopAvailability("ready");
      });
    }, 1000);

    return () => {
      active = false;
      if (infiniteLoopDebounceRef.current !== null) {
        window.clearTimeout(infiniteLoopDebounceRef.current);
        infiniteLoopDebounceRef.current = null;
      }
    };
  }, [
    currentTrack.analysisFormat,
    currentTrack.analysisUrl,
    currentTrack.contentHash,
    currentTrack.id,
    currentTrack.localOnly,
    currentTrack.streamUrl,
    repeatMode,
    infiniteJukeboxSettings,
    resolveTrackBlob,
    resolveTrackStreamCandidates,
  ]);

  useEffect(() => {
    infiniteLoopPlannerRef.current?.updateSettings(infiniteJukeboxSettings);
  }, [infiniteJukeboxSettings]);

  useEffect(() => {
    if (repeatMode !== "infinite" || infiniteLoopAvailability !== "ready") {
      if (infiniteLoopFrameRef.current !== null) {
        cancelAnimationFrame(infiniteLoopFrameRef.current);
        infiniteLoopFrameRef.current = null;
      }
      return;
    }

    const audio = audioRef.current;

    if (!audio) {
      return;
    }

    const step = () => {
      const planner = infiniteLoopPlannerRef.current;

      if (planner && !audio.paused) {
        const advance = planner.advance(audio.currentTime);

        if (advance && advance.seekTargetSeconds !== null) {
          audio.currentTime = advance.seekTargetSeconds;
          setProgressMs(advance.seekTargetSeconds * 1000);
        }
      }

      infiniteLoopFrameRef.current = window.requestAnimationFrame(step);
    };

    infiniteLoopFrameRef.current = window.requestAnimationFrame(step);

    return () => {
      if (infiniteLoopFrameRef.current !== null) {
        cancelAnimationFrame(infiniteLoopFrameRef.current);
        infiniteLoopFrameRef.current = null;
      }
    };
  }, [infiniteLoopAvailability, repeatMode]);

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
      explicitQueueIds: explicitQueueTrackIds,
      progressMs,
      repeatMode,
      shuffleEnabled,
      backdropMode,
      cacheBudgetMb,
      pinnedTrackIds,
      infiniteJukeboxSettings,
      volume,
      isMuted,
    });

    window.localStorage.setItem(STORAGE_KEY, payload);
  }, [backdropMode, cacheBudgetMb, explicitQueueTrackIds, infiniteJukeboxSettings, isMuted, pinnedTrackIds, progressMs, queue, queueIndex, repeatMode, shuffleEnabled, volume]);

  useEffect(() => {
    const root = document.documentElement;
    const backdropImage =
      backdropMode === "artwork" ? `url("${currentTrack.artworkUrl}")` : "var(--theme-gradients-shell)";
    const backdropOpacity = backdropMode === "artwork" ? "0.44" : "0.26";
    const accent = backdropMode === "artwork" ? currentTrack.artworkTheme?.accent ?? appTheme.colors.accent : appTheme.colors.accent;
    const accentStrong =
      backdropMode === "artwork" ? currentTrack.artworkTheme?.accentStrong ?? appTheme.colors.accentStrong : appTheme.colors.accentStrong;
    const accentCool = backdropMode === "artwork" ? currentTrack.artworkTheme?.accentCool ?? appTheme.colors.accentCool : appTheme.colors.accentCool;
    const accentCoolSoft =
      backdropMode === "artwork"
        ? currentTrack.artworkTheme?.accentCoolSoft ?? appTheme.colors.accentCoolSoft
        : appTheme.colors.accentCoolSoft;

    root.style.setProperty("--playback-backdrop-image", backdropImage);
    root.style.setProperty("--playback-backdrop-opacity", backdropOpacity);
    root.style.setProperty("--theme-colors-accent", accent);
    root.style.setProperty("--theme-colors-accentStrong", accentStrong);
    root.style.setProperty("--theme-colors-accentCool", accentCool);
    root.style.setProperty("--theme-colors-accentCoolSoft", accentCoolSoft);
  }, [backdropMode, currentTrack.artworkTheme, currentTrack.artworkUrl]);

  const playTrack = (track: Track, nextQueue?: Track[]) => {
    const effectiveQueue = nextQueue?.length ? nextQueue : queue;
    const targetQueue = effectiveQueue.some((candidate) => candidate.id === track.id)
      ? effectiveQueue
      : [track, ...effectiveQueue];
    const nextIndex = targetQueue.findIndex((candidate) => candidate.id === track.id);

    setQueue(targetQueue);
    setQueueIndex(Math.max(nextIndex, 0));
    setExplicitQueueTrackIds([]);
    setProgressMs(0);
    syncInfiniteLoopPlanner(0);
    setIsPlaying(true);
  };

  const uniqueTracks = (tracksToQueue: Track[]) =>
    tracksToQueue.filter((track, index, list) => list.findIndex((candidate) => candidate.id === track.id) === index);

  const markExplicitQueueTracks = (tracksToQueue: Track[]) => {
    setExplicitQueueTrackIds((current) => [...new Set([...current, ...tracksToQueue.map((track) => track.id)])]);
  };

  const playNext = (tracksToQueue: Track[]) => {
    const nextTracks = uniqueTracks(tracksToQueue);

    if (!nextTracks.length) {
      return;
    }

    setQueue((currentQueue) => {
      const insertIds = new Set(nextTracks.map((track) => track.id));
      const withoutInserted = currentQueue.filter((track) => !insertIds.has(track.id));
      const currentIndex = Math.max(0, withoutInserted.findIndex((track) => track.id === currentTrack.id));
      setQueueIndex(currentIndex);
      return [
        ...withoutInserted.slice(0, currentIndex + 1),
        ...nextTracks,
        ...withoutInserted.slice(currentIndex + 1),
      ];
    });
    markExplicitQueueTracks(nextTracks);
  };

  const addToQueue = (tracksToQueue: Track[]) => {
    const nextTracks = uniqueTracks(tracksToQueue);

    if (!nextTracks.length) {
      return;
    }

    setQueue((currentQueue) => {
      const existingIds = new Set(currentQueue.map((track) => track.id));
      return [...currentQueue, ...nextTracks.filter((track) => !existingIds.has(track.id))];
    });
    markExplicitQueueTracks(nextTracks);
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
    const audio = audioRef.current;
    const liveDurationMs = audio ? readMediaDurationMs(audio) : 0;
    const knownDurationMs = liveDurationMs || durationMs;
    const targetMs = knownDurationMs > 0 ? clamp(value, 0, knownDurationMs) : Math.max(0, value);
    setProgressMs(targetMs);

    if (audio) {
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        audio.currentTime = targetMs / 1000;
        pendingSeekMsRef.current = null;
      } else {
        pendingSeekMsRef.current = targetMs;
      }
    }

    syncInfiniteLoopPlanner(targetMs);
  };

  const seekRelative = (deltaMs: number) => {
    const liveProgressMs = audioRef.current ? audioRef.current.currentTime * 1000 : progressMs;
    seek(liveProgressMs + deltaMs);
  };

  const cycleRepeatMode = () => {
    setRepeatMode((mode) =>
      mode === "off" ? "all" : mode === "all" ? "one" : mode === "one" ? "infinite" : "off",
    );
  };

  mediaSessionHandlersRef.current = {
    nextTrack,
    pause: () => setIsPlaying(false),
    play: () => setIsPlaying(true),
    previousTrack,
    seek,
    seekRelative,
  };

  useEffect(() => {
    syncSystemMediaSession({ durationMs, isPlaying, progressMs, track: currentTrack });
  }, [currentTrack, durationMs, isPlaying, progressMs]);

  useEffect(() => {
    return bindSystemMediaSessionControls(
      {
        nextTrack: () => mediaSessionHandlersRef.current.nextTrack(),
        pause: () => mediaSessionHandlersRef.current.pause(),
        play: () => mediaSessionHandlersRef.current.play(),
        previousTrack: () => mediaSessionHandlersRef.current.previousTrack(),
        seek: (valueMs) => mediaSessionHandlersRef.current.seek(valueMs),
        seekRelative: (deltaMs) => mediaSessionHandlersRef.current.seekRelative(deltaMs),
      },
      { shortSkips: false },
    );
  }, []);

  const contextValue = useMemo<PlaybackContextValue>(
    () => ({
      library: allTracks,
      currentTrack,
      queue,
      queueIndex,
      explicitQueueTrackIds,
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
      infiniteLoopAvailability,
      infiniteLoopAnalysis,
      infiniteJukeboxSettings,
      volume,
      isMuted,
      playTrack,
      playNext,
      addToQueue,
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
      setPinnedTracks: (trackIds, pinned = true) =>
        setPinnedTrackIds((current) => {
          const next = new Set(current);

          for (const trackId of trackIds) {
            if (pinned) {
              next.add(trackId);
            } else {
              next.delete(trackId);
            }
          }

          return [...next];
        }),
      cycleRepeatMode,
      toggleShuffle: () => setShuffleEnabled((value) => !value),
      setBackdropMode,
      setCacheBudgetMb,
      setInfiniteJukeboxSettings: (updates) =>
        setInfiniteJukeboxSettingsState((current) => ({
          ...current,
          ...updates,
        })),
      setVolume: (value) =>
        setVolumeState(() => {
          const next = clamp(value, 0, 1);
          if (next > 0) {
            lastAudibleVolumeRef.current = next;
          }
          setIsMuted(next === 0);
          return next;
        }),
      adjustVolume: (delta) =>
        setVolumeState((current) => {
          const next = clamp((isMuted ? lastAudibleVolumeRef.current : current) + delta, 0, 1);
          if (next > 0) {
            lastAudibleVolumeRef.current = next;
          }
          setIsMuted(next === 0);
          return next;
        }),
      toggleMute: () =>
        setIsMuted((current) => {
          if (current) {
            setVolumeState((volumeValue) => {
              const restored = lastAudibleVolumeRef.current > 0 ? lastAudibleVolumeRef.current : Math.max(volumeValue, 0.5);
              return clamp(restored, 0, 1);
            });
            return false;
          }

          if (volume > 0) {
            lastAudibleVolumeRef.current = volume;
          }
          return true;
        }),
    }),
    [
      backdropMode,
      cacheBudgetMb,
      currentTrack,
      durationMs,
      explicitQueueTrackIds,
      infiniteLoopAvailability,
      infiniteLoopAnalysis,
      infiniteJukeboxSettings,
      isMuted,
      isPlaying,
      pinnedTrackIds,
      playerOpen,
      progressMs,
      queue,
      queueIndex,
      repeatMode,
      shuffleEnabled,
      sourceStatus,
      volume,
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
