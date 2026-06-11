export type SourceKind =
  | "local-import"
  | "local-cache"
  | "authorized-device"
  | "user-remote"
  | "public-manifest"
  | "external-video";

export type SourceConnectionMode =
  | "browser-copy"
  | "mounted-folder"
  | "remote-manifest"
  | "remote-filesystem"
  | "device-relay"
  | "youtube";

export type ImportCacheMode = "stream-only" | "smart-cache" | "wifi-cache" | "keep-offline";
export type ImportCellularMode = "allow" | "ask" | "defer";

export interface ImportBehaviorPolicy {
  cacheMode: ImportCacheMode;
  cellularMode: ImportCellularMode;
  autoPin: boolean;
}

export type ImportRouteKind = "local-files" | "local-folder" | "manifest-url" | "remote-root" | "youtube-url";
export type ImportRouteStatus = "staged" | "registered" | "imported";
export type RepeatMode = "off" | "all" | "one" | "infinite";
export type LoopAnalysisFormat = "spotify-audio-analysis" | "indie-fast-v1";
export type ArtworkSourceKind = "generated" | "embedded" | "sidecar" | "remote-thumbnail";
export type StreamResolverKind = "youtube";
export type MetadataPrefetchStatus = "complete" | "partial" | "failed" | "unsupported";

export interface ArtworkTheme {
  accent: string;
  accentStrong: string;
  accentCool: string;
  accentCoolSoft: string;
}

export interface ExternalStreamReference {
  provider: StreamResolverKind;
  id: string;
  url: string;
  playlistId?: string;
}

export interface ImportRouteDraft {
  id: string;
  kind: ImportRouteKind;
  label: string;
  target: string;
  description: string;
  status: ImportRouteStatus;
  createdAt: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artworkUrl: string;
  artworkThumbUrl?: string;
  artworkMimeType?: string;
  artworkSource?: ArtworkSourceKind;
  streamUrl: string;
  sourceId: string;
  contentHash?: string;
  year?: number;
  albumArtist?: string;
  genres?: string[];
  composer?: string;
  trackNumber?: number;
  discNumber?: number;
  bpm?: number;
  bitrateKbps?: number;
  sampleRateHz?: number;
  metadataPrefetchVersion?: number;
  metadataPrefetchStatus?: MetadataPrefetchStatus;
  metadataPrefetchedAt?: string;
  tags?: string[];
  byteSizeMb?: number;
  mimeType?: string;
  fileName?: string;
  relativePath?: string;
  importedAt?: string;
  localOnly?: boolean;
  analysisUrl?: string;
  analysisFormat?: LoopAnalysisFormat;
  artworkTheme?: ArtworkTheme;
  streamResolver?: StreamResolverKind;
  externalStream?: ExternalStreamReference;
}

export interface LoopBranch {
  destinationBeatIndex: number;
  destinationStartSeconds: number;
  distance: number;
  score: number;
  sourceBeatIndex: number;
  sourceStartSeconds: number;
}

export interface LoopBeat {
  index: number;
  startSeconds: number;
  durationSeconds: number;
  branches: LoopBranch[];
  branchIndices: number[];
}

export interface TrackLoopAnalysis {
  format: LoopAnalysisFormat;
  trackKey: string;
  generatedAt: string;
  durationSeconds: number;
  beatCount: number;
  branchCount: number;
  lastBranchPoint: number;
  beats: LoopBeat[];
}

export interface InfiniteJukeboxSettings {
  baseBranchChance: number;
  branchChanceRamp: number;
  maxBranchChance: number;
  leadSeconds: number;
  minJumpSeconds: number;
  maxDestinationsPerPoint: number;
  centralityExclusionRadiusBeats: number;
  forceLastBranch: boolean;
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
  createdAt?: string;
  updatedAt?: string;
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
  groupLabel?: string;
  kind: SourceKind;
  connectionMode: SourceConnectionMode;
  location: string;
  streamBaseUrl?: string;
  streamBaseUrls?: string[];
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
