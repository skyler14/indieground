import { Chip } from "@heroui/react";
import { ChevronDown, ChevronRight, Settings2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ImportBehaviorPolicy, UnifiedTrack } from "../../domain/models";
import { useSourcePreferences } from "./SourcePreferencesProvider";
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
  sourceId?: string;
  descendantTrackIds: string[];
}

interface HierarchyTrackTableProps {
  items: UnifiedTrack[];
  selectedTrackIds?: string[];
  onSelectionChange?: (trackIds: string[]) => void;
  onOpenPolicyMenu?: () => void;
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
  const grouped = new Map<string, { label: string; tracks: UnifiedTrack[]; sourceId: string }>();

  for (const item of items) {
    if (!item.track.localOnly) {
      continue;
    }

    const sourceLabel = getSourceLabel(item);
    const key = `${item.track.sourceId}:${sourceLabel}`;
    const existing = grouped.get(key) ?? { label: sourceLabel, tracks: [], sourceId: item.track.sourceId };
    existing.tracks.push(item);
    grouped.set(key, existing);
  }

  return [...grouped.entries()]
    .map(([key, value]) => ({
      key: `source:${key}`,
      label: value.label,
      tracks: value.tracks.sort((left, right) => left.track.title.localeCompare(right.track.title)),
      sourceId: value.sourceId,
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
  sourceId: string,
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
    sourceId,
    descendantTrackIds: tracks.map((entry) => entry.track.id),
  });

  if (!open) {
    return;
  }

  const { directTracks, folders } = buildChildBuckets(tracks, pathDepth + 1);

  for (const folder of folders) {
    projectFolderRows(rows, folder.tracks, `${folderKey}/${folder.label}`, folder.label, depth + 1, pathDepth + 1, sourceId, openKeys);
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
      sourceId: entry.track.sourceId,
      descendantTrackIds: [entry.track.id],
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
      sourceId: source.sourceId,
      descendantTrackIds: source.tracks.map((entry) => entry.track.id),
    });

    if (!open) {
      continue;
    }

    const { directTracks, folders } = buildChildBuckets(source.tracks, 0);

    for (const folder of folders) {
      projectFolderRows(rows, folder.tracks, `${source.key}/${folder.label}`, folder.label, 1, 0, source.sourceId, openKeys);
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
        sourceId: entry.track.sourceId,
        descendantTrackIds: [entry.track.id],
      });
    }
  }

  return rows;
};

const selectionState = (descendantTrackIds: string[], selectedTrackIds: ReadonlySet<string>) => {
  if (!descendantTrackIds.length) {
    return { all: false, some: false };
  }

  const selectedCount = descendantTrackIds.filter((trackId) => selectedTrackIds.has(trackId)).length;
  return {
    all: selectedCount === descendantTrackIds.length,
    some: selectedCount > 0 && selectedCount < descendantTrackIds.length,
  };
};

const policyChipColor = (policy: ImportBehaviorPolicy) => {
  switch (policy.cacheMode) {
    case "keep-offline":
      return "success";
    case "wifi-cache":
      return "warning";
    case "stream-only":
      return "default";
    default:
      return "accent";
  }
};

export const HierarchyTrackTable = ({
  items,
  selectedTrackIds = [],
  onSelectionChange,
  onOpenPolicyMenu,
}: HierarchyTrackTableProps) => {
  const { playTrack, queue } = usePlayback();
  const { getEffectivePolicyForSource, getEffectivePolicyForTrack, getPolicyPresetLabel } = useSourcePreferences();
  const sourceKeys = useMemo(() => buildSourceGroups(items).map((source) => source.key), [items]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set(sourceKeys));
  const selectedTrackIdSet = useMemo(() => new Set(selectedTrackIds), [selectedTrackIds]);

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

  const toggleRowSelection = (trackIds: string[]) => {
    if (!onSelectionChange) {
      return;
    }

    const shouldSelect = trackIds.some((trackId) => !selectedTrackIdSet.has(trackId));
    const next = new Set(selectedTrackIdSet);

    for (const trackId of trackIds) {
      if (shouldSelect) {
        next.add(trackId);
      } else {
        next.delete(trackId);
      }
    }

    onSelectionChange([...next]);
  };

  if (!visibleRows.length) {
    return (
      <div className="rounded-[20px] bg-[var(--theme-colors-glass)] px-4 py-6 text-sm text-[var(--theme-colors-muted)]">
        No imported media yet. Add songs or a folder to build a source-organized tree.
      </div>
    );
  }

  return (
    <div className="library-table">
      <div className="library-table-toolbar">
        <div>
          <p className="library-table-toolbar-title">Imported sources</p>
          <p className="library-table-toolbar-copy">
            Source rules can be global, per source, or applied to the current selection.
          </p>
        </div>
        <button className="library-table-settings" onClick={onOpenPolicyMenu} type="button">
          <Settings2 size={16} />
          <span>{selectedTrackIds.length ? `${selectedTrackIds.length} selected` : "Policies"}</span>
        </button>
      </div>
      <div className="library-table-header">
        <div />
        <div>Title</div>
        <div>Policy</div>
        <div>Size</div>
      </div>
      <div className="library-table-body">
        {visibleRows.map((row) => {
          const currentPolicy =
            row.kind === "track" && row.entry
              ? getEffectivePolicyForTrack(row.entry.track.id, row.entry.track.sourceId)
              : getEffectivePolicyForSource(row.sourceId ?? "");
          const selection = selectionState(row.descendantTrackIds, selectedTrackIdSet);

          if (row.kind === "track" && row.entry) {
            return (
              <div
                key={row.key}
                className="library-table-row library-table-row-track"
                style={{ ["--row-depth" as string]: row.depth }}
              >
                <div className="library-table-checkbox">
                  <input
                    checked={selection.all}
                    className="library-table-native-checkbox"
                    type="checkbox"
                    onChange={() => toggleRowSelection(row.descendantTrackIds)}
                  />
                </div>
                <button className="library-table-row-action" onClick={() => playTrack(row.entry!.track, queue)} type="button">
                  <div className="library-table-title">
                    <span className="truncate">{row.label}</span>
                  </div>
                  <div className="library-table-meta truncate">{row.meta}</div>
                  <div className="library-table-policy">
                    <Chip color={policyChipColor(currentPolicy)} size="sm" variant="soft">
                      {getPolicyPresetLabel(currentPolicy)}
                    </Chip>
                  </div>
                  <div className="library-table-size">{row.sizeLabel}</div>
                </button>
              </div>
            );
          }

          return (
            <div
              key={row.key}
              className={`library-table-row ${row.kind === "source" ? "library-table-row-source" : "library-table-row-group"}`}
              style={{ ["--row-depth" as string]: row.depth }}
            >
              <div className="library-table-checkbox">
                <input
                  checked={selection.all}
                  className="library-table-native-checkbox"
                  ref={(element) => {
                    if (element) {
                      element.indeterminate = selection.some;
                    }
                  }}
                  type="checkbox"
                  onChange={() => toggleRowSelection(row.descendantTrackIds)}
                />
              </div>
              <button
                className="library-table-row-action"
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
                type="button"
              >
                <div className="library-table-title">
                  {row.open ? <ChevronDown size={row.kind === "source" ? 16 : 14} /> : <ChevronRight size={row.kind === "source" ? 16 : 14} />}
                  <span className="truncate">{row.label}</span>
                </div>
                <div className="library-table-meta">{row.meta}</div>
                <div className="library-table-policy">
                  <Chip color={policyChipColor(currentPolicy)} size="sm" variant="soft">
                    {getPolicyPresetLabel(currentPolicy)}
                  </Chip>
                </div>
                <div className="library-table-size">{row.sizeLabel}</div>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
