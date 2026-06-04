import { Button, Card, Chip, Input } from "@heroui/react";
import { FolderPlus, Link2, LoaderCircle, Music2, Server, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportRouteDraft } from "../../domain/models";
import { analyzeUrlImportTarget } from "../../sources/url-intake";
import { YOUTUBE_IMPORT_ENABLED } from "../../sources/youtube/feature";
import { resolveYouTubeImport } from "../../sources/youtube/youtube-adapter";
import { useLocalLibrary } from "./LocalLibraryProvider";

type FileInputWithDirectory = HTMLInputElement & {
  webkitdirectory?: boolean | string;
  directory?: boolean | string;
};

const statusTone: Record<ImportRouteDraft["status"], "accent" | "success" | "default"> = {
  imported: "success",
  registered: "accent",
  staged: "default",
};

const deriveDisplayName = (input: string) => {
  try {
    const url = new URL(input);
    const tail = url.pathname.split("/").filter(Boolean).at(-1);
    return tail || url.host;
  } catch {
    return input;
  }
};

export const ImportControls = ({ compact = false }: { compact?: boolean }) => {
  const {
    clearImportSummary,
    importDrafts,
    importFiles,
    importedTracks,
    isImporting,
    lastImportError,
    lastImportSummary,
    registeredSources,
    removeRegisteredSource,
    registerRemoteSource,
    registerResolvedSourceTracks,
    updateRegisteredSource,
  } = useLocalLibrary();
  const [urlInput, setUrlInput] = useState("");
  const [urlName, setUrlName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteName, setRemoteName] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<FileInputWithDirectory | null>(null);

  useEffect(() => {
    if (!folderInputRef.current) {
      return;
    }

    folderInputRef.current.webkitdirectory = true;
    folderInputRef.current.directory = true;
  }, []);

  const recentDrafts = useMemo(() => importDrafts.slice(0, 6), [importDrafts]);
  const editableSources = useMemo(
    () => registeredSources.filter((source) => !source.id.startsWith("remote-legacy:")),
    [registeredSources],
  );

  const onPickFiles = async (files: FileList | null, input: HTMLInputElement | null) => {
    if (!files?.length) {
      return;
    }

    await importFiles([...files]);

    if (input) {
      input.value = "";
    }
  };

  const submitUrlImport = async () => {
    const normalizedUrl = urlInput.trim();

    if (!normalizedUrl) {
      return;
    }

    const analyzedTarget = analyzeUrlImportTarget(normalizedUrl);

    if (!analyzedTarget) {
      return;
    }

    if ((analyzedTarget.kind === "youtube-playlist" || analyzedTarget.kind === "youtube-video") && YOUTUBE_IMPORT_ENABLED) {
      const resolved = await resolveYouTubeImport(analyzedTarget, urlName.trim() || undefined);
      await registerResolvedSourceTracks(resolved);
      setUrlInput("");
      setUrlName("");
      return;
    }

    await registerRemoteSource({
      connectionMode: "remote-manifest",
      kind: "public-manifest",
      location: analyzedTarget.normalizedUrl,
      name: urlName.trim() || deriveDisplayName(analyzedTarget.normalizedUrl),
    });
    setUrlInput("");
    setUrlName("");
  };

  const submitRemoteRoot = async () => {
    const normalizedUrl = remoteUrl.trim();

    if (!normalizedUrl) {
      return;
    }

    const analyzedTarget = analyzeUrlImportTarget(normalizedUrl);

    if (analyzedTarget && (analyzedTarget.kind === "youtube-playlist" || analyzedTarget.kind === "youtube-video")) {
      if (!YOUTUBE_IMPORT_ENABLED) {
        throw new Error("YouTube URL intake is disabled in this build.");
      }

      const resolved = await resolveYouTubeImport(analyzedTarget, remoteName.trim() || undefined);
      await registerResolvedSourceTracks(resolved);
      setRemoteUrl("");
      setRemoteName("");
      return;
    }

    await registerRemoteSource({
      connectionMode: "remote-filesystem",
      kind: "user-remote",
      location: normalizedUrl,
      name: remoteName.trim() || deriveDisplayName(normalizedUrl),
    });
    setRemoteUrl("");
    setRemoteName("");
  };

  return (
    <Card className={`glass-panel bg-white/0 ${compact ? "import-controls-compact" : ""}`}>
      <Card.Header>
        <div className="w-full">
          <Card.Title>{compact ? "Source intake" : "Import workbench"}</Card.Title>
          <Card.Description>
            {compact
              ? "Add local media, manifests, or source URLs without leaving cache management."
              : "Intake stays route-first: files, folders, manifest URLs, and remote roots are registered cleanly before any heavier indexing or transfer behavior is introduced."}
          </Card.Description>
        </div>
      </Card.Header>
      <Card.Content className="space-y-5">
        <div className="import-workbench-grid">
          <section className="import-pane">
            <div className="import-pane-section">
              <div className="import-pane-copy">
                <p className="import-pane-title">Local files and folders</p>
                <p className={`import-pane-body ${compact ? "import-pane-body-compact" : ""}`}>
                  Copies selected audio into browser-managed storage and keeps the relative folder path when available.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" onPress={() => fileInputRef.current?.click()}>
                  <Upload size={16} />
                  Add songs
                </Button>
                <Button variant="ghost" onPress={() => folderInputRef.current?.click()}>
                  <FolderPlus size={16} />
                  Add folder
                </Button>
                {isImporting ? (
                  <Chip color="accent" variant="soft">
                    <LoaderCircle className="animate-spin" size={12} />
                    Importing
                  </Chip>
                ) : null}
                <Chip color="success" variant="soft">
                  <Music2 size={12} />
                  {importedTracks.length} imported
                </Chip>
              </div>
            </div>

            <div className="import-pane-section">
              <div className="import-pane-copy">
                <p className="import-pane-title">URL import</p>
                <p className={`import-pane-body ${compact ? "import-pane-body-compact" : ""}`}>
                  Accepts manifest URLs like otokei.json and, when enabled, YouTube video or playlist URLs through the same intake router.
                </p>
              </div>
              <div className="import-form-grid">
                <Input
                  aria-label="Import URL"
                  placeholder="https://example.com/otokei.json or https://youtube.com/watch?v=..."
                  value={urlInput}
                  variant="secondary"
                  onChange={(event) => setUrlInput(event.target.value)}
                />
                <Input
                  aria-label="Import source name"
                  placeholder="Optional source name"
                  value={urlName}
                  variant="secondary"
                  onChange={(event) => setUrlName(event.target.value)}
                />
                <Button variant="secondary" onPress={() => void submitUrlImport()}>
                  <Link2 size={16} />
                  Import URL
                </Button>
              </div>
            </div>

            <div className="import-pane-section">
              <div className="import-pane-copy">
                <p className="import-pane-title">Remote library root</p>
                <p className={`import-pane-body ${compact ? "import-pane-body-compact" : ""}`}>
                  Registers a remote filesystem or bucket root so future indexers and caching hooks have a clean source target. YouTube URLs pasted here are auto-routed into URL import instead.
                </p>
              </div>
              <div className="import-form-grid">
                <Input
                  aria-label="Remote library root"
                  placeholder="https://storage.example.com/music/"
                  value={remoteUrl}
                  variant="secondary"
                  onChange={(event) => setRemoteUrl(event.target.value)}
                />
                <Input
                  aria-label="Remote source name"
                  placeholder="Optional source name"
                  value={remoteName}
                  variant="secondary"
                  onChange={(event) => setRemoteName(event.target.value)}
                />
                <Button variant="secondary" onPress={() => void submitRemoteRoot()}>
                  <Server size={16} />
                  Register remote root
                </Button>
              </div>
            </div>

            {lastImportError ? (
              <button
                className="w-full rounded-[20px] border border-[color:rgba(216,96,83,0.42)] bg-[rgba(216,96,83,0.12)] p-4 text-left text-sm text-[var(--theme-colors-foreground)]"
                onClick={clearImportSummary}
                type="button"
              >
                Import failed: {lastImportError}
              </button>
            ) : null}

            {lastImportSummary ? (
              <button
                className="w-full rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4 text-left text-sm text-[var(--theme-colors-muted)]"
                onClick={clearImportSummary}
                type="button"
              >
                Added {lastImportSummary.added} track{lastImportSummary.added === 1 ? "" : "s"}.
                {lastImportSummary.skipped
                  ? ` Skipped ${lastImportSummary.skipped} duplicate${lastImportSummary.skipped === 1 ? "" : "s"} by content hash.`
                  : ""}
                {lastImportSummary.ignored
                  ? ` Ignored ${lastImportSummary.ignored} file${lastImportSummary.ignored === 1 ? "" : "s"} that did not look like audio.`
                  : ""}
              </button>
            ) : null}
          </section>

          <aside className="import-intake-rail">
            <div className="import-pane-copy">
              <p className="import-pane-title">Recent intake routes</p>
              <p className="import-pane-body">Registered routes stay metadata-first until a future analyzer or crawler explicitly handles them.</p>
            </div>
            <div className="import-intake-list">
              {recentDrafts.length ? (
                recentDrafts.map((draft) => (
                  <div key={draft.id} className="import-intake-item">
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{draft.label}</p>
                        <p className="truncate text-sm text-[var(--theme-colors-muted)]">{draft.target}</p>
                      </div>
                      <Chip color={statusTone[draft.status]} size="sm" variant="soft">
                        {draft.status}
                      </Chip>
                    </div>
                    <p className="mt-2 text-sm text-[var(--theme-colors-muted)]">{draft.description}</p>
                  </div>
                ))
              ) : (
                <div className="import-intake-empty">No intake routes yet.</div>
              )}
            </div>
            <div className="import-pane-copy">
              <p className="import-pane-title">Registered source groups</p>
              <p className="import-pane-body">Rename a source to regroup it. Matching labels collapse into the same source category.</p>
            </div>
            <div className="import-intake-list">
              {editableSources.length ? (
                editableSources.map((source) => (
                  <div key={source.id} className="import-intake-item">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{source.name}</p>
                        <p className="truncate text-sm text-[var(--theme-colors-muted)]">{source.location}</p>
                      </div>
                      <Chip color="accent" size="sm" variant="soft">
                        {source.connectionMode}
                      </Chip>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => {
                          const nextName = window.prompt("Rename source group", source.name)?.trim();
                          if (nextName) {
                            void updateRegisteredSource({ sourceId: source.id, name: nextName });
                          }
                        }}
                      >
                        Rename
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => {
                          if (window.confirm(`Remove source "${source.name}" and its registered tracks?`)) {
                            void removeRegisteredSource(source.id);
                          }
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="import-intake-empty">No registered remote or video sources yet.</div>
              )}
            </div>
          </aside>
        </div>

        <input
          ref={fileInputRef}
          accept="audio/*,.flac,.opus,.m4a,.aac,.wav,.ogg,.mp3,.webm"
          className="hidden"
          multiple
          type="file"
          onChange={(event) => void onPickFiles(event.target.files, event.target)}
        />
        <input
          ref={folderInputRef}
          accept="audio/*,.flac,.opus,.m4a,.aac,.wav,.ogg,.mp3,.webm"
          className="hidden"
          multiple
          type="file"
          onChange={(event) => void onPickFiles(event.target.files, event.target)}
        />
      </Card.Content>
    </Card>
  );
};
