# Lessons

## Commit objectives so far

### `8a2f7cc` `Initial commit`
- Establish the React/Vite/TanStack/HeroUI app shell, theme system, and baseline domain model.
- Seed the product around a browser-first player instead of a thin marketing shell.

### `42113a7` `Stabilize playback across SPA route changes`
- Treat playback as a shared application service instead of page-local UI state.
- Keep browser playback, route changes, and media-session state decoupled enough that a future native wrapper can replace the transport edge without replacing the app shell.

### `3cca6f0` `Add source import policies and settings surfaces`
- Separate source policy from source data.
- Push import/cache behavior toward a real user-controlled system instead of hardcoded download assumptions.

## Current code map

This summary came from a `thepipe` code-relations map over `./src`.

### App composition
- `src/app/App.tsx`: composes theme, query, router, local library, source preferences, and playback providers.
- `src/app/router.tsx`: route shell only; page logic lives in `src/app/screens.tsx`.
- `src/app/register-service-worker.ts`: production-only service worker registration; development now explicitly clears stale Indieground caches/workers.

### Domain layer
- `src/domain/models.ts`: central contract file. This is the correct place for new cross-layer concepts such as repeat modes, loop analysis, source connection modes, and import policies.
- `src/domain/library.ts`: unified-library merge logic. This is the main “content hash or track id -> logical track” resolution boundary.
- `src/domain/mock-data.ts`: demo sources/tracks/playlists plus the current sample stream URLs.

### Library and import stack
- `src/features/library/local-library.ts`: browser storage facade. IndexedDB track/blob persistence, import draft storage, remote source registration.
- `src/features/library/local-library-db.ts`: explicit database shape. This is the right seam for future OPFS/Tauri/native-backed storage swaps.
- `src/features/library/LocalLibraryProvider.tsx`: metadata-first state projection for the app. Important lesson: this must stay blob-light.
- `src/features/library/SourcePreferencesProvider.tsx`: import/cache policy state, kept independent from transport and playback.
- `src/features/library/HierarchyTrackTable.tsx`: reusable nested table surface for source/folder/track browsing.
- `src/features/library/ImportControls.tsx`: route-first importer surface for local files/folders, manifest URLs, and remote roots.

### Playback stack
- `src/features/playback/PlaybackProvider.tsx`: playback state machine, queue, repeat/shuffle, persistence, media session sync, and now infinite-loop readiness.
- `src/features/playback/playback-engine.ts`: shared audio element lifetime and resolved object URL cleanup.
- `src/features/playback/system-media-session.ts`: browser OS-integration boundary. Keep this swappable for Tauri/native now-playing later.
- `src/features/playback/components/MiniPlayer.tsx` and `PlayerSheet.tsx`: playback surfaces only, not playback ownership.

### Infinite jukebox stack
- `src/features/playback/infinite-jukebox/audio-analysis-utils.ts`: decode/downmix utility.
- `src/features/playback/infinite-jukebox/synthetic-analysis.ts`: fast fallback structural analysis from raw audio samples.
- `src/features/playback/infinite-jukebox/graph-builder.ts`: beat-graph generation derived from the Infinite Jukebox methodology.
- `src/features/playback/infinite-jukebox/analysis-worker.ts`: worker boundary for heavy analysis work.
- `src/features/playback/infinite-jukebox/analysis-store.ts`: memory + IndexedDB caching, precomputed-analysis hook, negative cache for failures.
- `src/features/playback/infinite-jukebox/runner.ts`: tiny runtime planner for branch decisions during playback.

## Infinite jukebox usage scenarios

### 1. Imported/local bytes already resident
- Best current browser/PWA case.
- User imported a file or folder earlier, or the bytes already live in same-origin cache/storage.
- Analysis can start immediately with no network fetch.
- This is the only current scenario that reliably delivers “tap infinite and get something plausible soon” without more backend help.

### 2. Remote stream with current browser fetch path
- Current implementation tries to fetch track bytes directly for analysis.
- This only works if the remote origin allows CORS.
- Plain `<audio>` playback can still work when CORS is absent, so infinite analysis and playback can diverge badly.
- This means “remote stream plays, but infinite mode cannot analyze it” is not an edge case; it is a likely normal case.

### 3. Remote stream with proxy/server assistance
- If backend or same-origin proxy fetches bytes, the cold path becomes:
  - network fetch
  - decode/downmix
  - synthetic analysis
  - graph build
- This is viable, but the network + decode phases dominate.

### 4. Source-supplied precomputed structure
- Best intended future path for Hetzner/manifests/managed sources.
- Source supplies Spotify-like structural analysis or final beat plan.
- Client can skip full audio decode and mostly just build or hydrate the graph/planner.
- This is the only path that makes “remote but instant-feeling infinite mode” easy.

### 5. Cached revisit
- Once loop analysis exists for a track, repeat re-entry is effectively free.
- This strongly argues for keying analysis by `contentHash` and keeping it persistent.

## Realtime benchmark findings

### Method
- Scratch artifacts:
  - `scratch/infinite-jukebox-benchmark.html`
  - `scratch/infinite-jukebox-benchmark.ts`
  - `scratch/infinite-jukebox-benchmark-runner.ts`
- Local-only sample asset:
  - `scratch/assets/SoundHelix-Song-1.mp3`
- Source of record for timings:
  - `scratch/infinite-jukebox-benchmark-runner.ts`
- Why the shell runner mattered:
  - headless browser automation was flaky on this machine
  - the shell runner gave deterministic, repeatable timing via `tsx` + `ffmpeg`
  - the browser page still exists for manual verification and UX smoke checks

### Measured runs

Two runs over the same 372.7 second MP3 produced these ranges:

- Imported/local resident path:
  - total ready time: `555 ms` to `992 ms`
  - decode: `491 ms` to `927 ms`
  - synthetic analysis: `38 ms` to `39 ms`
  - graph build: `25 ms` to `27 ms`

- Remote fetch-on-demand path:
  - total ready time: `2553 ms` to `2858 ms`
  - fetch alone: `2037 ms` to `2324 ms`
  - decode: `452 ms` to `467 ms`
  - synthetic analysis: `37 ms` to `38 ms`
  - graph build: `25 ms` to `30 ms`

- Precomputed structure path:
  - graph build only: `26 ms` to `28 ms`

- Cached plan revisit:
  - planner warm-up: `0.03 ms` to `0.14 ms`

### What these numbers mean

- The graph algorithm is not the problem.
- The synthetic structural analysis is also not the problem.
- The real cold-path cost is:
  - remote fetch first
  - full decode second
- Once bytes are local, useful loop readiness is comfortably under 1 second on this machine.
- Once structure is already cached, the runtime cost is effectively zero.

### Most important blocker discovered

The sample remote host used by current mock tracks does **not** advertise `Access-Control-Allow-Origin`.

That means:
- browser `<audio>` playback can still work
- browser `fetch()` for infinite analysis can fail
- current remote infinite mode is therefore not broadly viable without:
  - same-origin/media proxying, or
  - source-supplied analysis, or
  - imported/local bytes

This is a product and architecture lesson, not just an implementation detail.

## Practical product conclusions

### Good current UX
- Imported/local file:
  - allow infinite mode immediately
  - show brief “analyzing…” state
  - cache result by content hash

- Managed remote source with precomputed structure:
  - allow infinite mode immediately
  - hydrate graph fast
  - feel near-instant

### Risky current UX
- Arbitrary remote HTTP stream with no known CORS and no supplied structure:
  - do not promise infinite mode as if it will just work
  - either:
    - disable it with a reason,
    - route through a proxy,
    - or stage it as “prepare loop mode”

### Best future architecture
- `contentHash -> TrackLoopAnalysis` persistent cache
- remote sources optionally provide:
  - raw audio bytes
  - Spotify-like structural JSON
  - final beat-plan JSON
- playback layer only consumes `TrackLoopAnalysis`
- source adapters decide how to obtain it

## Lessons from peculiar prior work

### 1. Do not eagerly hydrate media bytes into React state
- The imported library should load metadata first.
- Blob resolution belongs to playback-time or explicit analysis-time only.
- This fixed earlier slow cache-page behavior and remains a core rule.

### 2. Dev service workers are dangerous on a Vite app with route work
- Stale dev service workers created misleading direct-URL route crashes.
- Dev startup must unregister old workers and clear caches before mount.

### 3. Storage/backend seams are worth keeping clean now
- `local-library-db.ts` is a good move because it isolates IndexedDB layout from UI/provider logic.
- The same principle should continue for:
  - OPFS
  - Tauri filesystem
  - server-managed manifests
  - loop-analysis persistence

### 4. UI surfaces should not own domain logic
- `PlayerSheet`, `MiniPlayer`, `HierarchyTrackTable`, and settings surfaces should stay thin.
- The durable logic belongs in providers or small pure modules.

### 5. Negative caching matters
- When analysis is impossible or fails, cache that failure for the session.
- Otherwise expensive fallback paths can retry repeatedly and feel like instability.

### 6. Scratch space should stay local-only
- `scratch/` is now gitignored.
- This is the right place for:
  - local sample media
  - benchmark harnesses
  - experimental scripts
  - raw result dumps
- It stays accessible to tooling without polluting the repo history.

## Next actions suggested by these lessons

1. Add an explicit infinite-loop capability check per track/source:
   - `ready`
   - `needs analysis`
   - `needs proxy/precomputed structure`
   - `unavailable`

2. Extend source adapters so Hetzner/manifest routes can supply structural analysis directly.

3. Persist `TrackLoopAnalysis` by `contentHash` for all successful analyses and expose its status in UI.

4. Treat arbitrary remote URLs without CORS as playback-only unless routed through a same-origin fetcher.

5. Keep using `thepipe` plus commit names when updating this file:
   - commits give the product objective
   - code-relations map gives the actual structural truth
