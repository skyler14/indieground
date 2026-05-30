import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { UnifiedTrack } from "../../domain/models";
import { usePlayback } from "../playback/PlaybackProvider";

type LibraryRowKind = "source" | "folder" | "track";

interface LibraryVisibleRow {
  depth: number;
  key: string;
  kind: LibraryRowKind;
  label: string;
  meta: string;
  sizeLabel: string;
  expandable: boolean;
  open?: boolean;
  entry?: UnifiedTrack;
}

const formatMegabytes = (megabytes: number) => {
  if (megabytes >= 1024) {
    return `${(megabytes / 1024).toFixed(1)} GB`;
  }

  return `${megabytes.toFixed(1)} MB`;
};

const getSourceLabel = (entry: UnifiedTrack) => entry.track.relativePath?.split("/")[0] || "Imported From This Device";

const getRelativeSegments = (entry: UnifiedTrack) => {
  const relativePath = entry.track.relativePath ?? entry.track.fileName ?? entry.track.title;
  const parts = relativePath.split("/").filter(Boolean);
  return parts.length <= 1 ? [] : parts.slice(1, -1);
};

const buildSourceGroups = (items: UnifiedTrack[]) => {
  const grouped = new Map<string, UnifiedTrack[]>();

  for (const item of items) {
    if (!item.track.localOnly) {
      continue;
    }

    const sourceLabel = getSourceLabel(item);
    const sourceTracks = grouped.get(sourceLabel) || [];
    sourceTracks.push(item);
    grouped.set(sourceLabel, sourceTracks);
  }

  return [...grouped.entries()]
    .map(([label, tracks]) => ({
      key: `source:${label}`,
      label,
      tracks: tracks.sort((left, right) => left.track.title.localeCompare(right.track.title)),
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
};

const buildChildBuckets = (tracks: UnifiedTrack[], pathDepth: number) => {
  const folders = new Map<string, UnifiedTrack[]>();
  const directTracks: UnifiedTrack[] = [];

  for (const entry of tracks) {
    const segment = getRelativeSegments(entry)[pathDepth];

    if (!segment) {
      directTracks.push(entry);
      continue;
    }

    const bucket = folders.get(segment) || [];
    bucket.push(entry);
    folders.set(segment, bucket);
  }

  return {
    directTracks: directTracks.sort((left, right) => left.track.title.localeCompare(right.track.title)),
    folders: [...folders.entries()]
      .map(([label, items]) => ({
        label,
        tracks: items.sort((left, right) => left.track.title.localeCompare(right.track.title)),
      }))
      .sort((left, right) => left.label.localeCompare(right.label)),
  };
};

const trackMeta = (entry: UnifiedTrack) =>
  entry.track.artist && !entry.track.artist.startsWith("Unknown")
    ? `${entry.track.artist}${entry.track.album && !entry.track.album.startsWith("Imported") ? ` · ${entry.track.album}` : ""}`
    : entry.track.relativePath ?? entry.track.fileName ?? "";

const projectFolderRows = (
  rows: LibraryVisibleRow[],
  tracks: UnifiedTrack[],
  folderKey: string,
  folderLabel: string,
  depth: number,
  pathDepth: number,
  openKeys: ReadonlySet<string>,
) => {
  const open = openKeys.has(folderKey);
  rows.push({
    key: folderKey,
    kind: "folder",
    label: folderLabel,
    meta: "Folder",
    sizeLabel: String(tracks.length),
    depth,
    expandable: true,
    open,
  });

  if (!open) {
    return;
  }

  const { directTracks, folders } = buildChildBuckets(tracks, pathDepth + 1);

  for (const folder of folders) {
    projectFolderRows(rows, folder.tracks, `${folderKey}/${folder.label}`, folder.label, depth + 1, pathDepth + 1, openKeys);
  }

  for (const entry of directTracks) {
    rows.push({
      key: `track:${entry.canonicalId}`,
      kind: "track",
      label: entry.track.title,
      meta: trackMeta(entry),
      sizeLabel: formatMegabytes(entry.track.byteSizeMb ?? 0),
      depth: depth + 1,
      expandable: false,
      entry,
    });
  }
};

const projectVisibleRows = (items: UnifiedTrack[], openKeys: ReadonlySet<string>) => {
  const rows: LibraryVisibleRow[] = [];
  const sources = buildSourceGroups(items);

  for (const source of sources) {
    const open = openKeys.has(source.key);
    rows.push({
      key: source.key,
      kind: "source",
      label: source.label,
      meta: "Source",
      sizeLabel: String(source.tracks.length),
      depth: 0,
      expandable: true,
      open,
    });

    if (!open) {
      continue;
    }

    const { directTracks, folders } = buildChildBuckets(source.tracks, 0);

    for (const folder of folders) {
      projectFolderRows(rows, folder.tracks, `${source.key}/${folder.label}`, folder.label, 1, 0, openKeys);
    }

    for (const entry of directTracks) {
      rows.push({
        key: `track:${entry.canonicalId}`,
        kind: "track",
        label: entry.track.title,
        meta: trackMeta(entry),
        sizeLabel: formatMegabytes(entry.track.byteSizeMb ?? 0),
        depth: 1,
        expandable: false,
        entry,
      });
    }
  }

  return rows;
};

export const HierarchyTrackTable = ({ items }: { items: UnifiedTrack[] }) => {
  const { playTrack, queue } = usePlayback();
  const sourceKeys = useMemo(() => buildSourceGroups(items).map((source) => source.key), [items]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set(sourceKeys));

  useEffect(() => {
    setOpenKeys((current) => {
      const next = new Set(current);

      for (const key of sourceKeys) {
        if (![...next].some((value) => value.startsWith(key))) {
          next.add(key);
        }
      }

      return next;
    });
  }, [sourceKeys]);

  const visibleRows = useMemo(() => projectVisibleRows(items, openKeys), [items, openKeys]);

  if (!visibleRows.length) {
    return (
      <div className="rounded-[20px] bg-[var(--theme-colors-glass)] px-4 py-6 text-sm text-[var(--theme-colors-muted)]">
        No imported media yet. Add songs or a folder to build a source-organized tree.
      </div>
    );
  }

  return (
    <div className="library-table">
      <div className="library-table-header">
        <div>Title</div>
        <div>Location</div>
        <div>Size</div>
      </div>
      <div className="library-table-body">
        {visibleRows.map((row) => {
          if (row.kind === "track" && row.entry) {
            return (
              <button
                key={row.key}
                className="library-table-row library-table-row-track"
                onClick={() => playTrack(row.entry!.track, queue)}
                style={{ ["--row-depth" as string]: row.depth }}
                type="button"
              >
                <div className="library-table-title">
                  <span className="truncate">{row.label}</span>
                </div>
                <div className="library-table-meta truncate">{row.meta}</div>
                <div className="library-table-size">{row.sizeLabel}</div>
              </button>
            );
          }

          return (
            <button
              key={row.key}
              className={`library-table-row ${row.kind === "source" ? "library-table-row-source" : "library-table-row-group"}`}
              onClick={() =>
                setOpenKeys((current) => {
                  const next = new Set(current);

                  if (next.has(row.key)) {
                    next.delete(row.key);
                  } else {
                    next.add(row.key);
                  }

                  return next;
                })
              }
              style={{ ["--row-depth" as string]: row.depth }}
              type="button"
            >
              <div className="library-table-title">
                {row.open ? <ChevronDown size={row.kind === "source" ? 16 : 14} /> : <ChevronRight size={row.kind === "source" ? 16 : 14} />}
                <span className="truncate">{row.label}</span>
              </div>
              <div className="library-table-meta">{row.meta}</div>
              <div className="library-table-size">{row.sizeLabel}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
