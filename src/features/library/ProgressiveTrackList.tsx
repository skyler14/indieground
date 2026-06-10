import { Button, Chip } from "@heroui/react";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudDownload,
  ListMusic,
  ListPlus,
  MoreHorizontal,
  Play,
  Settings2,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { sourceKindLabel } from "../../domain/library";
import type { Track, UnifiedTrack } from "../../domain/models";
import { usePlayback } from "../playback/PlaybackProvider";
import { useLocalLibrary } from "./LocalLibraryProvider";
import { METADATA_PREFETCH_VERSION } from "./remote-metadata-prefetch";

const availabilityTone: Record<string, "accent" | "success" | "warning" | "default"> = {
  Imported: "accent",
  Cached: "success",
  "On another device": "accent",
  "On my server": "default",
  Public: "warning",
};

const formatDuration = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "--:--";
  }

  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
};

const formatSize = (megabytes?: number) => {
  if (!Number.isFinite(megabytes)) {
    return "";
  }

  return megabytes! >= 1024 ? `${(megabytes! / 1024).toFixed(1)} GB` : `${megabytes!.toFixed(1)} MB`;
};

type ColumnId =
  | "title"
  | "artist"
  | "album"
  | "albumArtist"
  | "trackNumber"
  | "discNumber"
  | "year"
  | "genre"
  | "composer"
  | "duration"
  | "source"
  | "format"
  | "bitrate"
  | "sampleRate"
  | "size"
  | "dateAdded"
  | "path";

interface ColumnDefinition {
  id: ColumnId;
  label: string;
  width: string;
  defaultVisible?: boolean;
  align?: "left" | "right";
  value: (entry: UnifiedTrack) => number | string;
  render?: (entry: UnifiedTrack) => ReactNode;
}

const COLUMN_STORAGE_KEY = "indieground:library-columns";
const DEFAULT_COLUMNS: ColumnId[] = ["title", "artist", "album", "source", "duration"];
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const columns: ColumnDefinition[] = [
  { id: "title", label: "Title", width: "minmax(260px, 1.6fr)", defaultVisible: true, value: ({ track }) => track.title },
  { id: "artist", label: "Artist", width: "minmax(150px, 1fr)", defaultVisible: true, value: ({ track }) => track.artist },
  { id: "album", label: "Album", width: "minmax(170px, 1fr)", defaultVisible: true, value: ({ track }) => track.album },
  { id: "albumArtist", label: "Album artist", width: "minmax(150px, 1fr)", value: ({ track }) => track.albumArtist ?? "" },
  {
    id: "trackNumber",
    label: "Track",
    width: "72px",
    align: "right",
    value: ({ track }) => track.trackNumber ?? 0,
    render: ({ track }) => track.trackNumber ?? "",
  },
  {
    id: "discNumber",
    label: "Disc",
    width: "64px",
    align: "right",
    value: ({ track }) => track.discNumber ?? 0,
    render: ({ track }) => track.discNumber ?? "",
  },
  {
    id: "year",
    label: "Year",
    width: "76px",
    align: "right",
    value: ({ track }) => track.year ?? 0,
    render: ({ track }) => track.year ?? "",
  },
  {
    id: "genre",
    label: "Genre",
    width: "minmax(140px, 0.9fr)",
    value: ({ track }) => track.genres?.join(", ") ?? "",
  },
  { id: "composer", label: "Composer", width: "minmax(160px, 1fr)", value: ({ track }) => track.composer ?? "" },
  {
    id: "duration",
    label: "Time",
    width: "72px",
    align: "right",
    defaultVisible: true,
    value: ({ track }) => track.duration,
    render: ({ track }) => formatDuration(track.duration),
  },
  {
    id: "source",
    label: "Source",
    width: "minmax(130px, 0.9fr)",
    defaultVisible: true,
    value: (entry) => entry.availability.map((kind) => sourceKindLabel[kind]).join(" "),
    render: (entry) => (
      <div className="track-table-source">
        {entry.availability.map((availability) => {
          const label = sourceKindLabel[availability];
          return (
            <Chip key={availability} color={availabilityTone[label]} size="sm" variant="soft">
              {label}
            </Chip>
          );
        })}
      </div>
    ),
  },
  {
    id: "format",
    label: "Format",
    width: "100px",
    value: ({ track }) => track.mimeType?.replace(/^audio\//, "").toUpperCase() ?? "",
  },
  {
    id: "bitrate",
    label: "Bitrate",
    width: "94px",
    align: "right",
    value: ({ track }) => track.bitrateKbps ?? 0,
    render: ({ track }) => track.bitrateKbps ? `${track.bitrateKbps} kbps` : "",
  },
  {
    id: "sampleRate",
    label: "Sample rate",
    width: "110px",
    align: "right",
    value: ({ track }) => track.sampleRateHz ?? 0,
    render: ({ track }) => track.sampleRateHz ? `${(track.sampleRateHz / 1000).toFixed(1)} kHz` : "",
  },
  {
    id: "size",
    label: "Size",
    width: "88px",
    align: "right",
    value: ({ track }) => track.byteSizeMb ?? 0,
    render: ({ track }) => formatSize(track.byteSizeMb),
  },
  {
    id: "dateAdded",
    label: "Date added",
    width: "120px",
    value: ({ track }) => track.importedAt ?? "",
    render: ({ track }) => track.importedAt ? new Date(track.importedAt).toLocaleDateString() : "",
  },
  {
    id: "path",
    label: "Path",
    width: "minmax(240px, 1.4fr)",
    value: ({ track }) => track.relativePath ?? track.fileName ?? "",
  },
];

const loadVisibleColumns = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(COLUMN_STORAGE_KEY) ?? "[]") as ColumnId[];
    const valid = stored.filter((id) => columns.some((column) => column.id === id));
    return valid.length ? valid : DEFAULT_COLUMNS;
  } catch {
    return DEFAULT_COLUMNS;
  }
};

const ROW_HEIGHT = 58;
const VIEWPORT_HEIGHT = 620;
const OVERSCAN_ROWS = 8;
const METADATA_SCROLL_IDLE_MS = 240;
const MAX_METADATA_PREFETCH_CONCURRENCY = 2;
const METADATA_PREFETCH_INTERVAL_MS = 200;

interface ProgressiveTrackListProps {
  items: UnifiedTrack[];
  playlistId?: string;
}

export const ProgressiveTrackList = ({ items, playlistId }: ProgressiveTrackListProps) => {
  const {
    addToQueue,
    currentTrack,
    explicitQueueTrackIds,
    pinnedTrackIds,
    playNext,
    playTrack,
    queue,
    queueIndex,
    setPinnedTracks,
    togglePinned,
  } = usePlayback();
  const {
    addTracksToPlaylist,
    archivedTrackIds,
    createPlaylist,
    playlists,
    prefetchTrackMetadata,
    removeTracksFromPlaylist,
    setTracksArchived,
  } = useLocalLibrary();
  const [scrollTop, setScrollTop] = useState(0);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [visibleColumnIds, setVisibleColumnIds] = useState<ColumnId[]>(loadVisibleColumns);
  const [sort, setSort] = useState<{ column: ColumnId; direction: "asc" | "desc" }>({
    column: "title",
    direction: "asc",
  });
  const [columnMenu, setColumnMenu] = useState<{ x: number; y: number } | null>(null);
  const [trackMenu, setTrackMenu] = useState<{ x: number; y: number; trackIds: string[] } | null>(null);
  const columnMenuRef = useRef<HTMLDivElement | null>(null);
  const trackMenuRef = useRef<HTMLDivElement | null>(null);
  const trackTableScrollRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const metadataQueueRef = useRef<string[]>([]);
  const metadataAttemptedIdsRef = useRef(new Set<string>());
  const activeMetadataIdsRef = useRef(new Set<string>());
  const activeMetadataPrefetchesRef = useRef(0);
  const prefetchTrackMetadataRef = useRef(prefetchTrackMetadata);
  const sortedItemsRef = useRef<UnifiedTrack[]>([]);
  const scrollIdleTimerRef = useRef<number | null>(null);
  const isScrollingRef = useRef(false);
  const nextMetadataStartAtRef = useRef(0);
  const metadataRateTimerRef = useRef<number | null>(null);
  const visibleColumns = useMemo(
    () => visibleColumnIds.map((id) => columns.find((column) => column.id === id)).filter((column): column is ColumnDefinition => Boolean(column)),
    [visibleColumnIds],
  );
  const itemIdentityKey = useMemo(
    () => `${items.length}:${items[0]?.canonicalId ?? ""}:${items[items.length - 1]?.canonicalId ?? ""}`,
    [items],
  );
  const sortedItems = useMemo(() => {
    const column = columns.find((candidate) => candidate.id === sort.column) ?? columns[0];
    const direction = sort.direction === "asc" ? 1 : -1;

    return [...items].sort((left, right) => {
      const leftValue = column.value(left);
      const rightValue = column.value(right);
      const comparison =
        typeof leftValue === "number" && typeof rightValue === "number"
          ? leftValue - rightValue
          : collator.compare(String(leftValue), String(rightValue));
      return comparison * direction || collator.compare(left.track.title, right.track.title);
    });
  }, [items, sort]);
  const queueItems = useMemo(() => sortedItems.map((entry) => entry.track), [sortedItems]);
  const selectedTrackIdSet = useMemo(() => new Set(selectedTrackIds), [selectedTrackIds]);
  const archivedTrackIdSet = useMemo(() => new Set(archivedTrackIds), [archivedTrackIds]);
  const trackById = useMemo(() => new Map(sortedItems.map((entry) => [entry.track.id, entry.track])), [sortedItems]);
  const queuedTrackPosition = useMemo(() => {
    const explicitIds = new Set(explicitQueueTrackIds);
    const positions = new Map<string, number>();
    let explicitPosition = 1;

    queue.forEach((track, index) => {
      if (index > queueIndex && explicitIds.has(track.id)) {
        positions.set(track.id, explicitPosition);
        explicitPosition += 1;
      }
    });

    return positions;
  }, [explicitQueueTrackIds, queue, queueIndex]);
  const gridTemplateColumns = `${visibleColumns.map((column) => column.width).join(" ")} 52px`;
  const minimumTableWidth =
    visibleColumns.reduce((sum, column) => {
      const pixelWidth = Number(column.width.match(/(\d+)px/)?.[1] ?? 120);
      return sum + pixelWidth;
    }, 52) + visibleColumns.length * 16;
  const gridStyle = {
    "--track-table-columns": gridTemplateColumns,
    "--track-table-min-width": `${minimumTableWidth}px`,
  } as CSSProperties;
  const windowState = useMemo(() => {
    const visibleRows = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT);
    const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
    const endIndex = Math.min(sortedItems.length, startIndex + visibleRows + OVERSCAN_ROWS * 2);

    return {
      bottomSpacer: Math.max(0, (sortedItems.length - endIndex) * ROW_HEIGHT),
      topSpacer: startIndex * ROW_HEIGHT,
      visibleItems: sortedItems.slice(startIndex, endIndex),
    };
  }, [sortedItems, scrollTop]);

  useEffect(() => {
    prefetchTrackMetadataRef.current = prefetchTrackMetadata;
  }, [prefetchTrackMetadata]);

  useEffect(() => {
    sortedItemsRef.current = sortedItems;
  }, [sortedItems]);

  useEffect(() => {
    metadataQueueRef.current = [];
  }, [itemIdentityKey]);

  const drainMetadataQueue = () => {
    if (
      isScrollingRef.current ||
      activeMetadataPrefetchesRef.current >= MAX_METADATA_PREFETCH_CONCURRENCY ||
      !metadataQueueRef.current.length
    ) {
      return;
    }

    const waitMs = Math.max(0, nextMetadataStartAtRef.current - performance.now());

    if (waitMs > 0) {
      if (metadataRateTimerRef.current === null) {
        metadataRateTimerRef.current = window.setTimeout(() => {
          metadataRateTimerRef.current = null;
          drainMetadataQueue();
        }, waitMs);
      }
      return;
    }

    const trackId = metadataQueueRef.current.shift()!;
    metadataAttemptedIdsRef.current.add(trackId);
    activeMetadataIdsRef.current.add(trackId);
    activeMetadataPrefetchesRef.current += 1;
    nextMetadataStartAtRef.current = performance.now() + METADATA_PREFETCH_INTERVAL_MS;

    void prefetchTrackMetadataRef.current(trackId).finally(() => {
      activeMetadataIdsRef.current.delete(trackId);
      activeMetadataPrefetchesRef.current -= 1;
      drainMetadataQueue();
    });

    drainMetadataQueue();
  };

  const enqueueVisibleMetadata = () => {
    const root = trackTableScrollRef.current;

    if (!root) {
      return;
    }

    const headerHeight = root.querySelector<HTMLElement>(".track-table-header")?.offsetHeight ?? 42;
    const visibleStart = Math.max(0, root.scrollTop);
    const visibleEnd = Math.max(visibleStart, root.scrollTop + root.clientHeight - headerHeight);
    const startIndex = Math.max(0, Math.floor(visibleStart / ROW_HEIGHT));
    const endIndex = Math.min(sortedItemsRef.current.length, Math.ceil(visibleEnd / ROW_HEIGHT));
    const visibleTrackIds = sortedItemsRef.current
      .slice(startIndex, endIndex)
      .map((entry) => entry.track)
      .filter(
        (track) =>
          !track.localOnly &&
          track.metadataPrefetchVersion !== METADATA_PREFETCH_VERSION &&
          !metadataAttemptedIdsRef.current.has(track.id) &&
          !activeMetadataIdsRef.current.has(track.id) &&
          !metadataQueueRef.current.includes(track.id),
      )
      .map((track) => track.id);

    metadataQueueRef.current = [...visibleTrackIds, ...metadataQueueRef.current];
    drainMetadataQueue();
  };

  useEffect(() => {
    const timeout = globalThis.setTimeout(enqueueVisibleMetadata, 0);
    return () => globalThis.clearTimeout(timeout);
  }, [sortedItems]);

  useEffect(
    () => () => {
      if (scrollIdleTimerRef.current !== null) {
        window.clearTimeout(scrollIdleTimerRef.current);
      }
      if (metadataRateTimerRef.current !== null) {
        window.clearTimeout(metadataRateTimerRef.current);
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(visibleColumnIds));
  }, [visibleColumnIds]);

  useEffect(() => {
    if (!columnMenu) {
      return;
    }

    const close = (event: MouseEvent) => {
      if (!columnMenuRef.current?.contains(event.target as Node)) {
        setColumnMenu(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setColumnMenu(null);
      }
    };

    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [columnMenu]);

  useEffect(() => {
    if (!trackMenu) {
      return;
    }

    const close = (event: MouseEvent) => {
      if (!trackMenuRef.current?.contains(event.target as Node)) {
        setTrackMenu(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTrackMenu(null);
      }
    };

    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [trackMenu]);

  useEffect(() => {
    setSelectedTrackIds((current) => current.filter((trackId) => trackById.has(trackId)));
  }, [trackById]);

  const toggleColumn = (columnId: ColumnId) => {
    setVisibleColumnIds((current) => {
      if (current.includes(columnId)) {
        return current.length === 1 ? current : current.filter((id) => id !== columnId);
      }

      return columns.filter((column) => current.includes(column.id) || column.id === columnId).map((column) => column.id);
    });
  };

  const setColumnSort = (column: ColumnId) => {
    setScrollTop(0);
    setSort((current) =>
      current.column === column
        ? { column, direction: current.direction === "asc" ? "desc" : "asc" }
        : { column, direction: "asc" },
    );
  };

  const tracksForIds = (trackIds: string[]) =>
    trackIds.map((trackId) => trackById.get(trackId)).filter((track): track is Track => Boolean(track));

  const applySelectionGroup = (entry: UnifiedTrack, key: "artist" | "album" | "albumArtist") => {
    const value =
      key === "albumArtist"
        ? entry.track.albumArtist || entry.track.artist
        : entry.track[key];

    if (!value) {
      return;
    }

    setSelectedTrackIds(
      sortedItems
        .filter((candidate) => {
          const candidateValue =
            key === "albumArtist"
              ? candidate.track.albumArtist || candidate.track.artist
              : candidate.track[key];
          return candidateValue === value;
        })
        .map((candidate) => candidate.track.id),
    );
    setTrackMenu(null);
  };

  const selectAllVisible = () => {
    setSelectedTrackIds(sortedItems.map((entry) => entry.track.id));
    setTrackMenu(null);
  };

  const openTrackMenu = (entry: UnifiedTrack, x: number, y: number) => {
    const trackIds = selectedTrackIdSet.has(entry.track.id) ? selectedTrackIds : [entry.track.id];
    setSelectedTrackIds(trackIds);
    setColumnMenu(null);
    setTrackMenu({ x, y, trackIds });
  };

  const createPlaylistFromSelection = (trackIds: string[]) => {
    const title = window.prompt("New playlist name")?.trim();

    if (!title) {
      return;
    }

    createPlaylist({ title, trackIds });
    setTrackMenu(null);
  };

  const renderCell = (column: ColumnDefinition, entry: UnifiedTrack) => {
    if (column.id === "title") {
      const isCurrent = currentTrack.id === entry.track.id || (currentTrack.contentHash && currentTrack.contentHash === entry.track.contentHash);
      const queuePosition = queuedTrackPosition.get(entry.track.id);

      return (
        <div className="track-table-name">
          <span className="track-table-artwork-wrap">
            <img alt="" className="track-table-artwork" src={entry.track.artworkThumbUrl || entry.track.artworkUrl} />
            {isCurrent ? (
              <span className="track-table-play-overlay">
                <Play size={14} fill="currentColor" />
              </span>
            ) : queuePosition ? (
              <span className="track-table-queue-badge">{queuePosition}</span>
            ) : null}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{entry.track.title}</p>
            {entry.track.relativePath ? <p className="truncate text-xs text-[var(--theme-colors-muted)]">{entry.track.relativePath}</p> : null}
          </div>
        </div>
      );
    }

    return (
      <div className={`track-table-cell truncate ${column.align === "right" ? "track-table-cell-right" : ""}`}>
        {column.render?.(entry) ?? column.value(entry)}
      </div>
    );
  };

  return (
    <div className="track-table" style={gridStyle}>
      <div
        ref={trackTableScrollRef}
        className="track-table-scroll"
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop);
          setColumnMenu(null);
          isScrollingRef.current = true;

          if (scrollIdleTimerRef.current !== null) {
            window.clearTimeout(scrollIdleTimerRef.current);
          }

          scrollIdleTimerRef.current = window.setTimeout(() => {
            scrollIdleTimerRef.current = null;
            isScrollingRef.current = false;
            enqueueVisibleMetadata();
          }, METADATA_SCROLL_IDLE_MS);
        }}
      >
        <div
          className="track-table-header"
          onContextMenu={(event) => {
            event.preventDefault();
            setColumnMenu({ x: event.clientX, y: event.clientY });
          }}
        >
          {visibleColumns.map((column) => (
            <button
              key={column.id}
              className={`track-table-sort ${column.align === "right" ? "track-table-sort-right" : ""}`}
              type="button"
              onClick={() => setColumnSort(column.id)}
            >
              <span>{column.label}</span>
              {sort.column === column.id
                ? sort.direction === "asc"
                  ? <ChevronUp size={13} />
                  : <ChevronDown size={13} />
                : null}
            </button>
          ))}
          <button
            aria-label="Choose library columns"
            className="track-table-column-trigger"
            title="Choose columns"
            type="button"
            onClick={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              setColumnMenu({ x: bounds.right, y: bounds.bottom + 6 });
            }}
          >
            <Settings2 size={15} />
          </button>
        </div>
        <div className="track-table-body">
        {windowState.topSpacer ? <div style={{ height: windowState.topSpacer }} /> : null}
        {windowState.visibleItems.map((entry) => {
          const isCurrent = currentTrack.id === entry.track.id || (currentTrack.contentHash && currentTrack.contentHash === entry.track.contentHash);
          const selected = selectedTrackIdSet.has(entry.track.id);

          return (
          <div
            key={entry.canonicalId}
            className={`track-table-row track-row-progressive ${isCurrent ? "track-table-row-active" : ""} ${selected ? "track-table-row-selected" : ""}`}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey) {
                setSelectedTrackIds((current) =>
                  current.includes(entry.track.id)
                    ? current.filter((trackId) => trackId !== entry.track.id)
                    : [...current, entry.track.id],
                );
                return;
              }

              if (event.shiftKey) {
                setSelectedTrackIds((current) => [...new Set([...current, entry.track.id])]);
                return;
              }

              setSelectedTrackIds([entry.track.id]);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              openTrackMenu(entry, event.clientX, event.clientY);
            }}
            onDoubleClick={() => playTrack(entry.track, queueItems.length ? queueItems : queue)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.shiftKey) {
                event.preventDefault();
                const targetTracks = selectedTrackIdSet.has(entry.track.id) ? tracksForIds(selectedTrackIds) : [entry.track];
                playNext(targetTracks);
                return;
              }

              if (event.key === "Enter") {
                event.preventDefault();
                playTrack(entry.track, queueItems.length ? queueItems : queue);
              }
            }}
            onPointerDown={(event) => {
              if (event.pointerType === "mouse") {
                return;
              }

              if (longPressTimerRef.current !== null) {
                window.clearTimeout(longPressTimerRef.current);
              }

              longPressTimerRef.current = window.setTimeout(() => {
                openTrackMenu(entry, event.clientX, event.clientY);
              }, 520);
            }}
            onPointerUp={() => {
              if (longPressTimerRef.current !== null) {
                window.clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            role="button"
            tabIndex={0}
          >
            {visibleColumns.map((column) => (
              <div key={column.id} className="min-w-0">
                {renderCell(column, entry)}
              </div>
            ))}
            <div className="track-table-actions" onClick={(event) => event.stopPropagation()}>
              <Button
                aria-label={pinnedTrackIds.includes(entry.track.id) ? "Remove download" : "Download track"}
                isIconOnly
                size="sm"
                variant={pinnedTrackIds.includes(entry.track.id) ? "secondary" : "ghost"}
                onPress={() => togglePinned(entry.track.id)}
              >
                <CloudDownload size={16} />
              </Button>
              <Button
                aria-label="Track actions"
                isIconOnly
                size="sm"
                variant="ghost"
                onClick={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  openTrackMenu(entry, bounds.left, bounds.bottom + 6);
                }}
              >
                <MoreHorizontal size={16} />
              </Button>
            </div>
          </div>
          );
        })}
        {windowState.bottomSpacer ? <div style={{ height: windowState.bottomSpacer }} /> : null}
        </div>
      </div>

      {columnMenu ? (
        <div
          ref={columnMenuRef}
          className="track-column-menu"
          role="menu"
          style={{
            left: Math.min(columnMenu.x, window.innerWidth - 240),
            top: Math.min(columnMenu.y, window.innerHeight - 430),
          }}
        >
          <div className="track-column-menu-title">Library columns</div>
          {columns.map((column) => {
            const selected = visibleColumnIds.includes(column.id);
            return (
              <button
                key={column.id}
                className="track-column-menu-item"
                role="menuitemcheckbox"
                type="button"
                aria-checked={selected}
                onClick={() => toggleColumn(column.id)}
              >
                <span className="track-column-menu-check">{selected ? <Check size={14} /> : null}</span>
                <span>{column.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {trackMenu ? (
        <div
          ref={trackMenuRef}
          className="track-row-context-menu"
          role="menu"
          style={{
            left: Math.min(trackMenu.x, window.innerWidth - 280),
            top: Math.min(trackMenu.y, window.innerHeight - 480),
          }}
        >
          {(() => {
            const targetTracks = tracksForIds(trackMenu.trackIds);
            const firstTrack = targetTracks[0];
            const allPinned = targetTracks.every((track) => pinnedTrackIds.includes(track.id));
            const anyArchived = targetTracks.some((track) => archivedTrackIdSet.has(track.id));

            if (!firstTrack) {
              return null;
            }

            return (
              <>
                <button
                  className="track-row-menu-item"
                  type="button"
                  onClick={() => {
                    setPinnedTracks(trackMenu.trackIds, !allPinned);
                    setTrackMenu(null);
                  }}
                >
                  <CloudDownload size={15} />
                  {allPinned ? "Stop storing locally" : "Cache locally"}
                </button>
                <div className="track-row-menu-item track-row-menu-parent">
                  <span>
                    <ListMusic size={15} />
                    Playlist
                  </span>
                  <ChevronRight size={14} />
                  <div className="track-row-submenu">
                    {playlists.map((playlist) => (
                      <button
                        key={playlist.id}
                        className="track-row-menu-item"
                        type="button"
                        onClick={() => {
                          addTracksToPlaylist(playlist.id, trackMenu.trackIds);
                          setTrackMenu(null);
                        }}
                      >
                        {playlist.title}
                      </button>
                    ))}
                    <button className="track-row-menu-item" type="button" onClick={() => createPlaylistFromSelection(trackMenu.trackIds)}>
                      New playlist...
                    </button>
                  </div>
                </div>
                {playlistId ? (
                  <button
                    className="track-row-menu-item"
                    type="button"
                    onClick={() => {
                      removeTracksFromPlaylist(playlistId, trackMenu.trackIds);
                      setTrackMenu(null);
                    }}
                  >
                    <Trash2 size={15} />
                    Remove from playlist
                  </button>
                ) : null}
                <button
                  className="track-row-menu-item"
                  type="button"
                  onClick={() => {
                    playNext(targetTracks);
                    setTrackMenu(null);
                  }}
                >
                  <ListPlus size={15} />
                  Play next
                </button>
                <button
                  className="track-row-menu-item"
                  type="button"
                  onClick={() => {
                    addToQueue(targetTracks);
                    setTrackMenu(null);
                  }}
                >
                  <ListPlus size={15} />
                  Add to queue
                </button>
                <button
                  className="track-row-menu-item"
                  type="button"
                  onClick={() => {
                    setTracksArchived(trackMenu.trackIds, !anyArchived);
                    setTrackMenu(null);
                  }}
                >
                  <Archive size={15} />
                  {anyArchived ? "Unarchive" : "Archive"}
                </button>
                <div className="track-row-menu-separator" />
                <div className="track-row-menu-item track-row-menu-parent">
                  <span>
                    <Check size={15} />
                    Select all
                  </span>
                  <ChevronRight size={14} />
                  <div className="track-row-submenu">
                    <button className="track-row-menu-item" type="button" onClick={selectAllVisible}>
                      All visible
                    </button>
                    <button className="track-row-menu-item" type="button" onClick={() => applySelectionGroup({ canonicalId: "", availability: [], resolvedSource: "local-cache", track: firstTrack }, "artist")}>
                      By artist
                    </button>
                    <button className="track-row-menu-item" type="button" onClick={() => applySelectionGroup({ canonicalId: "", availability: [], resolvedSource: "local-cache", track: firstTrack }, "album")}>
                      By album
                    </button>
                    <button className="track-row-menu-item" type="button" onClick={() => applySelectionGroup({ canonicalId: "", availability: [], resolvedSource: "local-cache", track: firstTrack }, "albumArtist")}>
                      By album artist
                    </button>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      ) : null}
    </div>
  );
};
