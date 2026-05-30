import type { SourceKind, Track } from "../domain/models";

export interface SourceAdapter {
  id: string;
  kind: SourceKind;
  resolveManifest: () => Promise<Track[]>;
  resolveStream: (track: Track) => Promise<string>;
}
