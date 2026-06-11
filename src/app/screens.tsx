import { Button, Card, Chip, Input } from "@heroui/react";
import {
  AlertTriangle,
  CloudDownload,
  FolderPlus,
  HardDriveDownload,
  Headphones,
  Play,
  Radio,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  X,
  UserRound,
  Wifi,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { sourceKindLabel } from "../domain/library";
import { playlists } from "../domain/mock-data";
import type { ImportBehaviorPolicy, Playlist, Source, UnifiedTrack } from "../domain/models";
import { HierarchyTrackTable } from "../features/library/HierarchyTrackTable";
import { useLibrarySearch } from "../features/library/useLibrarySearch";
import { useLibrarySearchUi } from "../features/library/LibrarySearchUiProvider";
import { ImportControls } from "../features/library/ImportControls";
import { useLocalLibrary } from "../features/library/LocalLibraryProvider";
import type { SourcePlaybackIssue } from "../features/library/local-library";
import { ProgressiveTrackList } from "../features/library/ProgressiveTrackList";
import { policyPresets, useSourcePreferences } from "../features/library/SourcePreferencesProvider";
import { usePlayback } from "../features/playback/PlaybackProvider";

const formatDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
};

const availabilityTone: Record<string, "accent" | "success" | "warning" | "default"> = {
  Imported: "accent",
  Cached: "success",
  "On another device": "accent",
  "On my server": "default",
  Public: "warning",
};

type StorageUnit = "KB" | "MB" | "GB" | "TB";

const STORAGE_STOPS = [
  { label: "500 MB", valueMb: 500 },
  { label: "1 GB", valueMb: 1024 },
  { label: "2 GB", valueMb: 2048 },
] as const;

const UNIT_SCALE: Record<StorageUnit, number> = {
  KB: 1 / 1024,
  MB: 1,
  GB: 1024,
  TB: 1024 * 1024,
};

const formatMegabytes = (megabytes: number | null | undefined) => {
  const safeValue = Number.isFinite(megabytes) ? Number(megabytes) : 0;

  if (safeValue >= 1024) {
    return `${(safeValue / 1024).toFixed(1)} GB`;
  }

  return `${safeValue.toFixed(1)} MB`;
};

const encodePathSegments = (relativePath: string) => relativePath.split("/").filter(Boolean).map((segment) => encodeURIComponent(segment)).join("/");

const buildSourceCandidateUrl = (streamBaseUrl: string, relativePath: string) =>
  new URL(encodePathSegments(relativePath), streamBaseUrl.endsWith("/") ? streamBaseUrl : `${streamBaseUrl}/`).toString();

const formatUnitValue = (valueMb: number, unit: StorageUnit) => {
  const safeValue = Number.isFinite(valueMb) ? valueMb : 0;
  const scaled = safeValue / UNIT_SCALE[unit];

  if (Number.isInteger(scaled)) {
    return String(scaled);
  }

  return scaled.toFixed(unit === "KB" ? 0 : 2).replace(/\.?0+$/, "");
};

const CacheBudgetControl = ({
  budgetMb,
  onChange,
}: {
  budgetMb: number;
  onChange: (value: number) => void;
}) => {
  const initialUnit = budgetMb >= UNIT_SCALE.TB ? "TB" : budgetMb >= UNIT_SCALE.GB ? "GB" : budgetMb >= 1 ? "MB" : "KB";
  const [customValue, setCustomValue] = useState(() => formatUnitValue(budgetMb, initialUnit));
  const [customUnit, setCustomUnit] = useState<StorageUnit>(initialUnit);
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  const [inputActive, setInputActive] = useState(false);
  const sliderValue = Math.min(Math.max(budgetMb, 0), 2048);
  const customControlsRef = useRef<HTMLDivElement | null>(null);

  const commitCustom = (value: string, unit: StorageUnit) => {
    const parsed = Number(value);

    if (!Number.isFinite(parsed) || parsed <= 0) {
      return;
    }

    onChange(Math.round(parsed * UNIT_SCALE[unit]));
  };

  const finishEditing = () => {
    setInputActive(false);
    setShowUnitPicker(false);
    commitCustom(customValue, customUnit);
  };

  useEffect(() => {
    if (!showUnitPicker) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      if (customControlsRef.current?.contains(target)) {
        return;
      }

      finishEditing();
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [customUnit, customValue, showUnitPicker]);

  return (
    <div className="budget-compact">
      <div className="budget-meter-layout">
        <div className="budget-meter-wrap">
          <input
            aria-label="Managed cache budget"
            className="budget-meter"
            max="2048"
            min="0"
            step="1"
            type="range"
            value={sliderValue}
            onChange={(event) => onChange(Number(event.target.value))}
          />
          <div className="budget-meter-points" aria-hidden="true">
            {STORAGE_STOPS.map((stop) => (
              <button
                key={stop.label}
                className={`budget-meter-point ${Math.abs(budgetMb - stop.valueMb) < 8 ? "budget-meter-point-active" : ""}`}
                onClick={() => onChange(stop.valueMb)}
                type="button"
              >
                <span className="budget-meter-dot" />
                <span className="budget-meter-label">{stop.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div ref={customControlsRef} className="budget-custom-column">
          <div className="budget-custom-row">
            <label className="budget-custom-label">
              <input
                className="budget-custom-input"
                inputMode="decimal"
                pattern="[0-9]*[.]?[0-9]*"
                type="text"
                value={customValue}
                onBlur={() => {
                  window.setTimeout(() => {
                    const active = document.activeElement;
                    if (active instanceof HTMLElement && active.closest(".budget-custom-column")) {
                      return;
                    }
                    finishEditing();
                  }, 0);
                }}
                onFocus={() => setInputActive(true)}
                onChange={(event) => {
                  const nextValue = event.target.value.replace(/[^0-9.]/g, "");
                  setCustomValue(nextValue);
                }}
                onKeyDown={(event) => {
                  const alias = event.key.toLowerCase();

                  if (alias === "k" || alias === "m" || alias === "g" || alias === "t") {
                    event.preventDefault();
                    const nextUnit = ({ k: "KB", m: "MB", g: "GB", t: "TB" } as const)[alias];
                    setCustomUnit(nextUnit);
                    return;
                  }

                  if (event.key === "Enter") {
                    event.preventDefault();
                    finishEditing();
                  }
                }}
              />
            </label>

            <div className="budget-unit-shell">
              <button
                className="budget-unit-trigger"
                onBlur={() => {
                  window.setTimeout(() => {
                    const active = document.activeElement;
                    if (active instanceof HTMLElement && active.closest(".budget-custom-column")) {
                      return;
                    }
                    finishEditing();
                  }, 0);
                }}
                onClick={() => {
                  setInputActive(true);
                  setShowUnitPicker((current) => !current);
                }}
                type="button"
              >
                {customUnit}
              </button>

              {showUnitPicker ? (
                <div className="budget-unit-popover">
                  {(["KB", "MB", "GB", "TB"] as StorageUnit[]).map((unit) => (
                    <button
                      key={unit}
                      className={`budget-unit-option ${customUnit === unit ? "budget-unit-option-active" : ""}`}
                      onClick={() => {
                        setCustomUnit(unit);
                        setShowUnitPicker(false);
                        commitCustom(customValue, unit);
                      }}
                      type="button"
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {inputActive ? (
            <div className="budget-kbd-row" aria-label="Unit shortcuts">
              {(["k", "m", "g", "t"] as const).map((key) => (
                <kbd key={key} className="budget-kbd">
                  {key}
                </kbd>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export const HomePage = () => {
  const { sources, unifiedTracks } = useLocalLibrary();
  const { currentTrack, playTrack } = usePlayback();

  return (
    <div className="page-stack">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">Bring your own music</p>
          <h1 className="hero-title">One player for your files, your folders, your boxes, your devices, and the public rail.</h1>
          <p className="hero-subtitle">
            Anonymous listening stays first-class. Import local audio now, then layer server libraries and sync on top.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button size="lg" variant="secondary" onPress={() => playTrack(currentTrack)}>
              <Play size={18} />
              Resume session
            </Button>
            <Button size="lg" variant="ghost">
              <Radio size={18} />
              Start radio
            </Button>
          </div>
        </div>

        <div className="hero-aside">
          <div className="hero-art-grid">
            {playlists.map((playlist) => (
              <img key={playlist.id} alt={playlist.title} className="hero-art-tile" src={playlist.artworkUrl} />
            ))}
            {unifiedTracks.slice(0, 2).map((entry) => (
              <img key={entry.canonicalId} alt={entry.track.title} className="hero-art-tile" src={entry.track.artworkUrl} />
            ))}
          </div>
          <div className="hero-stat">
            <p className="text-xs uppercase tracking-[0.24em] text-[var(--theme-colors-muted)]">
              Source fabric
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {sources.map((source) => (
                <Chip key={source.id} color="accent" variant="soft">
                  {source.name}
                </Chip>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="workspace-grid">
        <Card className="glass-panel min-h-[320px] bg-white/0">
          <Card.Header>
            <Card.Title>What works now</Card.Title>
            <Card.Description>
              The shell now accepts real local music imports instead of only fixed demo metadata.
            </Card.Description>
          </Card.Header>
          <Card.Content className="space-y-3">
            {[
              "Import multiple songs from this device",
              "Import folders on browsers supporting directory selection",
              "Persist imported blobs in IndexedDB",
              "Deduplicate by content hash",
              "Play imported tracks after reload",
            ].map((item, index) => (
              <div key={item} className="flex items-center gap-3 rounded-[18px] bg-[var(--theme-colors-glass)] px-4 py-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--theme-colors-accentCoolSoft)] text-sm font-semibold">
                  {index + 1}
                </div>
                <p className="text-sm">{item}</p>
              </div>
            ))}
          </Card.Content>
        </Card>

        <Card className="glass-panel bg-white/0">
          <Card.Header>
            <Card.Title>Current constraints</Card.Title>
            <Card.Description>v0.1 still keeps filesystem behavior honest and browser-scoped.</Card.Description>
          </Card.Header>
          <Card.Content className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
              <ShieldCheck className="mb-3 text-[var(--theme-colors-accent)]" size={18} />
              <p className="text-sm font-medium">No forced sign-in</p>
              <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">Local imports, queue state, and playback still work anonymously.</p>
            </div>
            <div className="rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
              <HardDriveDownload className="mb-3 text-[var(--theme-colors-accent)]" size={18} />
              <p className="text-sm font-medium">Browser-managed storage</p>
              <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">Imported blobs live in IndexedDB, not a linked filesystem mount.</p>
            </div>
            <div className="rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
              <Server className="mb-3 text-[var(--theme-colors-accent)]" size={18} />
              <p className="text-sm font-medium">Manifest-first next</p>
              <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">This unlocks local BYOM first. Remote directory crawling and manifest generation come next.</p>
            </div>
            <div className="rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
              <Wifi className="mb-3 text-[var(--theme-colors-accent)]" size={18} />
              <p className="text-sm font-medium">Honest offline UX</p>
              <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">Imported media is playable offline after the import completes in this browser profile.</p>
            </div>
          </Card.Content>
        </Card>
      </section>
    </div>
  );
};

export const LibraryPage = () => {
  const { q } = useSearch({ from: "/library" });
  const { archivedTrackIds, importedTracks, sources, unifiedTracks } = useLocalLibrary();
  const { setStatus: setSearchStatus } = useLibrarySearchUi();
  const { isTrackLibraryVisible } = useSourcePreferences();
  const archivedTrackIdSet = useMemo(() => new Set(archivedTrackIds), [archivedTrackIds]);
  const visibleTracks = useMemo(
    () => unifiedTracks.filter((entry) => !archivedTrackIdSet.has(entry.track.id) && isTrackLibraryVisible(entry.track)),
    [archivedTrackIdSet, isTrackLibraryVisible, unifiedTracks],
  );
  const { error: searchError, isIndexing, results } = useLibrarySearch(visibleTracks, sources, q);
  const filteredTracks = q.trim() ? results : visibleTracks;

  useEffect(() => {
    setSearchStatus({
      count: q.trim() ? results.length : visibleTracks.length,
      error: searchError,
      indexing: isIndexing,
    });
  }, [isIndexing, q, results.length, searchError, setSearchStatus, visibleTracks.length]);

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">My Library</p>
          <h1 className="page-title">Merged metadata across imported local files, cache, authorized devices, remote storage, and public manifests.</h1>
        </div>
        <div className="flex flex-wrap gap-3">
          <Chip color="success" variant="soft">Hash dedupe active</Chip>
          <Chip color="accent" variant="soft">Manifest-first sync</Chip>
          <Chip color="default" variant="soft">{importedTracks.length} imported local</Chip>
        </div>
      </section>

      <ProgressiveTrackList items={filteredTracks} />
    </div>
  );
};

const playlistTrackEntries = (playlist: Playlist | null, items: UnifiedTrack[]) => {
  if (!playlist) {
    return [];
  }

  const byTrackId = new Map(items.map((entry) => [entry.track.id, entry]));
  return playlist.trackIds.map((trackId) => byTrackId.get(trackId)).filter((entry): entry is UnifiedTrack => Boolean(entry));
};

export const PlaylistsPage = () => {
  const { id } = useSearch({ from: "/playlists" });
  const navigate = useNavigate({ from: "/playlists" });
  const { playlists, unifiedTracks } = useLocalLibrary();
  const { currentTrack, queue, queueIndex } = usePlayback();
  const queuePlaylist = useMemo<Playlist>(
    () => ({
      id: "queue",
      title: "Queue",
      description: "Current play order",
      artworkUrl: currentTrack.artworkThumbUrl || currentTrack.artworkUrl,
      trackIds: queue.map((track) => track.id),
      sourceId: currentTrack.sourceId,
    }),
    [currentTrack, queue],
  );
  const allPlaylists = useMemo(() => [queuePlaylist, ...playlists], [playlists, queuePlaylist]);
  const selectedPlaylist = allPlaylists.find((playlist) => playlist.id === id) ?? allPlaylists[0] ?? null;
  const selectedItems = useMemo(
    () => (selectedPlaylist?.id === "queue"
      ? queue.map((track) => unifiedTracks.find((entry) => entry.track.id === track.id)).filter((entry): entry is UnifiedTrack => Boolean(entry))
      : playlistTrackEntries(selectedPlaylist, unifiedTracks)),
    [queue, selectedPlaylist, unifiedTracks],
  );

  useEffect(() => {
    if (!id && selectedPlaylist) {
      void navigate({ search: { id: selectedPlaylist.id }, replace: true });
    }
  }, [id, navigate, selectedPlaylist]);

  return (
    <div className="page-stack">
      <section className="page-head playlist-head">
        <div>
          <p className="eyebrow">Playlists</p>
          <h1 className="page-title">Queue and saved sets.</h1>
        </div>
      </section>

      <div className="playlist-layout">
        <aside className="playlist-sidebar glass-panel">
          {allPlaylists.map((playlist) => {
            const active = selectedPlaylist?.id === playlist.id;
            return (
              <button
                key={playlist.id}
                className={`playlist-card ${active ? "playlist-card-active" : ""}`}
                type="button"
                onClick={() => void navigate({ search: { id: playlist.id }, replace: true })}
              >
                <img alt="" className="playlist-card-art" src={playlist.artworkUrl || currentTrack.artworkThumbUrl || currentTrack.artworkUrl} />
                <span>
                  <strong>{playlist.title}</strong>
                  <small>{playlist.id === "queue" ? `${queueIndex + 1}/${queue.length} playing` : `${playlist.trackIds.length} tracks`}</small>
                </span>
              </button>
            );
          })}
        </aside>
        <section className="playlist-main">
          <div className="playlist-title-row">
            <div>
              <p className="eyebrow">{selectedPlaylist?.id === "queue" ? "Ephemeral" : "Playlist"}</p>
              <h2>{selectedPlaylist?.title ?? "Queue"}</h2>
            </div>
            <span>{selectedItems.length} tracks</span>
          </div>
          <ProgressiveTrackList
            items={selectedItems}
            playlistId={selectedPlaylist?.id === "queue" ? undefined : selectedPlaylist?.id}
          />
        </section>
      </div>
    </div>
  );
};

export const SearchPage = () => {
  const { q } = useSearch({ from: "/search" });
  const navigate = useNavigate({ from: "/search" });

  useEffect(() => {
    void navigate({ to: "/library", search: { q }, replace: true });
  }, [navigate, q]);

  return null;
};

const testAudioUrl = (url: string) =>
  new Promise<void>((resolve, reject) => {
    const audio = document.createElement("audio");
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timed out while checking the audio URL."));
    }, 8000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      audio.removeAttribute("src");
      audio.load();
    };

    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      cleanup();
      resolve();
    };
    audio.onerror = () => {
      cleanup();
      reject(new Error("The browser could not load that audio URL."));
    };
    audio.src = url;
  });

const SourceRepairPanel = ({
  issue,
  onClose,
  onSaveLocal,
  onSave,
  source,
}: {
  issue?: SourcePlaybackIssue;
  onClose: () => void;
  onSaveLocal: (streamBaseUrl: string) => Promise<void>;
  onSave: (streamBaseUrl: string) => Promise<void>;
  source?: Source;
}) => {
  const [value, setValue] = useState(source?.streamBaseUrl || source?.location || "");
  const [status, setStatus] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const candidateUrl = useMemo(() => {
    if (!issue?.relativePath || !value.trim()) {
      return "";
    }

    try {
      return buildSourceCandidateUrl(value.trim(), issue.relativePath);
    } catch {
      return "";
    }
  }, [issue?.relativePath, value]);

  useEffect(() => {
    setValue(source?.streamBaseUrl || source?.location || "");
    setStatus(null);
  }, [source?.id, source?.location, source?.streamBaseUrl]);

  if (!source || !issue) {
    return null;
  }

  const testAndSave = async () => {
    if (!candidateUrl) {
      setStatus("Enter a valid stream root URL.");
      return;
    }

    setIsTesting(true);
    setStatus(null);

    try {
      await testAudioUrl(candidateUrl);
      await onSave(value.trim());
      setStatus("Pattern saved for this source.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Audio URL check failed.");
    } finally {
      setIsTesting(false);
    }
  };

  const saveLocal = async () => {
    if (!candidateUrl) {
      setStatus("Enter a valid stream root URL.");
      return;
    }

    await onSaveLocal(value.trim());
    setStatus("Saved for this track only.");
  };

  return (
    <section className="source-repair-panel">
      <div className="source-repair-head">
        <div>
          <p className="eyebrow">Source URL repair</p>
          <h2 className="text-xl font-semibold">{source.name}</h2>
        </div>
        <button className="library-table-icon-button" onClick={onClose} type="button">
          <X size={15} />
        </button>
      </div>
      <div className="source-repair-grid">
        <label className="import-mode-field">
          <span className="import-mode-label">Manifest URL</span>
          <Input aria-label="Manifest URL" readOnly value={source.location} variant="secondary" />
        </label>
        <label className="import-mode-field">
          <span className="import-mode-label">Stream root URL</span>
          <Input
            aria-label="Stream root URL"
            placeholder="https://151.80.40.155/tlmc/"
            value={value}
            variant="secondary"
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      </div>
      <div className="source-repair-detail">
        <p>Failed URL: {issue.failedUrl}</p>
        {candidateUrl ? <p>Candidate URL: {candidateUrl}</p> : null}
        {source.streamBaseUrls?.length ? <p>Known roots: {source.streamBaseUrls.join(" · ")}</p> : null}
        <p>{issue.message}</p>
      </div>
      <div className="source-repair-actions">
        <Button isDisabled={isTesting} variant="secondary" onPress={() => void testAndSave()}>
          {isTesting ? "Checking..." : "Check and apply to source"}
        </Button>
        <Button variant="ghost" onPress={() => void saveLocal()}>
          Save for this track
        </Button>
        <Button variant="ghost" onPress={() => void onSave(value.trim())}>
          Apply to source without checking
        </Button>
      </div>
      {status ? <p className="source-repair-status">{status}</p> : null}
    </section>
  );
};

export const DownloadsPage = () => {
  const {
    archivedTrackIds,
    bindTrackStreamBase,
    clearSourcePlaybackIssue,
    importedStorageMb,
    importedTracks,
    registeredSources,
    sources,
    sourceIssues,
    unifiedTracks,
    updateRegisteredSourceStreamBase,
  } = useLocalLibrary();
  const { cacheBudgetMb, pinnedTrackIds, setCacheBudgetMb } = usePlayback();
  const {
    applyPolicyToTracks,
    clearTrackPolicies,
    defaultPolicy,
    describeSourceConnection,
    getEffectivePolicyForSource,
    getPolicyPresetLabel,
    updateDefaultPolicy,
    updateSourcePolicy,
  } = useSourcePreferences();
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [repairSourceId, setRepairSourceId] = useState<string | null>(null);
  const [policyMenuOpen, setPolicyMenuOpen] = useState(false);
  const policyMenuRef = useRef<HTMLDivElement | null>(null);

  const cachedPlaybackMb = 0;
  const registeredSourceIds = useMemo(() => new Set(registeredSources.map((source) => source.id)), [registeredSources]);
  const archivedTrackIdSet = useMemo(() => new Set(archivedTrackIds), [archivedTrackIds]);
  const localSources = useMemo(
    () => sources.filter((source) => source.kind !== "public-manifest" || registeredSourceIds.has(source.id)),
    [registeredSourceIds, sources],
  );
  const sourceManagedItems = useMemo(() => {
    const sourceKindMap = new Map(sources.map((source) => [source.id, source.kind]));
    return unifiedTracks.filter((entry) => {
      const sourceKind = sourceKindMap.get(entry.track.sourceId);
      return sourceKind && (sourceKind !== "public-manifest" || registeredSourceIds.has(entry.track.sourceId));
    });
  }, [registeredSourceIds, sources, unifiedTracks]);
  const groupedLibraryItems = useMemo(
    () => sourceManagedItems.filter((entry) => !archivedTrackIdSet.has(entry.track.id)),
    [archivedTrackIdSet, sourceManagedItems],
  );
  const archivedLibraryItems = useMemo(
    () => sourceManagedItems.filter((entry) => archivedTrackIdSet.has(entry.track.id)),
    [archivedTrackIdSet, sourceManagedItems],
  );
  const sourceIssueIds = useMemo(() => sourceIssues.map((issue) => issue.sourceId), [sourceIssues]);
  const activeRepairIssue = useMemo(
    () => sourceIssues.find((issue) => issue.sourceId === repairSourceId),
    [repairSourceId, sourceIssues],
  );
  const activeRepairSource = useMemo(
    () => sources.find((source) => source.id === activeRepairIssue?.sourceId),
    [activeRepairIssue?.sourceId, sources],
  );

  useEffect(() => {
    if (!policyMenuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      if (policyMenuRef.current?.contains(target)) {
        return;
      }

      setPolicyMenuOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [policyMenuOpen]);

  const applyPresetToSelection = (policy: ImportBehaviorPolicy) => {
    applyPolicyToTracks(selectedTrackIds, policy);
    setPolicyMenuOpen(false);
  };

  return (
    <div className="page-stack">
      <section className="page-head page-head-compact">
        <div>
          <p className="eyebrow">Downloads / Cache</p>
          <h1 className="page-title">Imported media</h1>
        </div>
        <div className="storage-allocation">
          <p className="storage-allocation-label">Storage allocation</p>
          <p className="storage-allocation-value">{formatMegabytes(importedStorageMb)}</p>
          <p className="storage-allocation-secondary">
            <span className="storage-allocation-secondary-muted">{formatMegabytes(importedStorageMb)} + </span>
            <span>{formatMegabytes(cachedPlaybackMb)} / {formatMegabytes(cacheBudgetMb)}</span>
          </p>
          <p className="storage-allocation-note">Local source bytes</p>
          <div className="storage-allocation-controls">
            <CacheBudgetControl budgetMb={cacheBudgetMb} onChange={setCacheBudgetMb} />
          </div>
        </div>
      </section>

      <div className="workspace-grid workspace-grid-imported">
        <section className="relative source-management-surface">
          <div className="pb-4">
            <ImportControls compact />
          </div>
          {activeRepairIssue ? (
            <div className="pb-4">
              <SourceRepairPanel
                issue={activeRepairIssue}
                source={activeRepairSource}
                onClose={() => setRepairSourceId(null)}
                onSaveLocal={async (streamBaseUrl) => {
                  if (!activeRepairIssue) {
                    return;
                  }

                  await bindTrackStreamBase({ trackId: activeRepairIssue.trackId, streamBaseUrl });
                  setRepairSourceId(null);
                }}
                onSave={async (streamBaseUrl) => {
                  if (!activeRepairIssue) {
                    return;
                  }

                  await updateRegisteredSourceStreamBase({ sourceId: activeRepairIssue.sourceId, streamBaseUrl });
                  await clearSourcePlaybackIssue(activeRepairIssue.sourceId);
                  setRepairSourceId(null);
                }}
              />
            </div>
          ) : null}
          <div className="flex w-full items-start justify-between gap-4 pb-3">
              <div>
                <h2 className="text-xl font-semibold">Imported media</h2>
                <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">Source-grouped cache management with collapsible folders, direct track actions, and source-level rules.</p>
              </div>
              <div ref={policyMenuRef} className="import-policy-menu-wrap">
                <button
                  className={`import-policy-trigger ${policyMenuOpen ? "import-policy-trigger-open" : ""}`}
                  onClick={() => setPolicyMenuOpen((current) => !current)}
                  type="button"
                >
                  <Settings2 size={16} />
                </button>
                {policyMenuOpen ? (
                  <div className="import-policy-menu">
                    <p className="import-policy-menu-title">
                      {selectedTrackIds.length ? `${selectedTrackIds.length} selected track${selectedTrackIds.length === 1 ? "" : "s"}` : "Imported media policies"}
                    </p>
                    <p className="import-policy-menu-copy">
                      Apply selection-specific rules here, or adjust source defaults below.
                    </p>
                    <div className="import-policy-preset-list">
                      <button className="import-policy-preset" onClick={() => applyPresetToSelection(policyPresets["stream-only"])} type="button">
                        <span>Stream only</span>
                        <small>Never pre-cache unless asked</small>
                      </button>
                      <button className="import-policy-preset" onClick={() => applyPresetToSelection(policyPresets["smart-cache"])} type="button">
                        <span>Smart cache</span>
                        <small>Cache while active, ask on cellular</small>
                      </button>
                      <button className="import-policy-preset" onClick={() => applyPresetToSelection(policyPresets["low-data"])} type="button">
                        <span>Low data</span>
                        <small>Prefer Wi-Fi only cache work</small>
                      </button>
                      <button className="import-policy-preset" onClick={() => applyPresetToSelection(policyPresets["keep-offline"])} type="button">
                        <span>Keep offline</span>
                        <small>Pin and keep local when possible</small>
                      </button>
                    </div>
                    <button
                      className="import-policy-reset"
                      onClick={() => {
                        clearTrackPolicies(selectedTrackIds);
                        setPolicyMenuOpen(false);
                      }}
                      type="button"
                    >
                      Clear selection overrides
                    </button>
                    <div className="import-policy-divider" />
                    <div className="import-policy-source-list">
                      {localSources.map((source) => (
                        <div key={source.id} className="import-policy-source-row">
                          <div>
                            <p>{source.name}</p>
                            <small>{describeSourceConnection(source)}</small>
                          </div>
                          <button
                            className="import-policy-source-chip"
                            onClick={() =>
                              updateSourcePolicy(source.id, {
                                cacheMode:
                                  getEffectivePolicyForSource(source.id).cacheMode === "wifi-cache"
                                    ? defaultPolicy.cacheMode
                                    : "wifi-cache",
                              })
                            }
                            type="button"
                          >
                            {getPolicyPresetLabel(getEffectivePolicyForSource(source.id))}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          <div className="space-y-3">
            <HierarchyTrackTable
              items={groupedLibraryItems}
              selectedTrackIds={selectedTrackIds}
              sourceIssueIds={sourceIssueIds}
              onOpenPolicyMenu={() => setPolicyMenuOpen(true)}
              onOpenSourceIssue={setRepairSourceId}
              onSelectionChange={setSelectedTrackIds}
            />
            {archivedLibraryItems.length ? (
              <div className="archive-section">
                <div>
                  <p className="eyebrow">Archived</p>
                  <h3>Hidden from Library and search</h3>
                </div>
                <HierarchyTrackTable
                  items={archivedLibraryItems}
                  selectedTrackIds={selectedTrackIds}
                  sourceIssueIds={sourceIssueIds}
                  onOpenPolicyMenu={() => setPolicyMenuOpen(true)}
                  onOpenSourceIssue={setRepairSourceId}
                  onSelectionChange={setSelectedTrackIds}
                />
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
};

export const SettingsPage = () => {
  const {
    backdropMode,
    cacheBudgetMb,
    infiniteJukeboxSettings,
    setBackdropMode,
    setInfiniteJukeboxSettings,
  } = usePlayback();
  const {
    defaultPolicy,
    describeSourceConnection,
    getEffectivePolicyForSource,
    getPolicyPresetLabel,
    updateDefaultPolicy,
    updateSourcePolicy,
  } = useSourcePreferences();
  const { sources } = useLocalLibrary();
  const [settingsView, setSettingsView] = useState<"defaults" | "sources" | "session" | "jukebox">("defaults");
  const configurableSources = useMemo(
    () => sources.filter((source) => source.kind !== "public-manifest"),
    [sources],
  );

  const applyDefaultPreset = (key: keyof typeof policyPresets) => {
    updateDefaultPolicy(policyPresets[key]);
  };

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Settings</p>
          <h1 className="page-title">Simple control surfaces for playback, import policy, and source behavior.</h1>
        </div>
      </section>

      <div className="settings-menu-layout">
        <nav className="settings-menu glass-panel">
          {[
            { key: "defaults", title: "Import defaults", body: "Global cache and data behavior." },
            { key: "sources", title: "Source hooks", body: "Per-source remote and mounted behavior." },
            { key: "session", title: "Playback surface", body: "Backdrop and session posture." },
            { key: "jukebox", title: "Infinite jukebox", body: "Branching, timing, and hop-point visibility." },
          ].map((item) => (
            <button
              key={item.key}
              className={`settings-menu-item ${settingsView === item.key ? "settings-menu-item-active" : ""}`}
              onClick={() => setSettingsView(item.key as typeof settingsView)}
              type="button"
            >
              <span>{item.title}</span>
              <small>{item.body}</small>
            </button>
          ))}
        </nav>

        <Card className="glass-panel bg-white/0">
          <Card.Content className="space-y-5 pt-6">
            {settingsView === "defaults" ? (
              <>
                <div className="settings-detail-head">
                  <div>
                    <p className="eyebrow">Import defaults</p>
                    <h2 className="text-2xl font-semibold">Global cache and data rules</h2>
                  </div>
                  <Chip color="accent" variant="soft">
                    {getPolicyPresetLabel(defaultPolicy)}
                  </Chip>
                </div>
                <div className="settings-preset-grid">
                  {Object.entries(policyPresets).map(([key, policy]) => (
                    <button
                      key={key}
                      className={`settings-preset-card ${getPolicyPresetLabel(defaultPolicy) === getPolicyPresetLabel(policy) ? "settings-preset-card-active" : ""}`}
                      onClick={() => applyDefaultPreset(key as keyof typeof policyPresets)}
                      type="button"
                    >
                      <span>{getPolicyPresetLabel(policy)}</span>
                      <small>
                        {policy.cacheMode === "keep-offline"
                          ? "Pin and retain local copies where available."
                          : policy.cacheMode === "wifi-cache"
                            ? "Hold cache work for Wi-Fi and defer cellular."
                            : policy.cacheMode === "stream-only"
                              ? "Do not pre-cache unless the user asks."
                              : "Cache while active and ask before cellular use."}
                      </small>
                    </button>
                  ))}
                </div>
                <div className="setting-row">
                  <div>
                    <p className="font-medium">Current managed budget</p>
                    <p className="text-sm text-[var(--theme-colors-muted)]">
                      {cacheBudgetMb >= 1024 ? `${cacheBudgetMb / 1024} GB` : `${cacheBudgetMb} MB`}
                    </p>
                  </div>
                  <Chip color="default" variant="soft">
                    Budget stays separate from mounted/local source bytes
                  </Chip>
                </div>
              </>
            ) : null}

            {settingsView === "sources" ? (
              <>
                <div className="settings-detail-head">
                  <div>
                    <p className="eyebrow">Source hooks</p>
                    <h2 className="text-2xl font-semibold">Cloud, mounted, and device source behavior</h2>
                  </div>
                </div>
                <div className="settings-source-list">
                  {configurableSources.map((source) => (
                    <div key={source.id} className="settings-source-card">
                      <div className="settings-source-copy">
                        <p>{source.name}</p>
                        <small>{describeSourceConnection(source)}</small>
                      </div>
                      <div className="settings-source-actions">
                        <Chip color="accent" variant="soft">
                          {getPolicyPresetLabel(getEffectivePolicyForSource(source.id))}
                        </Chip>
                        <div className="flex flex-wrap gap-2">
                          {(["stream-only", "smart-cache", "low-data", "keep-offline"] as const).map((presetKey) => (
                            <Button
                              key={presetKey}
                              size="sm"
                              variant={getPolicyPresetLabel(getEffectivePolicyForSource(source.id)) === getPolicyPresetLabel(policyPresets[presetKey]) ? "secondary" : "ghost"}
                              onPress={() => updateSourcePolicy(source.id, policyPresets[presetKey])}
                            >
                              {getPolicyPresetLabel(policyPresets[presetKey])}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            {settingsView === "session" ? (
              <>
                <div className="settings-detail-head">
                  <div>
                    <p className="eyebrow">Playback surface</p>
                    <h2 className="text-2xl font-semibold">Player-first session settings</h2>
                  </div>
                </div>
                <div className="setting-row">
                  <div>
                    <p className="font-medium">Playback backdrop</p>
                    <p className="text-sm text-[var(--theme-colors-muted)]">
                      Use blurred album art when present, otherwise fall back to the theme wash.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant={backdropMode === "artwork" ? "secondary" : "ghost"}
                      onPress={() => setBackdropMode("artwork")}
                    >
                      Artwork
                    </Button>
                    <Button
                      variant={backdropMode === "theme" ? "secondary" : "ghost"}
                      onPress={() => setBackdropMode("theme")}
                    >
                      Theme
                    </Button>
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <p className="font-medium">Identity mode</p>
                    <p className="text-sm text-[var(--theme-colors-muted)]">
                      Anonymous mode remains valid until the user explicitly opts into sync.
                    </p>
                  </div>
                  <Chip color="success" variant="soft">
                    Anonymous
                  </Chip>
                </div>

                <div className="settings-preset-grid">
                  {[
                    { icon: Headphones, title: "Audio quality", body: "Adaptive first, lossless later on strong connectivity." },
                    { icon: UserRound, title: "Device sync", body: "Queue and recently played can follow the signed-in user." },
                    { icon: FolderPlus, title: "Local import helper", body: "Files and folders from this device now land in a persisted browser-managed media library." },
                    { icon: Server, title: "Source adapters", body: "HTTP, account library, public rail, peer, and Hypercore can stay modular." },
                  ].map((item) => (
                    <div key={item.title} className="settings-preset-card settings-preset-card-static">
                      <item.icon className="mb-3 text-[var(--theme-colors-accent)]" size={18} />
                      <span>{item.title}</span>
                      <small>{item.body}</small>
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            {settingsView === "jukebox" ? (
              <>
                <div className="settings-detail-head">
                  <div>
                    <p className="eyebrow">Infinite jukebox</p>
                    <h2 className="text-2xl font-semibold">Playable branch behavior</h2>
                  </div>
                  <Chip color="accent" variant="soft">
                    {Math.round(infiniteJukeboxSettings.baseBranchChance * 100)}-{Math.round(infiniteJukeboxSettings.maxBranchChance * 100)}%
                  </Chip>
                </div>

                <div className="settings-control-stack">
                  <label className="setting-slider-row">
                    <span>
                      <strong>Base jump chance</strong>
                      <small>How likely a valid branch is when loop mode starts or after a jump.</small>
                    </span>
                    <em>{Math.round(infiniteJukeboxSettings.baseBranchChance * 100)}%</em>
                    <input
                      max={1}
                      min={0}
                      step={0.01}
                      type="range"
                      value={infiniteJukeboxSettings.baseBranchChance}
                      onChange={(event) => setInfiniteJukeboxSettings({ baseBranchChance: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-slider-row">
                    <span>
                      <strong>Chance ramp</strong>
                      <small>How much the jump chance rises each eligible beat that does not jump.</small>
                    </span>
                    <em>+{Math.round(infiniteJukeboxSettings.branchChanceRamp * 100)}%</em>
                    <input
                      max={0.2}
                      min={0}
                      step={0.002}
                      type="range"
                      value={infiniteJukeboxSettings.branchChanceRamp}
                      onChange={(event) => setInfiniteJukeboxSettings({ branchChanceRamp: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-slider-row">
                    <span>
                      <strong>Maximum jump chance</strong>
                      <small>Upper bound after the ramp builds up.</small>
                    </span>
                    <em>{Math.round(infiniteJukeboxSettings.maxBranchChance * 100)}%</em>
                    <input
                      max={1}
                      min={0.05}
                      step={0.01}
                      type="range"
                      value={infiniteJukeboxSettings.maxBranchChance}
                      onChange={(event) => setInfiniteJukeboxSettings({ maxBranchChance: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-slider-row">
                    <span>
                      <strong>Minimum hop distance</strong>
                      <small>Filters tiny local skips out of both playback and the seek-bar markers.</small>
                    </span>
                    <em>{infiniteJukeboxSettings.minJumpSeconds.toFixed(0)}s</em>
                    <input
                      max={90}
                      min={0}
                      step={1}
                      type="range"
                      value={infiniteJukeboxSettings.minJumpSeconds}
                      onChange={(event) => setInfiniteJukeboxSettings({ minJumpSeconds: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-slider-row">
                    <span>
                      <strong>Timing lead</strong>
                      <small>How early the planner prepares a branch before the beat boundary.</small>
                    </span>
                    <em>{Math.round(infiniteJukeboxSettings.leadSeconds * 1000)} ms</em>
                    <input
                      max={0.2}
                      min={0.005}
                      step={0.005}
                      type="range"
                      value={infiniteJukeboxSettings.leadSeconds}
                      onChange={(event) => setInfiniteJukeboxSettings({ leadSeconds: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-slider-row">
                    <span>
                      <strong>Shown destinations</strong>
                      <small>Caps alternatives per branch point, keeping the bar readable.</small>
                    </span>
                    <em>{infiniteJukeboxSettings.maxDestinationsPerPoint}</em>
                    <input
                      max={8}
                      min={1}
                      step={1}
                      type="range"
                      value={infiniteJukeboxSettings.maxDestinationsPerPoint}
                      onChange={(event) => setInfiniteJukeboxSettings({ maxDestinationsPerPoint: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-slider-row">
                    <span>
                      <strong>Hub exclusion radius</strong>
                      <small>Removes branch pairs around over-connected beats so the graph stays sparse.</small>
                    </span>
                    <em>{infiniteJukeboxSettings.centralityExclusionRadiusBeats} beats</em>
                    <input
                      max={12}
                      min={0}
                      step={1}
                      type="range"
                      value={infiniteJukeboxSettings.centralityExclusionRadiusBeats}
                      onChange={(event) => setInfiniteJukeboxSettings({ centralityExclusionRadiusBeats: Number(event.target.value) })}
                    />
                  </label>

                  <label className="setting-toggle-row">
                    <span>
                      <strong>Force final branch</strong>
                      <small>When enabled, the final viable branch point always jumps instead of only using chance.</small>
                    </span>
                    <input
                      checked={infiniteJukeboxSettings.forceLastBranch}
                      type="checkbox"
                      onChange={(event) => setInfiniteJukeboxSettings({ forceLastBranch: event.target.checked })}
                    />
                  </label>
                </div>
              </>
            ) : null}
          </Card.Content>
        </Card>
      </div>
    </div>
  );
};
