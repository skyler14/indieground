import { Button, Chip, Input } from "@heroui/react";
import { ChevronDown, FolderPlus, Link2, LoaderCircle, Music2, Server, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { resolveManifestImport } from "../../sources/manifest/manifest-adapter";
import { analyzeUrlImportTarget } from "../../sources/url-intake";
import { YOUTUBE_IMPORT_ENABLED } from "../../sources/youtube/feature";
import { resolveYouTubeImport } from "../../sources/youtube/youtube-adapter";
import { useLocalLibrary } from "./LocalLibraryProvider";

type FileInputWithDirectory = HTMLInputElement & {
  webkitdirectory?: boolean | string;
  directory?: boolean | string;
};

type IntakeMode = "local-files" | "local-folder" | "manifest-url" | "remote-root";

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
    importFiles,
    importedTracks,
    isImporting,
    lastImportError,
    lastImportSummary,
    registeredSources,
    unifiedTracks,
    removeRegisteredSource,
    registerRemoteSource,
    registerResolvedSourceTracks,
    updateRegisteredSource,
  } = useLocalLibrary();
  const [intakeOpen, setIntakeOpen] = useState(!compact);
  const [intakeMode, setIntakeMode] = useState<IntakeMode>("local-files");
  const [urlInput, setUrlInput] = useState("");
  const [urlName, setUrlName] = useState("");
  const [urlStreamRoot, setUrlStreamRoot] = useState("");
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

  const editableSources = useMemo(
    () =>
      registeredSources
        .filter((source) => !source.id.startsWith("remote-legacy:"))
        .sort((left, right) => right.priority - left.priority),
    [registeredSources],
  );
  const registeredTrackCount = useMemo(() => {
    const sourceIds = new Set(registeredSources.map((source) => source.id));
    return unifiedTracks.reduce((count, entry) => count + (sourceIds.has(entry.track.sourceId) ? 1 : 0), 0);
  }, [registeredSources, unifiedTracks]);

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

    if (analyzedTarget.kind !== "manifest-url") {
      throw new Error("YouTube URL intake is disabled in this build.");
    }

    const resolved = await resolveManifestImport(
      analyzedTarget,
      urlName.trim() || deriveDisplayName(analyzedTarget.normalizedUrl),
      urlStreamRoot.trim() || undefined,
    );
    await registerResolvedSourceTracks(resolved);
    setUrlInput("");
    setUrlName("");
    setUrlStreamRoot("");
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

  const submitSelectedIntake = async () => {
    switch (intakeMode) {
      case "local-files":
        fileInputRef.current?.click();
        return;
      case "local-folder":
        folderInputRef.current?.click();
        return;
      case "manifest-url":
        await submitUrlImport();
        return;
      case "remote-root":
        await submitRemoteRoot();
        return;
    }
  };

  return (
    <section className={`import-surface ${compact ? "import-controls-compact" : ""}`}>
      {compact ? (
        <button
          aria-expanded={intakeOpen}
          className="import-surface-header import-surface-disclosure"
          type="button"
          onClick={() => setIntakeOpen((current) => !current)}
        >
          <div className="import-controls-head w-full">
            <div>
              <div className="import-surface-title-row">
                <h3 className="import-surface-title">Import Music</h3>
                <ChevronDown className={`import-surface-chevron ${intakeOpen ? "rotate-180" : ""}`} size={18} />
              </div>
              <p className="import-surface-description">Add media or register sources without leaving cache management.</p>
            </div>
          </div>
        </button>
      ) : (
        <div className="import-surface-header">
          <div>
            <h3 className="import-surface-title">Import workbench</h3>
            <p className="import-surface-description">
              Intake stays route-first: files, folders, manifest URLs, and remote roots are registered cleanly before any heavier indexing or transfer behavior is introduced.
            </p>
          </div>
        </div>
      )}
      <div className="import-surface-body space-y-5">
        {intakeOpen ? (
        <div className="import-workbench-grid">
          <section className="import-pane">
            <div className="import-pane-section import-pane-section-compact">
              <div className="import-pane-copy">
                <p className="import-pane-title">New source or media</p>
                <p className={`import-pane-body ${compact ? "import-pane-body-compact" : ""}`}>
                  Local songs, folders, manifest URLs, and library roots all come through one intake path.
                </p>
              </div>
              <div className="import-compact-grid">
                <label className="import-mode-field">
                  <span className="import-mode-label">Type</span>
                  <select className="import-mode-select" value={intakeMode} onChange={(event) => setIntakeMode(event.target.value as IntakeMode)}>
                    <option value="local-files">Local songs</option>
                    <option value="local-folder">Local folder</option>
                    <option value="manifest-url">Manifest URL</option>
                    <option value="remote-root">Library root</option>
                  </select>
                </label>

                {intakeMode === "manifest-url" ? (
                  <>
                    <Input
                      aria-label="Manifest URL"
                      placeholder="https://example.com/otokei.json or https://youtube.com/watch?v=..."
                      value={urlInput}
                      variant="secondary"
                      onChange={(event) => setUrlInput(event.target.value)}
                    />
                    <Input
                      aria-label="Source group label"
                      placeholder="Optional group label"
                      value={urlName}
                      variant="secondary"
                      onChange={(event) => setUrlName(event.target.value)}
                    />
                    <Input
                      aria-label="Stream root URL"
                      placeholder="Optional stream root, e.g. https://151.80.40.155/tlmc/"
                      value={urlStreamRoot}
                      variant="secondary"
                      onChange={(event) => setUrlStreamRoot(event.target.value)}
                    />
                  </>
                ) : null}

                {intakeMode === "remote-root" ? (
                  <>
                    <Input
                      aria-label="Remote library root"
                      placeholder="https://storage.example.com/music/"
                      value={remoteUrl}
                      variant="secondary"
                      onChange={(event) => setRemoteUrl(event.target.value)}
                    />
                    <Input
                      aria-label="Source group label"
                      placeholder="Optional group label"
                      value={remoteName}
                      variant="secondary"
                      onChange={(event) => setRemoteName(event.target.value)}
                    />
                  </>
                ) : null}

                <div className="import-compact-actions">
                  <Button variant="secondary" onPress={() => void submitSelectedIntake()}>
                    {intakeMode === "local-files" ? <Upload size={16} /> : null}
                    {intakeMode === "local-folder" ? <FolderPlus size={16} /> : null}
                    {intakeMode === "manifest-url" ? <Link2 size={16} /> : null}
                    {intakeMode === "remote-root" ? <Server size={16} /> : null}
                    {intakeMode === "local-files"
                      ? "Add songs"
                      : intakeMode === "local-folder"
                        ? "Add folder"
                        : intakeMode === "manifest-url"
                          ? "Import URL"
                          : "Register root"}
                  </Button>
                  {isImporting ? (
                    <Chip color="accent" variant="soft">
                      <LoaderCircle className="animate-spin" size={12} />
                      Importing
                    </Chip>
                  ) : null}
                  <Chip color="success" variant="soft">
                    <Music2 size={12} />
                    {registeredTrackCount + importedTracks.length} indexed
                  </Chip>
                </div>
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
              <p className="import-pane-title">Recently changed source groups</p>
              <p className="import-pane-body">Rename a group to merge it with another source category. YouTube defaults to a shared YouTube group unless labeled otherwise.</p>
            </div>
            <div className="import-intake-list">
              {editableSources.length ? (
                editableSources.map((source) => (
                  <div key={source.id} className="import-intake-item">
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{source.groupLabel || source.name}</p>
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
                          const nextName = window.prompt("Rename source group", source.groupLabel || source.name)?.trim();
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
                <div className="import-intake-empty">No recently changed remote or video source groups yet.</div>
              )}
            </div>
          </aside>
        </div>
        ) : null}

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
      </div>
    </section>
  );
};
