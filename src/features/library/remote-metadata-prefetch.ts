import { parseContentRange, tokenizer as createRangeTokenizer } from "@tokenizer/range";
import type { Track } from "../../domain/models";

export const METADATA_PREFETCH_VERSION = 3;

const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 12_000;
const INITIAL_CHUNK_SIZE = 32 * 1024;
const MINIMUM_CHUNK_SIZE = 16 * 1024;

interface RangeResponse {
  acceptPartialRequests: boolean;
  arrayBuffer: () => Promise<Uint8Array>;
  contentRange?: {
    firstBytePosition?: number;
    lastBytePosition?: number;
    instanceLength?: number;
  };
  mimeType?: string;
  size: number;
  url?: string;
}

class StrictRangeClient {
  private readonly controller = new AbortController();
  private requestedBytes = 0;
  private fileSize = 0;

  constructor(private readonly url: string) {}

  async getHeadInfo() {
    const timeout = window.setTimeout(() => this.controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(this.url, { method: "HEAD", signal: this.controller.signal });
      const size = Number(response.headers.get("Content-Length"));

      if (!response.ok || !Number.isFinite(size) || size <= 0) {
        throw new Error("Server did not provide a usable metadata file size.");
      }

      this.fileSize = size;
      return {
        acceptPartialRequests: true,
        mimeType: response.headers.get("Content-Type") ?? undefined,
        size,
        url: response.url,
      };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async getResponse(method: string, range?: [number, number]): Promise<RangeResponse> {
    if (method !== "GET" || !range) {
      throw new Error("Metadata prefetch only permits ranged GET requests.");
    }

    const requestedLength = range[1] - range[0] + 1;

    if (requestedLength <= 0 || this.requestedBytes + requestedLength > MAX_METADATA_BYTES) {
      throw new Error("Metadata prefetch byte budget exceeded.");
    }

    const timeout = window.setTimeout(() => this.controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(this.url, {
        headers: { Range: `bytes=${range[0]}-${range[1]}` },
        signal: this.controller.signal,
      });
      const contentRangeValue = response.headers.get("Content-Range");

      if (response.status !== 206) {
        response.body?.cancel().catch(() => undefined);
        throw new Error("Server did not honor the metadata range request.");
      }

      const exposedContentRange = contentRangeValue ? parseContentRange(contentRangeValue) : undefined;
      const contentRange = exposedContentRange ?? {
        firstBytePosition: range[0],
        lastBytePosition: range[1],
        instanceLength: this.fileSize,
      };

      if (
        contentRange.firstBytePosition !== range[0] ||
        contentRange.lastBytePosition === undefined ||
        contentRange.lastBytePosition > range[1] ||
        !contentRange.instanceLength ||
        contentRange.instanceLength !== this.fileSize
      ) {
        response.body?.cancel().catch(() => undefined);
        throw new Error("Server returned an invalid metadata byte range.");
      }

      const responseLength = contentRange.lastBytePosition - contentRange.firstBytePosition + 1;
      this.requestedBytes += responseLength;

      return {
        acceptPartialRequests: true,
        contentRange,
        mimeType: response.headers.get("Content-Type") ?? undefined,
        size: contentRange.instanceLength,
        url: response.url,
        arrayBuffer: async () => {
          const bytes = new Uint8Array(await response.arrayBuffer());

          if (bytes.byteLength !== responseLength) {
            throw new Error("Metadata range response length did not match its headers.");
          }

          return bytes;
        },
      };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  get size() {
    return this.fileSize;
  }

  async readBytes(start: number, end: number) {
    const response = await this.getResponse("GET", [start, end]);
    return response.arrayBuffer();
  }

  abort() {
    this.controller.abort();
  }
}

const cleanString = (value: string | undefined) => value?.trim() || undefined;

const findSequence = (bytes: Uint8Array, sequence: string, fromEnd = false) => {
  const expected = [...sequence].map((character) => character.charCodeAt(0));
  const start = fromEnd ? bytes.length - expected.length : 0;
  const end = fromEnd ? 0 : bytes.length - expected.length;
  const step = fromEnd ? -1 : 1;

  for (let index = start; fromEnd ? index >= end : index <= end; index += step) {
    if (expected.every((value, offset) => bytes[index + offset] === value)) {
      return index;
    }
  }

  return -1;
};

const readLittleEndianUint64 = (bytes: Uint8Array, offset: number) => {
  let value = 0n;

  for (let index = 7; index >= 0; index -= 1) {
    value = (value << 8n) | BigInt(bytes[offset + index]);
  }

  return value;
};

const readOpusDuration = async (client: StrictRangeClient) => {
  if (client.size <= 0) {
    return 0;
  }

  const head = await client.readBytes(0, Math.min(client.size - 1, 32 * 1024 - 1));
  const opusHeadOffset = findSequence(head, "OpusHead");

  if (opusHeadOffset < 0 || opusHeadOffset + 12 > head.length) {
    return 0;
  }

  const preSkip = head[opusHeadOffset + 10] | (head[opusHeadOffset + 11] << 8);
  const tailStart = Math.max(0, client.size - 128 * 1024);
  const tail = await client.readBytes(tailStart, client.size - 1);
  const lastPageOffset = findSequence(tail, "OggS", true);

  if (lastPageOffset < 0 || lastPageOffset + 14 > tail.length) {
    return 0;
  }

  const granulePosition = readLittleEndianUint64(tail, lastPageOffset + 6);
  return granulePosition > BigInt(preSkip)
    ? Number(granulePosition - BigInt(preSkip)) / 48_000
    : 0;
};

export const prefetchRemoteTrackMetadata = async (track: Track, url: string): Promise<Partial<Track>> => {
  const { parseFromTokenizer } = await import("music-metadata");
  const client = new StrictRangeClient(url);
  const rangeTokenizer = await createRangeTokenizer(client, {
    avoidHeadRequests: false,
    initialChunkSize: INITIAL_CHUNK_SIZE,
    minimumChunkSize: MINIMUM_CHUNK_SIZE,
  });

  try {
    const metadata = await parseFromTokenizer(rangeTokenizer, {
      duration: false,
      skipCovers: true,
      skipPostHeaders: false,
    });
    let duration = Number.isFinite(metadata.format.duration)
      ? Math.round(metadata.format.duration ?? 0)
      : 0;

    if (!duration && metadata.format.codec === "Opus") {
      duration = Math.round(await readOpusDuration(client));
    }
    const updates: Partial<Track> = {
      title: cleanString(metadata.common.title) ?? track.title,
      artist: cleanString(metadata.common.artist) ?? track.artist,
      album: cleanString(metadata.common.album) ?? track.album,
      albumArtist: cleanString(metadata.common.albumartist),
      genres: metadata.common.genre?.map((genre) => genre.trim()).filter(Boolean),
      composer: metadata.common.composer?.map((composer) => composer.trim()).filter(Boolean).join("; ") || undefined,
      trackNumber: metadata.common.track.no ?? undefined,
      discNumber: metadata.common.disk.no ?? undefined,
      year: metadata.common.year,
      bpm: Number.isFinite(metadata.common.bpm) ? metadata.common.bpm : undefined,
      bitrateKbps: Number.isFinite(metadata.format.bitrate)
        ? Math.round((metadata.format.bitrate ?? 0) / 1000)
        : undefined,
      sampleRateHz: Number.isFinite(metadata.format.sampleRate) ? metadata.format.sampleRate : undefined,
      mimeType: metadata.format.container
        ? `audio/${metadata.format.container.toLowerCase()}`
        : track.mimeType,
      metadataPrefetchVersion: METADATA_PREFETCH_VERSION,
      metadataPrefetchStatus: duration > 0 ? "complete" : "partial",
      metadataPrefetchedAt: new Date().toISOString(),
    };

    if (duration > 0) {
      updates.duration = duration;
    }

    return updates;
  } finally {
    await rangeTokenizer.close().catch(() => undefined);
    client.abort();
  }
};
