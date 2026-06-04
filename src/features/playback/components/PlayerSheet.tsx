import { Avatar, Button, Chip } from "@heroui/react";
import { useEffect } from "react";
import {
  Download,
  Pause,
  Pin,
  Play,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { usePlayback } from "../PlaybackProvider";
import { RepeatModeButton } from "./RepeatModeButton";

const formatClock = (ms: number) => {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
};

export const PlayerSheet = () => {
  const {
    backdropMode,
    currentTrack,
    cycleRepeatMode,
    durationMs,
    infiniteLoopAvailability,
    isPlaying,
    nextTrack,
    pinnedTrackIds,
    playerOpen,
    playTrack,
    previousTrack,
    progressMs,
    queue,
    queueIndex,
    repeatMode,
    seek,
    setBackdropMode,
    shuffleEnabled,
    togglePinned,
    togglePlay,
    togglePlayer,
    toggleShuffle,
  } = usePlayback();

  if (!playerOpen) {
    return null;
  }

  useEffect(() => {
    if (!playerOpen) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        togglePlayer(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [playerOpen, togglePlayer]);

  return (
    <div
      aria-modal="true"
      className="player-sheet"
      onClick={() => togglePlayer(false)}
      role="dialog"
    >
      <div className="player-sheet-panel" onClick={(event) => event.stopPropagation()}>
        <div className="player-sheet-header flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.24em] text-[var(--theme-colors-muted)]">
              Now playing
            </p>
            <h2 className="text-2xl font-semibold">Queue + source control</h2>
          </div>
          <Button
            aria-label="Close now playing details"
            className="theme-icon-button theme-icon-button-strong"
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={() => togglePlayer(false)}
          >
            <X size={18} />
          </Button>
        </div>

        <div className="player-sheet-grid">
          <section className="glass-panel relative overflow-hidden">
            <img alt={currentTrack.album} className="absolute inset-0 h-full w-full object-cover opacity-20" src={currentTrack.artworkUrl} />
            <div className="relative flex h-full flex-col justify-between gap-6">
              <img alt={currentTrack.album} className="mx-auto aspect-square w-full max-w-[320px] rounded-[28px] object-cover shadow-2xl" src={currentTrack.artworkUrl} />
              <div className="text-center">
                <p className="text-3xl font-semibold">{currentTrack.title}</p>
                <p className="mt-2 text-base text-[var(--theme-colors-muted)]">
                  {currentTrack.artist} · {currentTrack.album}
                </p>
              </div>
              <div>
                <input
                  aria-label="Playback progress"
                  className="range-input"
                  max={durationMs}
                  min={0}
                  onChange={(event) => seek(Number(event.target.value))}
                  type="range"
                  value={progressMs}
                />
                <div className="mt-2 flex justify-between text-sm text-[var(--theme-colors-muted)]">
                  <span>{formatClock(progressMs)}</span>
                  <span>{formatClock(durationMs)}</span>
                </div>
              </div>
              <div className="flex items-center justify-center gap-3">
                <Button isIconOnly variant={shuffleEnabled ? "secondary" : "ghost"} onPress={toggleShuffle}>
                  <Shuffle size={18} />
                </Button>
                <Button isIconOnly variant="ghost" onPress={previousTrack}>
                  <SkipBack size={18} />
                </Button>
                <Button isIconOnly size="lg" variant="secondary" onPress={togglePlay}>
                  {isPlaying ? <Pause size={22} /> : <Play size={22} />}
                </Button>
                <Button isIconOnly variant="ghost" onPress={nextTrack}>
                  <SkipForward size={18} />
                </Button>
                <RepeatModeButton
                  infiniteAvailability={infiniteLoopAvailability}
                  mode={repeatMode}
                  onPress={() => cycleRepeatMode()}
                />
              </div>
            </div>
          </section>

          <section className="glass-panel">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.24em] text-[var(--theme-colors-muted)]">
                  Session tools
                </p>
                <h3 className="text-xl font-semibold">Context</h3>
              </div>
              <Chip color="accent" variant="soft">
                Queue {queueIndex + 1}/{queue.length}
              </Chip>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button variant="secondary" onPress={() => togglePinned(currentTrack.id)}>
                <Pin size={16} />
                {pinnedTrackIds.includes(currentTrack.id) ? "Unpin" : "Pin"}
              </Button>
              <Button variant="ghost">
                <Download size={16} />
                Download now
              </Button>
              <Button variant="ghost">
                <Search size={16} />
                Resolve source
              </Button>
            </div>

            <div className="mt-6 rounded-[24px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
              <p className="text-sm font-medium">Backdrop behavior</p>
              <div className="mt-3 flex gap-3">
                <Button
                  variant={backdropMode === "artwork" ? "secondary" : "ghost"}
                  onPress={() => setBackdropMode("artwork")}
                >
                  Album art blur
                </Button>
                <Button
                  variant={backdropMode === "theme" ? "secondary" : "ghost"}
                  onPress={() => setBackdropMode("theme")}
                >
                  Theme color wash
                </Button>
              </div>
            </div>

            <div className="mt-6">
              <p className="text-sm font-medium">Upcoming queue</p>
              <div className="mt-3 space-y-2">
                {queue.map((track, index) => (
                  <div
                    key={track.id}
                    className={`queue-row ${index === queueIndex ? "queue-row-active" : ""}`}
                    onClick={() => playTrack(track, queue)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        playTrack(track, queue);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="flex items-center gap-3">
                      <img alt={track.album} className="h-12 w-12 rounded-[14px] object-cover" src={track.artworkUrl} />
                      <div className="min-w-0 text-left">
                        <p className="truncate text-sm font-medium">{track.title}</p>
                        <p className="truncate text-xs text-[var(--theme-colors-muted)]">{track.artist}</p>
                      </div>
                    </div>
                    <span className="text-xs text-[var(--theme-colors-muted)]">{formatClock(track.duration * 1000)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 rounded-[24px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
              <div className="flex items-center gap-3">
                <Avatar color="accent" size="sm">
                  <Avatar.Fallback>RM</Avatar.Fallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium">Move this session</p>
                  <p className="text-xs text-[var(--theme-colors-muted)]">
                    Hand off the current queue to another signed-in device later in v0.1.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
