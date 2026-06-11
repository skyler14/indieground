import { Chip } from "@heroui/react";
import { AlertTriangle, ChevronDown, ChevronRight, CloudDownload, Eye, EyeOff, Settings2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportBehaviorPolicy, UnifiedTrack } from "../../domain/models";
import { AppContextMenu, AppContextMenuItem, AppContextMenuSeparator } from "../layout/AppContextMenu";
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
  visibilityScope?: string;
  descendantTrackIds: string[];
}

interface HierarchyTrackTableProps {
  items: UnifiedTrack[];
  selectedTrackIds?: string[];
  sourceIssueIds?: string[];
  onSelectionChange?: (trackIds: string[]) => void;
  onOpenPolicyMenu?: () => void;
  onOpenSourceIssue?: (sourceId: string) => void;
}

const formatMegabytes = (megabytes: number | null | undefined) => {
  const safeValue = Number.isFinite(megabytes) ? Number(megabytes) : 0;

  if (safeValue >= 1024) {
    return `${(safeValue / 1024).toFixed(1)} GB`;
  }

  return `${safeValue.toFixed(1)} MB`;
};

const ROW_HEIGHT = 48;
const VIEWPORT_HEIGHT = 640;
const OVERSCAN_ROWS = 10;

const getSourceLabel = (entry: UnifiedTrack) => entry.track.relativePath?.split("/")[0] || "Imported From This Device";

const getRelativeSegments = (
  entry: UnifiedTrack,
  sourceMap: ReadonlyMap<string, { groupLabel?: string; kind: string; name: string }>,
) => {
  const relativePath = entry.track.relativePath ?? entry.track.fileName ?? entry.track.title;
  const parts = relativePath.split("/").filter(Boolean);
  const folderParts = parts.length <= 1 ? [] : parts.slice(0, -1);
  const sourceKind = sourceMap.get(entry.track.sourceId)?.kind;

  if (sourceKind === "local-import" && folderParts.length > 1) {
    return folderParts.slice(1);
  }

  return folderParts;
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

const buildChildBuckets = (
  tracks: UnifiedTrack[],
  pathDepth: number,
  sourceMap: ReadonlyMap<string, { groupLabel?: string; kind: string; name: string }>,
) => {
  const folders = new Map<string, UnifiedTrack[]>();
  const directTracks: UnifiedTrack[] = [];

  for (const entry of tracks) {
    const segment = getRelativeSegments(entry, sourceMap)[pathDepth];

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
  pathSegments: string[],
  sourceId: string,
  openKeys: ReadonlySet<string>,
  sourceMap: ReadonlyMap<string, { groupLabel?: string; kind: string; name: string }>,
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
    visibilityScope: `path:${sourceId}:${pathSegments.join("/")}`,
    descendantTrackIds: tracks.map((entry) => entry.track.id),
  });

  if (!open) {
    return;
  }

  const { directTracks, folders } = buildChildBuckets(tracks, pathDepth + 1, sourceMap);

  for (const folder of folders) {
    projectFolderRows(
      rows,
      folder.tracks,
      `${folderKey}/${folder.label}`,
      folder.label,
      depth + 1,
      pathDepth + 1,
      [...pathSegments, folder.label],
      sourceId,
      openKeys,
      sourceMap,
    );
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
      visibilityScope: `track:${entry.track.id}`,
      descendantTrackIds: [entry.track.id],
    });
  }
};

const projectVisibleRows = (
  items: UnifiedTrack[],
  openKeys: ReadonlySet<string>,
  sourceMap: ReadonlyMap<string, { groupLabel?: string; kind: string; name: string }>,
) => {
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
      visibilityScope: `source:${source.sourceId}`,
      descendantTrackIds: source.tracks.map((entry) => entry.track.id),
    });

    if (!open) {
      continue;
    }

    const { directTracks, folders } = buildChildBuckets(source.tracks, 0, sourceMap);

    for (const folder of folders) {
      projectFolderRows(rows, folder.tracks, `${source.key}/${folder.label}`, folder.label, 1, 0, [folder.label], source.sourceId, openKeys, sourceMap);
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
        visibilityScope: `track:${entry.track.id}`,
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
  sourceIssueIds = [],
  selectedTrackIds = [],
  onSelectionChange,
  onOpenPolicyMenu,
  onOpenSourceIssue,
}: HierarchyTrackTableProps) => {
  const { registeredSources, removeRegisteredSource, sources, updateRegisteredSource } = useLocalLibrary();
  const { pinnedTrackIds, playTrack, queue, setPinnedTracks, togglePinned } = usePlayback();
  const {
    getEffectivePolicyForSource,
    getEffectivePolicyForTrack,
    getPolicyPresetLabel,
    areTracksHidden,
    isLibraryScopeHidden,
    setLibraryScopeVisible,
    setTracksLibraryVisible,
    updateSourcePolicy,
    applyPolicyToTracks,
  } = useSourcePreferences();
  const sourceMap = useMemo(
    () => new Map(sources.map((source) => [source.id, { groupLabel: source.groupLabel, kind: source.kind, name: source.name }])),
    [sources],
  );
  const sourceKeys = useMemo(() => buildSourceGroups(items, sourceMap).map((source) => source.key), [items, sourceMap]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set(sourceKeys));
  const [scrollTop, setScrollTop] = useState(0);
  const selectedTrackIdSet = useMemo(() => new Set(selectedTrackIds), [selectedTrackIds]);
  const sourceIssueIdSet = useMemo(() => new Set(sourceIssueIds), [sourceIssueIds]);
  const [branchMenu, setBranchMenu] = useState<{ key: string; x: number; y: number } | null>(null);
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
  const windowState = useMemo(() => {
    const visibleRowCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT);
    const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
    const endIndex = Math.min(visibleRows.length, startIndex + visibleRowCount + OVERSCAN_ROWS * 2);

    return {
      bottomSpacer: Math.max(0, (visibleRows.length - endIndex) * ROW_HEIGHT),
      rows: visibleRows.slice(startIndex, endIndex),
      topSpacer: startIndex * ROW_HEIGHT,
    };
  }, [scrollTop, visibleRows]);

  useEffect(() => {
    if (!branchMenu) {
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

      setBranchMenu(null);
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [branchMenu]);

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

    setBranchMenu(null);
  };

  const downloadBranchNow = (row: LibraryVisibleRow) => {
    setPinnedTracks(row.descendantTrackIds, true);
    applyPolicyToTracks(row.descendantTrackIds, policyPresets["keep-offline"]);

    if (row.kind === "source" && row.sourceId) {
      updateSourcePolicy(row.sourceId, policyPresets["keep-offline"]);
    }

    setBranchMenu(null);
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
    setBranchMenu(null);
  };

  const removeSource = async (row: LibraryVisibleRow) => {
    if (row.kind !== "source" || !row.sourceId) {
      return;
    }

    if (!window.confirm(`Remove source "${row.label}" and its registered tracks?`)) {
      return;
    }

    await removeRegisteredSource(row.sourceId);
    setBranchMenu(null);
  };

  if (!visibleRows.length) {
    return (
      <div className="rounded-[20px] bg-[var(--theme-colors-glass)] px-4 py-6 text-sm text-[var(--theme-colors-muted)]">
        No indexed media yet. Add songs, a folder, or a manifest URL to build a source-organized tree.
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
      <div className="library-table-body" onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
        {windowState.topSpacer ? <div className="library-table-spacer" style={{ height: windowState.topSpacer }} /> : null}
        {windowState.rows.map((row) => {
          const currentPolicy =
            row.kind === "track" && row.entry
              ? getEffectivePolicyForTrack(row.entry.track.id, row.entry.track.sourceId)
              : getEffectivePolicyForSource(row.sourceId ?? "");
          const selection = selectionState(row.descendantTrackIds, selectedTrackIdSet);
          const rowHidden = row.visibilityScope ? isLibraryScopeHidden(row.visibilityScope) : areTracksHidden(row.descendantTrackIds);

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
                    aria-label={rowHidden ? "Show in library" : "Hide from library"}
                    className={`library-table-icon-button ${rowHidden ? "library-table-icon-button-active" : ""}`}
                    type="button"
                    onClick={() => setTracksLibraryVisible(row.descendantTrackIds, rowHidden)}
                  >
                    {rowHidden ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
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
                  setBranchMenu({ key: row.key, x: event.clientX, y: event.clientY });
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
              <div className="library-table-actions">
                {row.kind === "source" && row.sourceId && sourceIssueIdSet.has(row.sourceId) ? (
                  <button
                    aria-label="Repair source URL"
                    className="library-table-icon-button library-table-icon-button-warning"
                    type="button"
                    onClick={() => onOpenSourceIssue?.(row.sourceId!)}
                  >
                    <AlertTriangle size={15} />
                  </button>
                ) : null}
                <button
                  aria-label={`Open ${row.kind} actions`}
                  className={`library-table-icon-button ${branchMenu?.key === row.key ? "library-table-icon-button-active" : ""}`}
                  type="button"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    if (branchMenu?.key === row.key) {
                      setBranchMenu(null);
                      return;
                    }

                    const bounds = event.currentTarget.getBoundingClientRect();
                    setBranchMenu({ key: row.key, x: bounds.right - 220, y: bounds.bottom + 6 });
                  }}
                >
                  <Settings2 size={15} />
                </button>
                {branchMenu?.key === row.key ? (
                  <AppContextMenu
                    className="library-row-menu"
                    maxHeight={520}
                    menuRef={branchMenuRef}
                    width={220}
                    x={branchMenu.x}
                    y={branchMenu.y}
                  >
                    <AppContextMenuItem onClick={() => applyBranchPreset(row, "low-data")}>
                      Low data
                    </AppContextMenuItem>
                    <AppContextMenuItem onClick={() => applyBranchPreset(row, "smart-cache")}>
                      Smart cache
                    </AppContextMenuItem>
                    <AppContextMenuItem onClick={() => applyBranchPreset(row, "keep-offline")}>
                      Keep offline
                    </AppContextMenuItem>
                    <AppContextMenuItem onClick={() => downloadBranchNow(row)}>
                      Download all
                    </AppContextMenuItem>
                    <AppContextMenuItem onClick={() => applyBranchPreset(row, "stream-only")}>
                      Prefer sync / stream
                    </AppContextMenuItem>
                    <AppContextMenuSeparator />
                    <AppContextMenuItem
                      onClick={() => {
                        if (row.visibilityScope) {
                          setLibraryScopeVisible(row.visibilityScope, rowHidden);
                        }
                        setBranchMenu(null);
                      }}
                    >
                      {rowHidden ? "Show in library" : "Hide from library"}
                    </AppContextMenuItem>
                    {row.kind === "source" ? (
                      <>
                        <AppContextMenuItem onClick={() => void renameSource(row)}>
                          Rename / merge group
                        </AppContextMenuItem>
                        <AppContextMenuItem destructive onClick={() => void removeSource(row)}>
                          Remove source
                        </AppContextMenuItem>
                      </>
                    ) : null}
                  </AppContextMenu>
                ) : null}
              </div>
            </div>
          );
        })}
        {windowState.bottomSpacer ? <div className="library-table-spacer" style={{ height: windowState.bottomSpacer }} /> : null}
      </div>
    </div>
  );
};
