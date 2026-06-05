import { Chip } from "@heroui/react";
import { ChevronDown, ChevronRight, CloudDownload, Settings2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportBehaviorPolicy, UnifiedTrack } from "../../domain/models";
import { policyPresets, useSourcePreferences } from "./SourcePreferencesProvider";
import { usePlayback } from "../playback/PlaybackProvider";
import { useLocalLibrary } from "./LocalLibraryProvider";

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

const formatMegabytes = (megabytes: number | null | undefined) => {
  const safeValue = Number.isFinite(megabytes) ? Number(megabytes) : 0;

  if (safeValue >= 1024) {
    return `${(safeValue / 1024).toFixed(1)} GB`;
  }

  return `${safeValue.toFixed(1)} MB`;
};

const getSourceLabel = (entry: UnifiedTrack) => entry.track.relativePath?.split("/")[0] || "Imported From This Device";

const getRelativeSegments = (entry: UnifiedTrack) => {
  const relativePath = entry.track.relativePath ?? entry.track.fileName ?? entry.track.title;
  const parts = relativePath.split("/").filter(Boolean);
  return parts.length <= 1 ? [] : parts.slice(1, -1);
};

const buildSourceGroups = (
  items: UnifiedTrack[],
  sourceMap: ReadonlyMap<string, { groupLabel?: string; kind: string; name: string }>,
) => {
  const grouped = new Map<string, { label: string; tracks: UnifiedTrack[]; sourceId: string; kinds: Set<string> }>();

  for (const item of items) {
    const sourceRecord = sourceMap.get(item.track.sourceId);
    const sourceLabel =
      sourceRecord?.groupLabel ||
      sourceRecord?.name ||
      (item.track.localOnly ? getSourceLabel(item) : item.track.artist || item.track.sourceId || "Imported");
    const key = sourceLabel;
    const existing =
      grouped.get(key) ?? { label: sourceLabel, tracks: [], sourceId: item.track.sourceId, kinds: new Set<string>() };
    existing.tracks.push(item);
    if (sourceRecord?.kind) {
      existing.kinds.add(sourceRecord.kind);
    }
    grouped.set(key, existing);
  }

  return [...grouped.entries()]
    .map(([key, value]) => ({
      key: `source:${key}`,
      label: value.label,
      tracks: value.tracks.sort((left, right) => left.track.title.localeCompare(right.track.title)),
      sourceId: value.sourceId,
      kindLabels: [...value.kinds],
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

const projectVisibleRows = (items: UnifiedTrack[], openKeys: ReadonlySet<string>, sourceMap: ReadonlyMap<string, { name: string; kind: string }>) => {
  const rows: LibraryVisibleRow[] = [];
  const sources = buildSourceGroups(items, sourceMap);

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
  const { registeredSources, removeRegisteredSource, sources, updateRegisteredSource } = useLocalLibrary();
  const { pinnedTrackIds, playTrack, queue, setPinnedTracks, togglePinned } = usePlayback();
  const {
    getEffectivePolicyForSource,
    getEffectivePolicyForTrack,
    getPolicyPresetLabel,
    updateSourcePolicy,
    applyPolicyToTracks,
  } = useSourcePreferences();
  const sourceMap = useMemo(
    () => new Map(sources.map((source) => [source.id, { groupLabel: source.groupLabel, kind: source.kind, name: source.name }])),
    [sources],
  );
  const sourceKeys = useMemo(() => buildSourceGroups(items, sourceMap).map((source) => source.key), [items, sourceMap]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set(sourceKeys));
  const selectedTrackIdSet = useMemo(() => new Set(selectedTrackIds), [selectedTrackIds]);
  const [openBranchMenuKey, setOpenBranchMenuKey] = useState<string | null>(null);
  const branchMenuRef = useRef<HTMLDivElement | null>(null);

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

  const visibleRows = useMemo(() => projectVisibleRows(items, openKeys, sourceMap), [items, openKeys, sourceMap]);

  useEffect(() => {
    if (!openBranchMenuKey) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      if (branchMenuRef.current?.contains(target)) {
        return;
      }

      setOpenBranchMenuKey(null);
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [openBranchMenuKey]);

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

  const applyBranchPreset = (row: LibraryVisibleRow, presetKey: keyof typeof policyPresets) => {
    const nextPolicy = policyPresets[presetKey];
    applyPolicyToTracks(row.descendantTrackIds, nextPolicy);

    if (row.kind === "source" && row.sourceId) {
      updateSourcePolicy(row.sourceId, nextPolicy);
    }

    setOpenBranchMenuKey(null);
  };

  const downloadBranchNow = (row: LibraryVisibleRow) => {
    setPinnedTracks(row.descendantTrackIds, true);
    applyPolicyToTracks(row.descendantTrackIds, policyPresets["keep-offline"]);

    if (row.kind === "source" && row.sourceId) {
      updateSourcePolicy(row.sourceId, policyPresets["keep-offline"]);
    }

    setOpenBranchMenuKey(null);
  };

  const renameSource = async (row: LibraryVisibleRow) => {
    if (row.kind !== "source" || !row.sourceId) {
      return;
    }

    const currentName = sourceMap.get(row.sourceId)?.name ?? row.label;
    const nextName = window.prompt("Rename or regroup this source", currentName)?.trim();

    if (!nextName || nextName === currentName) {
      return;
    }

    await updateRegisteredSource({ name: nextName, sourceId: row.sourceId });
    setOpenBranchMenuKey(null);
  };

  const removeSource = async (row: LibraryVisibleRow) => {
    if (row.kind !== "source" || !row.sourceId) {
      return;
    }

    if (!window.confirm(`Remove source "${row.label}" and its registered tracks?`)) {
      return;
    }

    await removeRegisteredSource(row.sourceId);
    setOpenBranchMenuKey(null);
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
        <div>Location</div>
        <div>Policy</div>
        <div>Size</div>
        <div>Actions</div>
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
                <div className="library-table-actions">
                  <button
                    aria-label={pinnedTrackIds.includes(row.entry.track.id) ? "Remove forced download" : "Force download"}
                    className={`library-table-icon-button ${pinnedTrackIds.includes(row.entry.track.id) ? "library-table-icon-button-active" : ""}`}
                    type="button"
                    onClick={() => togglePinned(row.entry!.track.id)}
                  >
                    <CloudDownload size={15} />
                  </button>
                </div>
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
                onContextMenu={(event) => {
                  event.preventDefault();
                  setOpenBranchMenuKey(row.key);
                }}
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
              <div ref={openBranchMenuKey === row.key ? branchMenuRef : undefined} className="library-table-actions">
                <button
                  aria-label={`Open ${row.kind} actions`}
                  className={`library-table-icon-button ${openBranchMenuKey === row.key ? "library-table-icon-button-active" : ""}`}
                  type="button"
                  onClick={() => setOpenBranchMenuKey((current) => (current === row.key ? null : row.key))}
                >
                  <Settings2 size={15} />
                </button>
                {openBranchMenuKey === row.key ? (
                  <div className="library-row-menu">
                    <button className="library-row-menu-item" type="button" onClick={() => applyBranchPreset(row, "low-data")}>
                      Low data
                    </button>
                    <button className="library-row-menu-item" type="button" onClick={() => applyBranchPreset(row, "smart-cache")}>
                      Smart cache
                    </button>
                    <button className="library-row-menu-item" type="button" onClick={() => applyBranchPreset(row, "keep-offline")}>
                      Keep offline
                    </button>
                    <button className="library-row-menu-item" type="button" onClick={() => downloadBranchNow(row)}>
                      Download all
                    </button>
                    <button className="library-row-menu-item" type="button" onClick={() => applyBranchPreset(row, "stream-only")}>
                      Prefer sync / stream
                    </button>
                    {row.kind === "source" ? (
                      <>
                        <button className="library-row-menu-item" type="button" onClick={() => void renameSource(row)}>
                          Rename / merge group
                        </button>
                        <button className="library-row-menu-item" type="button" onClick={() => void removeSource(row)}>
                          Remove source
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
