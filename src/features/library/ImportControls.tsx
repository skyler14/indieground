import { Button, Card, Chip } from "@heroui/react";
import { FolderPlus, LoaderCircle, Music2, Upload } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLocalLibrary } from "./LocalLibraryProvider";

type FileInputWithDirectory = HTMLInputElement & {
  webkitdirectory?: boolean | string;
  directory?: boolean | string;
};

export const ImportControls = () => {
  const { clearImportSummary, importFiles, importedTracks, isImporting, lastImportError, lastImportSummary } = useLocalLibrary();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<FileInputWithDirectory | null>(null);

  useEffect(() => {
    if (!folderInputRef.current) {
      return;
    }

    folderInputRef.current.webkitdirectory = true;
    folderInputRef.current.directory = true;
  }, []);

  const onPickFiles = async (files: FileList | null, input: HTMLInputElement | null) => {
    if (!files?.length) {
      return;
    }

    await importFiles([...files]);

    if (input) {
      input.value = "";
    }
  };

  return (
    <Card className="glass-panel bg-white/0">
      <Card.Header>
        <Card.Title>Bring your own music</Card.Title>
        <Card.Description>
          Import audio files or a whole folder from this device. Tracks are stored locally in the browser and survive reloads.
        </Card.Description>
      </Card.Header>
      <Card.Content className="space-y-4">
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
