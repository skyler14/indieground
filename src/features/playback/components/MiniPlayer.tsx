import { Button, Chip } from "@heroui/react";
import { Pause, Pin, Play, Radio, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePlayback } from "../PlaybackProvider";
import { getAllowedBranchDestinations } from "../infinite-jukebox/runner";
import { RepeatModeButton } from "./RepeatModeButton";

const formatTime = (ms: number) => {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
};

const isTypingControl = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }

  if (!(target instanceof HTMLInputElement)) {
    return false;
  }

  return !["button", "checkbox", "color", "file", "radio", "range", "reset", "submit"].includes(target.type);
};

export const MiniPlayer = () => {
  const {
    adjustVolume,
    cycleRepeatMode,
    currentTrack,
    durationMs,
    infiniteJukeboxSettings,
    infiniteLoopAnalysis,
    infiniteLoopAvailability,
    isMuted,
    isPlaying,
    nextTrack,
    pinnedTrackIds,
    progressMs,
    previousTrack,
    repeatMode,
    seek,
    seekRelative,
    setVolume,
    sourceStatus,
    toggleMute,
    togglePinned,
    togglePlay,
    togglePlayer,
    volume,
  } = usePlayback();

  const [modifierStepSeconds, setModifierStepSeconds] = useState(10);
  const [hoveredBranchIndex, setHoveredBranchIndex] = useState<number | null>(null);
  const modifierStepMs = modifierStepSeconds * 1000;
  const seekLabels = useMemo(
    () => ({
      back: `Back ${modifierStepSeconds}s`,
      forward: `Forward ${modifierStepSeconds}s`,
    }),
    [modifierStepSeconds],
  );
  const branchMarkers = useMemo(() => {
    if (!infiniteLoopAnalysis?.beats.length || !durationMs) {
      return [];
    }

    const durationSeconds = durationMs / 1000;
    return infiniteLoopAnalysis.beats
      .filter((beat) => getAllowedBranchDestinations(infiniteLoopAnalysis, beat, infiniteJukeboxSettings).length > 0)
      .map((beat) => ({
        beat,
        left: Math.min(100, Math.max(0, (beat.startSeconds / durationSeconds) * 100)),
      }));
  }, [durationMs, infiniteJukeboxSettings, infiniteLoopAnalysis]);
  const hoveredDestinations = useMemo(() => {
    if (hoveredBranchIndex === null || !infiniteLoopAnalysis?.beats.length || !durationMs) {
      return [];
    }

    const branch = infiniteLoopAnalysis.beats[hoveredBranchIndex];
    const durationSeconds = durationMs / 1000;

    return (branch ? getAllowedBranchDestinations(infiniteLoopAnalysis, branch, infiniteJukeboxSettings) : [])
      .map((beat) => ({
        beat,
        left: Math.min(100, Math.max(0, (beat.startSeconds / durationSeconds) * 100)),
      }));
  }, [durationMs, hoveredBranchIndex, infiniteJukeboxSettings, infiniteLoopAnalysis]);

  useEffect(() => {
    const readModifierStep = (event: KeyboardEvent) => {
      if (event.shiftKey) {
        return 60;
      }

      if (event.altKey) {
        return 30;
      }

      if (event.ctrlKey || event.metaKey) {
        return 1;
      }

      return 10;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingControl(event.target)) {
        return;
      }

      setModifierStepSeconds(readModifierStep(event));

      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
        return;
      }

      if (event.key === "j" || event.key === "J") {
        previousTrack();
        return;
      }

      if (event.key === "l" || event.key === "L") {
        nextTrack();
        return;
      }

      if (event.key === "," || event.key === "<") {
        seekRelative(-readModifierStep(event) * 1000);
        return;
      }

      if (event.key === "." || event.key === ">") {
        seekRelative(readModifierStep(event) * 1000);
        return;
      }

      if (event.key === "p" || event.key === "P") {
        togglePinned(currentTrack.id);
        return;
      }

      if (event.key === "t" || event.key === "T") {
        cycleRepeatMode();
        return;
      }

      if (event.key === "-" || event.key === "_") {
        adjustVolume(-0.05);
        return;
      }

      if (event.key === "=" || event.key === "+") {
        adjustVolume(0.05);
        return;
      }

      if (event.key === "v" || event.key === "V") {
        toggleMute();
        return;
      }

      if (event.key === "r" || event.key === "R") {
        togglePlayer(true);
      }
    };

    const onKeyUp = () => {
      setModifierStepSeconds(10);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onKeyUp);
    };
  }, [adjustVolume, currentTrack.id, cycleRepeatMode, nextTrack, previousTrack, seekRelative, toggleMute, togglePinned, togglePlay, togglePlayer]);

  return (
    <div className="player-dock">
      <div className="player-progress">
        {branchMarkers.length ? (
          <div className="player-branch-markers" aria-label="Infinite jukebox branch points">
            {hoveredDestinations.map(({ beat, left }) => (
              <span
                key={`dest:${beat.index}`}
                aria-hidden="true"
                className="player-branch-destination"
                style={{ left: `${left}%` }}
              />
            ))}
            {branchMarkers.map(({ beat, left }) => (
              <button
                key={beat.index}
                aria-label={`Branch point ${beat.index + 1}, ${beat.branchIndices.length} destinations`}
                className={`player-branch-marker ${hoveredBranchIndex === beat.index ? "player-branch-marker-hovered" : ""}`}
                style={{ left: `${left}%` }}
                title={`${beat.branchIndices.length} possible jumps`}
                type="button"
                onMouseEnter={() => setHoveredBranchIndex(beat.index)}
                onMouseLeave={() => setHoveredBranchIndex(null)}
                onFocus={() => setHoveredBranchIndex(beat.index)}
                onBlur={() => setHoveredBranchIndex(null)}
              />
            ))}
          </div>
        ) : null}
        <input
          aria-label="Seek playback"
          className="player-progress-input"
          max={durationMs || 0}
          min={0}
          step={1000}
          type="range"
          value={Math.min(progressMs, durationMs || progressMs)}
          onChange={(event) => seek(Number(event.target.value))}
        />
        <div className="mt-1 flex justify-between text-[11px] text-[var(--theme-colors-muted)]">
          <span>{formatTime(progressMs)}</span>
          <span>{formatTime(durationMs)}</span>
        </div>
      </div>

      <div className="player-dock-main">
        <div
          className="player-track cursor-pointer text-left"
          role="button"
          tabIndex={0}
          onClick={() => togglePlayer(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              togglePlayer(true);
            }
          }}
        >
          <div className="player-track-artwork">
            <img alt={currentTrack.album} className="h-14 w-14 rounded-[18px] object-cover" src={currentTrack.artworkUrl} />
            <RepeatModeButton
              infiniteAvailability={infiniteLoopAvailability}
              mode={repeatMode}
              onPress={(event) => {
                event.stopPropagation();
                cycleRepeatMode();
              }}
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{currentTrack.title}</p>
            <p className="truncate text-sm text-[var(--theme-colors-muted)]">
              {currentTrack.artist} · {currentTrack.album}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Chip color="accent" size="sm" variant="soft">
                {sourceStatus}
              </Chip>
              {pinnedTrackIds.includes(currentTrack.id) ? (
                <Chip color="success" size="sm" variant="soft">
                  Pinned
                </Chip>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="player-controls player-controls-primary">
        <div className="player-control-stack">
          <Button
            isIconOnly
            aria-label="Previous track"
            className="player-control-button"
            size="sm"
            variant="secondary"
            onPress={previousTrack}
          >
            <SkipBack size={16} />
          </Button>
          <span className="player-control-kbd hidden lg:block">J</span>
        </div>
        <div className="player-control-stack">
          <Button
            isIconOnly
            aria-label={seekLabels.back}
            className="player-control-button"
            size="sm"
            variant="secondary"
            onPress={() => seekRelative(-modifierStepMs)}
          >
            <RotateCcw size={16} />
            <span className="player-control-badge">{modifierStepSeconds}</span>
          </Button>
          <span className="player-control-kbd hidden lg:block">&lt;</span>
        </div>
        <div className="player-control-stack">
          <Button isIconOnly className="player-control-button" size="sm" variant="secondary" onPress={togglePlay}>
            {isPlaying ? <Pause size={18} /> : <Play size={18} />}
          </Button>
          <span className="player-control-kbd hidden lg:block">Space</span>
        </div>
        <div className="player-control-stack">
          <Button
            isIconOnly
            aria-label={seekLabels.forward}
            className="player-control-button"
            size="sm"
            variant="secondary"
            onPress={() => seekRelative(modifierStepMs)}
          >
            <RotateCw size={16} />
            <span className="player-control-badge">{modifierStepSeconds}</span>
          </Button>
          <span className="player-control-kbd hidden lg:block">&gt;</span>
        </div>
        <div className="player-control-stack">
          <Button
            isIconOnly
            aria-label="Next track"
            className="player-control-button"
            size="sm"
            variant="secondary"
            onPress={nextTrack}
          >
            <SkipForward size={16} />
          </Button>
          <span className="player-control-kbd hidden lg:block">L</span>
        </div>
      </div>

      <div className="hidden items-center gap-3 xl:flex">
        <div className="player-control-stack">
          <Button isIconOnly className="player-control-button" size="sm" variant="secondary" onPress={() => togglePinned(currentTrack.id)}>
            <Pin size={16} />
          </Button>
          <span className="player-control-kbd">P</span>
        </div>
        <div className="player-control-stack">
          <Button isIconOnly className="player-control-button" size="sm" variant="secondary" onPress={() => togglePlayer(true)}>
            <Radio size={16} />
          </Button>
          <span className="player-control-kbd">R</span>
        </div>
        <div className="player-volume-cluster">
          <div className="player-control-stack row-span-2">
            <Button isIconOnly className="player-control-button" size="sm" variant={isMuted ? "ghost" : "secondary"} onPress={toggleMute}>
              <Volume2 size={16} />
            </Button>
            <span className="player-control-kbd">V</span>
          </div>
          <div className="player-volume-meter">
            <input
              aria-label="Playback volume"
              className="player-volume-input"
              max={1}
              min={0}
              step={0.01}
              type="range"
              value={isMuted ? 0 : volume}
              onChange={(event) => setVolume(Number(event.target.value))}
            />
          </div>
          <div className="player-volume-kbd-row">
            <span className="player-control-kbd">-</span>
            <span className="player-control-kbd">+</span>
          </div>
        </div>
      </div>
    </div>
  );
};
