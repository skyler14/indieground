import { Button, Card, Chip, Input } from "@heroui/react";
import {
  CloudDownload,
  FolderPlus,
  HardDriveDownload,
  Headphones,
  Play,
  Radio,
  Search,
  Server,
  ShieldCheck,
  UserRound,
  Wifi,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { sourceKindLabel } from "../domain/library";
import { playlists } from "../domain/mock-data";
import type { UnifiedTrack } from "../domain/models";
import { HierarchyTrackTable } from "../features/library/HierarchyTrackTable";
import { ImportControls } from "../features/library/ImportControls";
import { useLocalLibrary } from "../features/library/LocalLibraryProvider";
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

const formatMegabytes = (megabytes: number) => {
  if (megabytes >= 1024) {
    return `${(megabytes / 1024).toFixed(1)} GB`;
  }

  return `${megabytes.toFixed(1)} MB`;
};

const formatUnitValue = (valueMb: number, unit: StorageUnit) => {
  const scaled = valueMb / UNIT_SCALE[unit];

  if (Number.isInteger(scaled)) {
    return String(scaled);
  }

  return scaled.toFixed(unit === "KB" ? 0 : 2).replace(/\.?0+$/, "");
};

const TrackList = ({ items }: { items: UnifiedTrack[] }) => {
  const { currentTrack, pinnedTrackIds, playTrack, queue, togglePinned } = usePlayback();

  return (
    <div className="track-list">
      {items.map((entry) => (
        <div
          key={entry.canonicalId}
          className={`track-row ${currentTrack.contentHash === entry.track.contentHash ? "track-row-active" : ""}`}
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
          <div className="flex min-w-0 items-center gap-4">
            <img alt={entry.track.album} className="h-14 w-14 rounded-[18px] object-cover" src={entry.track.artworkUrl} />
            <div className="min-w-0 text-left">
              <p className="truncate text-sm font-semibold">{entry.track.title}</p>
              <p className="truncate text-sm text-[var(--theme-colors-muted)]">
                {entry.track.artist} · {entry.track.album}
              </p>
              {entry.track.relativePath ? (
                <p className="truncate text-xs text-[var(--theme-colors-muted)]">{entry.track.relativePath}</p>
              ) : null}
            </div>
          </div>

          <div className="hidden flex-wrap justify-end gap-2 lg:flex">
            {entry.availability.map((availability) => {
              const label = sourceKindLabel[availability];
              return (
                <Chip key={availability} color={availabilityTone[label]} size="sm" variant="soft">
                  {label}
                </Chip>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-[var(--theme-colors-muted)] sm:inline">
              {formatDuration(entry.track.duration)}
            </span>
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
  );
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
        <ImportControls />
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
  const { importedTracks, unifiedTracks } = useLocalLibrary();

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

      <ImportControls />
      <TrackList items={unifiedTracks} />
    </div>
  );
};

export const SearchPage = () => {
  const [value, setValue] = useState("");
  const { unifiedTracks } = useLocalLibrary();
  const filtered = useMemo(() => {
    if (!value.trim()) {
      return unifiedTracks;
    }

    const query = value.toLowerCase();
    return unifiedTracks.filter((entry) =>
      [entry.track.title, entry.track.artist, entry.track.album, entry.track.relativePath ?? ""].some((field) =>
        field.toLowerCase().includes(query),
      ),
    );
  }, [unifiedTracks, value]);

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Search</p>
          <h1 className="page-title">Fast local filtering across imported tracks and the rest of the unified library.</h1>
        </div>
      </section>

      <div className="glass-panel">
        <div className="mb-5 flex items-center gap-3">
          <Search className="text-[var(--theme-colors-muted)]" size={18} />
          <Input
            aria-label="Search current source"
            className="w-full"
            placeholder="Search the unified library"
            value={value}
            variant="secondary"
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
        <TrackList items={filtered} />
      </div>
    </div>
  );
};

export const DownloadsPage = () => {
  const { importedStorageMb, importedTracks, unifiedTracks } = useLocalLibrary();
  const { cacheBudgetMb, pinnedTrackIds, setCacheBudgetMb } = usePlayback();

  const cachedPlaybackMb = 0;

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
        <Card className="glass-panel bg-white/0">
          <Card.Header>
            <Card.Title>Imported media</Card.Title>
            <Card.Description>Browse imported media in a nested source-first library view. Child rows are grouped lazily as branches open.</Card.Description>
          </Card.Header>
          <Card.Content className="space-y-3">
            <HierarchyTrackTable items={unifiedTracks} />
          </Card.Content>
        </Card>
      </div>
    </div>
  );
};

export const SettingsPage = () => {
  const { backdropMode, cacheBudgetMb, setBackdropMode } = usePlayback();

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <p className="eyebrow">Settings</p>
          <h1 className="page-title">Player-first controls for bandwidth, sync posture, and the art-driven playback surface.</h1>
        </div>
      </section>

      <div className="workspace-grid">
        <Card className="glass-panel bg-white/0">
          <Card.Header>
            <Card.Title>Playback defaults</Card.Title>
            <Card.Description>Visual and network rules stay explicit so the player is honest about capability.</Card.Description>
          </Card.Header>
          <Card.Content className="space-y-4">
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
                <p className="font-medium">Cache budget</p>
                <p className="text-sm text-[var(--theme-colors-muted)]">
                  Current target budget: {cacheBudgetMb >= 1024 ? `${cacheBudgetMb / 1024} GB` : `${cacheBudgetMb} MB`}
                </p>
              </div>
              <Chip color="accent" variant="soft">
                App-managed
              </Chip>
            </div>

            <div className="setting-row">
              <div>
                <p className="font-medium">Identity mode</p>
                <p className="text-sm text-[var(--theme-colors-muted)]">Anonymous mode remains valid until the user explicitly opts into sync.</p>
              </div>
              <Chip color="success" variant="soft">
                Anonymous
              </Chip>
            </div>
          </Card.Content>
        </Card>

        <Card className="glass-panel bg-white/0">
          <Card.Header>
            <Card.Title>v0.1 toggles</Card.Title>
            <Card.Description>These are modeled in the shell now and can be wired to persisted settings next.</Card.Description>
          </Card.Header>
          <Card.Content className="grid gap-3">
            {[
              { icon: Headphones, title: "Audio quality", body: "Adaptive first, lossless later on strong connectivity." },
              { icon: UserRound, title: "Device sync", body: "Queue and recently played can follow the signed-in user." },
              { icon: FolderPlus, title: "Local import helper", body: "Files and folders from this device now land in a persisted browser-managed media library." },
              { icon: Server, title: "Source adapters", body: "HTTP, account library, public rail, peer, and Hypercore can stay modular." },
            ].map((item) => (
              <div key={item.title} className="rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
                <item.icon className="mb-3 text-[var(--theme-colors-accent)]" size={18} />
                <p className="font-medium">{item.title}</p>
                <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">{item.body}</p>
              </div>
            ))}
          </Card.Content>
        </Card>
      </div>
    </div>
  );
};
