import type {
  AlbumRelease,
  Artist,
  CacheEntry,
  Device,
  PlaybackSession,
  Playlist,
  Source,
  Track,
  UnifiedTrack,
  UserIdentity,
} from "./models";
import { createArtworkBundle } from "./artwork";
import { mergeUnifiedLibrary } from "./library";

const libraryArtwork = createArtworkBundle("Glass Atlas", "#f2c063", "#d97137");
const nightRailArtwork = createArtworkBundle("Night Rail", "#2a755f", "#19544f");
const cedarSignalArtwork = createArtworkBundle("Cedar Signal", "#e9a154", "#2f6d74");
const staticBloomArtwork = createArtworkBundle("Static Bloom", "#cf6a5b", "#8b4f7b");
const publicCanopyArtwork = createArtworkBundle("Public Canopy", "#82c899", "#2a755f");
const cacheSignalArtwork = createArtworkBundle("Cache Signal", "#f0cfa1", "#725947");

export const sources: Source[] = [
  {
    id: "cache",
    name: "This Device Cache",
    groupLabel: "Example",
    kind: "local-cache",
    connectionMode: "browser-copy",
    location: "PWA storage",
    online: true,
    priority: 1,
  },
  {
    id: "laptop",
    name: "Bedroom MacBook",
    groupLabel: "Example",
    kind: "authorized-device",
    connectionMode: "device-relay",
    location: "LAN relay",
    online: true,
    priority: 2,
  },
  {
    id: "hetzner",
    name: "Skyler Archive",
    groupLabel: "Example",
    kind: "user-remote",
    connectionMode: "remote-filesystem",
    location: "Hetzner object store",
    online: true,
    priority: 3,
  },
  {
    id: "public",
    name: "Public Rail",
    groupLabel: "Example",
    kind: "public-manifest",
    connectionMode: "remote-manifest",
    location: "rail.indieground.local",
    online: true,
    priority: 4,
  },
];

export const tracks: Track[] = [
  {
    id: "glass-atlas-01",
    title: "Smoke on the Switchyard",
    artist: "Glass Atlas",
    album: "Night Freight",
    duration: 218,
    artworkUrl: libraryArtwork.artworkUrl,
    artworkThumbUrl: libraryArtwork.artworkThumbUrl,
    artworkMimeType: libraryArtwork.artworkMimeType,
    artworkSource: libraryArtwork.artworkSource,
    artworkTheme: libraryArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
    sourceId: "cache",
    contentHash: "sha256:atlas-001",
    year: 2025,
    tags: ["cached", "favorite", "rail"],
    byteSizeMb: 8.6,
  },
  {
    id: "glass-atlas-01-remote",
    title: "Smoke on the Switchyard",
    artist: "Glass Atlas",
    album: "Night Freight",
    duration: 218,
    artworkUrl: libraryArtwork.artworkUrl,
    artworkThumbUrl: libraryArtwork.artworkThumbUrl,
    artworkMimeType: libraryArtwork.artworkMimeType,
    artworkSource: libraryArtwork.artworkSource,
    artworkTheme: libraryArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
    sourceId: "hetzner",
    contentHash: "sha256:atlas-001",
    year: 2025,
    tags: ["mirrored"],
    byteSizeMb: 8.6,
  },
  {
    id: "night-rail-02",
    title: "Brake Dust / Sunrise",
    artist: "Night Rail",
    album: "Late Platform Tape",
    duration: 247,
    artworkUrl: nightRailArtwork.artworkUrl,
    artworkThumbUrl: nightRailArtwork.artworkThumbUrl,
    artworkMimeType: nightRailArtwork.artworkMimeType,
    artworkSource: nightRailArtwork.artworkSource,
    artworkTheme: nightRailArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3",
    sourceId: "laptop",
    contentHash: "sha256:rail-002",
    year: 2024,
    tags: ["device", "radio-ready"],
    byteSizeMb: 9.1,
  },
  {
    id: "cedar-signal-03",
    title: "Signal Through Cedar Fog",
    artist: "Cedar Signal",
    album: "Kilometer Bloom",
    duration: 196,
    artworkUrl: cedarSignalArtwork.artworkUrl,
    artworkThumbUrl: cedarSignalArtwork.artworkThumbUrl,
    artworkMimeType: cedarSignalArtwork.artworkMimeType,
    artworkSource: cedarSignalArtwork.artworkSource,
    artworkTheme: cedarSignalArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3",
    sourceId: "hetzner",
    contentHash: "sha256:cedar-003",
    year: 2026,
    tags: ["new", "remote"],
    byteSizeMb: 7.4,
  },
  {
    id: "static-bloom-04",
    title: "Needlelight",
    artist: "Static Bloom",
    album: "Magenta Receiver",
    duration: 231,
    artworkUrl: staticBloomArtwork.artworkUrl,
    artworkThumbUrl: staticBloomArtwork.artworkThumbUrl,
    artworkMimeType: staticBloomArtwork.artworkMimeType,
    artworkSource: staticBloomArtwork.artworkSource,
    artworkTheme: staticBloomArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3",
    sourceId: "public",
    contentHash: "sha256:bloom-004",
    year: 2023,
    tags: ["public", "discover"],
    byteSizeMb: 8.2,
  },
  {
    id: "public-canopy-05",
    title: "Courtyard Dialtone",
    artist: "Public Canopy",
    album: "Open Courtyard Sessions",
    duration: 205,
    artworkUrl: publicCanopyArtwork.artworkUrl,
    artworkThumbUrl: publicCanopyArtwork.artworkThumbUrl,
    artworkMimeType: publicCanopyArtwork.artworkMimeType,
    artworkSource: publicCanopyArtwork.artworkSource,
    artworkTheme: publicCanopyArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3",
    sourceId: "public",
    contentHash: "sha256:canopy-005",
    year: 2026,
    tags: ["public"],
    byteSizeMb: 7.8,
  },
  {
    id: "cache-signal-06",
    title: "Pinned for Departure",
    artist: "Cache Signal",
    album: "Offline Windows",
    duration: 189,
    artworkUrl: cacheSignalArtwork.artworkUrl,
    artworkThumbUrl: cacheSignalArtwork.artworkThumbUrl,
    artworkMimeType: cacheSignalArtwork.artworkMimeType,
    artworkSource: cacheSignalArtwork.artworkSource,
    artworkTheme: cacheSignalArtwork.artworkTheme,
    streamUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3",
    sourceId: "cache",
    contentHash: "sha256:cache-006",
    year: 2026,
    tags: ["cached", "pinned"],
    byteSizeMb: 7.1,
  },
];

export const playlists: Playlist[] = [
  {
    id: "playlist-public-focus",
    title: "Public Rail: Soft Voltage",
    description: "An always-on discovery rail built from public manifests.",
    artworkUrl: staticBloomArtwork.artworkUrl,
    trackIds: ["static-bloom-04", "public-canopy-05"],
    sourceId: "public",
    publicRail: true,
  },
  {
    id: "playlist-library-blend",
    title: "My Library Blend",
    description: "Unified cache, devices, and remote storage in one play queue.",
    artworkUrl: libraryArtwork.artworkUrl,
    trackIds: ["glass-atlas-01", "night-rail-02", "cedar-signal-03", "cache-signal-06"],
    sourceId: "hetzner",
  },
];

export const albums: AlbumRelease[] = [
  {
    id: "night-freight",
    title: "Night Freight",
    artist: "Glass Atlas",
    artworkUrl: libraryArtwork.artworkUrl,
    trackIds: ["glass-atlas-01"],
  },
  {
    id: "late-platform-tape",
    title: "Late Platform Tape",
    artist: "Night Rail",
    artworkUrl: nightRailArtwork.artworkUrl,
    trackIds: ["night-rail-02"],
  },
  {
    id: "kilometer-bloom",
    title: "Kilometer Bloom",
    artist: "Cedar Signal",
    artworkUrl: cedarSignalArtwork.artworkUrl,
    trackIds: ["cedar-signal-03"],
  },
];

export const artists: Artist[] = [
  { id: "glass-atlas", name: "Glass Atlas", artworkUrl: libraryArtwork.artworkUrl },
  { id: "night-rail", name: "Night Rail", artworkUrl: nightRailArtwork.artworkUrl },
  { id: "cedar-signal", name: "Cedar Signal", artworkUrl: cedarSignalArtwork.artworkUrl },
];

export const devices: Device[] = [
  {
    id: "device-browser",
    name: "This Browser",
    type: "browser",
    online: true,
    syncing: true,
    currentTrackId: "glass-atlas-01",
  },
  {
    id: "device-iphone",
    name: "iPhone PWA",
    type: "phone",
    online: true,
    syncing: true,
    currentTrackId: "night-rail-02",
  },
  {
    id: "device-desktop",
    name: "Studio Desktop",
    type: "desktop",
    online: false,
    syncing: false,
  },
];

export const cacheEntries: CacheEntry[] = [
  {
    trackId: "glass-atlas-01",
    sourceId: "cache",
    sizeMb: 8.6,
    pinned: false,
    lastAccessedAt: "2026-04-16T17:42:00.000Z",
  },
  {
    trackId: "cache-signal-06",
    sourceId: "cache",
    sizeMb: 7.1,
    pinned: true,
    lastAccessedAt: "2026-04-16T16:04:00.000Z",
  },
];

export const identity: UserIdentity = {
  id: "anon-browser-user",
  label: "Anonymous browser session",
  anonymous: true,
};

export const playbackSession: PlaybackSession = {
  id: "session-001",
  trackId: "glass-atlas-01",
  queueTrackIds: ["glass-atlas-01", "night-rail-02", "cedar-signal-03", "cache-signal-06"],
  positionMs: 42000,
  playing: true,
  origin: "local-cache",
  synced: false,
};

export const unifiedLibrary: UnifiedTrack[] = mergeUnifiedLibrary(tracks, sources);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const mockApi = {
  async getUnifiedLibrary() {
    await sleep(120);
    return unifiedLibrary;
  },
  async getPlaylists() {
    await sleep(80);
    return playlists;
  },
  async getSources() {
    await sleep(90);
    return sources;
  },
  async getDevices() {
    await sleep(70);
    return devices;
  },
  async getCacheEntries() {
    await sleep(110);
    return cacheEntries;
  },
};
