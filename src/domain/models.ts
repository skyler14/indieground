export type SourceKind =
  | "local-import"
  | "local-cache"
  | "authorized-device"
  | "user-remote"
  | "public-manifest";

export type SourceConnectionMode =
  | "browser-copy"
  | "mounted-folder"
  | "remote-manifest"
  | "remote-filesystem"
  | "device-relay";

export type ImportCacheMode = "stream-only" | "smart-cache" | "wifi-cache" | "keep-offline";
export type ImportCellularMode = "allow" | "ask" | "defer";

export interface ImportBehaviorPolicy {
  cacheMode: ImportCacheMode;
  cellularMode: ImportCellularMode;
  autoPin: boolean;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artworkUrl: string;
  streamUrl: string;
  sourceId: string;
  contentHash?: string;
  year?: number;
  tags?: string[];
  byteSizeMb?: number;
  mimeType?: string;
  fileName?: string;
  relativePath?: string;
  importedAt?: string;
  localOnly?: boolean;
}

export interface AlbumRelease {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  trackIds: string[];
}

export interface Artist {
  id: string;
  name: string;
  artworkUrl: string;
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  artworkUrl: string;
  trackIds: string[];
  sourceId: string;
  publicRail?: boolean;
}

export interface QueueItem {
  id: string;
  trackId: string;
  sourceId: string;
  pinned?: boolean;
}

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  connectionMode: SourceConnectionMode;
  location: string;
  online: boolean;
  priority: number;
}

export interface CacheEntry {
  trackId: string;
  sourceId: string;
  sizeMb: number;
  pinned: boolean;
  lastAccessedAt: string;
}

export interface PlaybackSession {
  id: string;
  trackId: string;
  queueTrackIds: string[];
  positionMs: number;
  playing: boolean;
  origin: SourceKind;
  synced: boolean;
}

export interface UserIdentity {
  id: string;
  label: string;
  anonymous: boolean;
}

export interface Device {
  id: string;
  name: string;
  type: "phone" | "desktop" | "tablet" | "browser";
  online: boolean;
  syncing: boolean;
  currentTrackId?: string;
}

export interface UnifiedTrack {
  canonicalId: string;
  track: Track;
  availability: SourceKind[];
  resolvedSource: SourceKind;
}

export type RadioEvent =
  | { type: "SET_TRACK"; trackId: string; contentHash?: string; atMs: number }
  | { type: "PLAY"; atMs: number }
  | { type: "PAUSE"; atMs: number }
  | { type: "SEEK"; atMs: number }
  | { type: "QUEUE_NEXT"; trackId: string; contentHash?: string };
