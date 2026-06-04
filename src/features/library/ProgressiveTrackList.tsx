import { Button, Chip } from "@heroui/react";
import { CloudDownload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { sourceKindLabel } from "../../domain/library";
import type { UnifiedTrack } from "../../domain/models";
import { usePlayback } from "../playback/PlaybackProvider";

const availabilityTone: Record<string, "accent" | "success" | "warning" | "default"> = {
  Imported: "accent",
  Cached: "success",
  "On another device": "accent",
  "On my server": "default",
  Public: "warning",
};

const formatDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
};

const PAGE_SIZE = 24;

export const ProgressiveTrackList = ({ items }: { items: UnifiedTrack[] }) => {
  const { currentTrack, pinnedTrackIds, playTrack, queue, togglePinned } = usePlayback();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [items]);

  useEffect(() => {
    const sentinel = sentinelRef.current;

    if (!sentinel) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) {
          return;
        }

        setVisibleCount((current) => Math.min(current + PAGE_SIZE, items.length));
      },
      { rootMargin: "240px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [items.length]);

  const visibleItems = useMemo(() => items.slice(0, visibleCount), [items, visibleCount]);

  return (
    <div className="track-table">
      <div className="track-table-header">
        <div>Name</div>
        <div>Artist</div>
        <div>Album</div>
        <div>Source</div>
        <div className="track-table-header-time">Time</div>
        <div />
      </div>
      <div className="track-table-body">
      {visibleItems.map((entry) => (
        <div
          key={entry.canonicalId}
          className={`track-table-row track-row-progressive ${currentTrack.contentHash === entry.track.contentHash ? "track-table-row-active" : ""}`}
          onClick={() => playTrack(entry.track, queue)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              playTrack(entry.track, queue);
            }
          }}
          role="button"
          tabIndex={0}
        >
          <div className="track-table-name">
            <img alt={entry.track.album} className="track-table-artwork" src={entry.track.artworkThumbUrl || entry.track.artworkUrl} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{entry.track.title}</p>
              {entry.track.relativePath ? <p className="truncate text-xs text-[var(--theme-colors-muted)]">{entry.track.relativePath}</p> : null}
            </div>
          </div>
          <div className="track-table-cell truncate">{entry.track.artist}</div>
          <div className="track-table-cell truncate">{entry.track.album}</div>
          <div className="track-table-cell track-table-source">
            {entry.availability.map((availability) => {
              const label = sourceKindLabel[availability];
              return (
                <Chip key={availability} color={availabilityTone[label]} size="sm" variant="soft">
                  {label}
                </Chip>
              );
            })}
          </div>
          <div className="track-table-time">{formatDuration(entry.track.duration)}</div>
          <div className="track-table-actions">
            <Button
              isIconOnly
              size="sm"
              variant={pinnedTrackIds.includes(entry.track.id) ? "secondary" : "ghost"}
              onPress={() => togglePinned(entry.track.id)}
            >
              <CloudDownload size={16} />
            </Button>
          </div>
        </div>
      ))}
      </div>
      {visibleCount < items.length ? <div ref={sentinelRef} className="track-list-sentinel" /> : null}
    </div>
  );
};
