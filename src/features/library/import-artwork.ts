import type { ArtworkTheme, ArtworkSourceKind } from "../../domain/models";
import { buildArtworkTheme } from "../../domain/artwork";

type FileWithRelativePath = File & {
  webkitRelativePath?: string;
};

interface EmbeddedPicture {
  data: Uint8Array;
  format: string;
  type?: string;
}

interface ImportArtworkResult {
  artworkUrl: string;
  artworkThumbUrl: string;
  artworkMimeType: string;
  artworkSource: ArtworkSourceKind;
  artworkTheme: ArtworkTheme;
}

interface ImportedTrackMetadata {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  genres?: string[];
  composer?: string;
  trackNumber?: number;
  discNumber?: number;
  bpm?: number;
  bitrateKbps?: number;
  sampleRateHz?: number;
  year?: number;
  durationSeconds?: number;
  artwork?: ImportArtworkResult;
}

type ParseBlob = typeof import("music-metadata")["parseBlob"];

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif"]);
const COVER_FILE_PRIORITY = ["cover", "folder", "front", "album", "albumart", "album-art", "thumb", "thumbnail"];
let parseBlobLoader: Promise<ParseBlob> | null = null;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const inferMimeType = (fileName: string) => {
  const extension = fileName.split(".").pop()?.toLowerCase();

  switch (extension) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "avif":
      return "image/avif";
    default:
      return "application/octet-stream";
  }
};

const getParseBlob = () => {
  if (!parseBlobLoader) {
    parseBlobLoader = import("music-metadata").then((module) => module.parseBlob);
  }

  return parseBlobLoader;
};

const fileDirectoryKey = (file: File) => {
  const relativePath = (file as FileWithRelativePath).webkitRelativePath ?? "";

  if (!relativePath.includes("/")) {
    return "";
  }

  return relativePath.split("/").slice(0, -1).join("/");
};

const fileBaseName = (fileName: string) => fileName.replace(/\.[^.]+$/, "").trim().toLowerCase();

const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  const chunkSize = 0x8000;

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return window.btoa(binary);
};

const dataUrlFromBytes = (bytes: Uint8Array, mimeType: string) => `data:${mimeType};base64,${toBase64(bytes)}`;

const loadImageElement = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Artwork image failed to load"));
    image.src = src;
  });

const createThumbnail = async (src: string, size: number) => {
  const image = await loadImageElement(src);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext("2d");

  if (!context) {
    return src;
  }

  const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
  const sourceX = Math.max(0, (image.naturalWidth - sourceSize) / 2);
  const sourceY = Math.max(0, (image.naturalHeight - sourceSize) / 2);

  context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.88);
};

const rgbToHex = (r: number, g: number, b: number) =>
  `#${Math.round(r).toString(16).padStart(2, "0")}${Math.round(g).toString(16).padStart(2, "0")}${Math.round(b)
    .toString(16)
    .padStart(2, "0")}`;

const rgbToHsl = (r: number, g: number, b: number) => {
  const nr = r / 255;
  const ng = g / 255;
  const nb = b / 255;
  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  const lightness = (max + min) / 2;

  if (max === min) {
    return { hue: 0, saturation: 0, lightness };
  }

  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = 0;

  switch (max) {
    case nr:
      hue = (ng - nb) / delta + (ng < nb ? 6 : 0);
      break;
    case ng:
      hue = (nb - nr) / delta + 2;
      break;
    default:
      hue = (nr - ng) / delta + 4;
      break;
  }

  return { hue: hue / 6, saturation, lightness };
};

const luminance = (r: number, g: number, b: number) => {
  const normalize = (value: number) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * normalize(r) + 0.7152 * normalize(g) + 0.0722 * normalize(b);
};

const pickPalette = (colors: Array<{ r: number; g: number; b: number }>): ArtworkTheme => {
  if (!colors.length) {
    return buildArtworkTheme("#f2c063", "#2a755f");
  }

  const scored = colors.map((color) => {
    const hsl = rgbToHsl(color.r, color.g, color.b);
    const vividScore = hsl.saturation * 1.1 + (1 - Math.abs(hsl.lightness - 0.52));
    return { ...color, ...hsl, vividScore };
  });

  const accent = scored.reduce((best, current) => (current.vividScore > best.vividScore ? current : best), scored[0]);
  const strongCandidates = scored
    .filter((color) => color.saturation > 0.18)
    .sort((left, right) => luminance(left.r, left.g, left.b) - luminance(right.r, right.g, right.b));
  const coolCandidates = scored
    .filter((color) => Math.abs(color.hue - accent.hue) > 0.12)
    .sort((left, right) => right.saturation - left.saturation);

  const strong = strongCandidates[0] ?? accent;
  const cool = coolCandidates[0] ?? scored[Math.max(0, scored.length - 1)] ?? accent;

  return {
    accent: rgbToHex(accent.r, accent.g, accent.b),
    accentStrong: rgbToHex(strong.r, strong.g, strong.b),
    accentCool: rgbToHex(cool.r, cool.g, cool.b),
    accentCoolSoft: `${rgbToHex(cool.r, cool.g, cool.b)}33`,
  };
};

const extractArtworkTheme = async (src: string) => {
  const image = await loadImageElement(src);
  const canvas = document.createElement("canvas");
  canvas.width = 40;
  canvas.height = 40;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) {
    return buildArtworkTheme("#f2c063", "#2a755f");
  }

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const samples: Array<{ r: number; g: number; b: number }> = [];

  for (let index = 0; index < data.length; index += 16) {
    const alpha = data[index + 3];

    if (alpha < 180) {
      continue;
    }

    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    const { saturation, lightness } = rgbToHsl(r, g, b);

    if (lightness < 0.08 || lightness > 0.94 || saturation < 0.08) {
      continue;
    }

    samples.push({ r, g, b });
  }

  return pickPalette(samples);
};

const normalizeArtwork = async (blob: Blob, mimeType: string, source: ArtworkSourceKind): Promise<ImportArtworkResult> => {
  const src = URL.createObjectURL(blob);

  try {
    const artworkUrl = await createThumbnail(src, 720);
    const artworkThumbUrl = await createThumbnail(src, 256);
    const artworkTheme = await extractArtworkTheme(artworkThumbUrl);

    return {
      artworkUrl,
      artworkThumbUrl,
      artworkMimeType: mimeType,
      artworkSource: source,
      artworkTheme,
    };
  } finally {
    URL.revokeObjectURL(src);
  }
};

export const createRemoteArtworkFromUrl = async (url: string): Promise<ImportArtworkResult> => {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Artwork fetch failed: ${response.status}`);
  }

  const blob = await response.blob();
  const mimeType = blob.type || inferMimeType(url);
  return normalizeArtwork(blob, mimeType, "remote-thumbnail");
};

const selectEmbeddedPicture = (pictures: EmbeddedPicture[] | undefined) => {
  if (!pictures?.length) {
    return null;
  }

  const preferred = pictures.find((picture) => {
    const type = picture.type?.toLowerCase() ?? "";
    return type.includes("cover") || type.includes("front");
  });

  return preferred ?? pictures[0];
};

export const isLikelySidecarImage = (file: File) => {
  if (file.type.startsWith("image/")) {
    return true;
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(extension);
};

export const buildSidecarImageMap = (files: File[]) => {
  const map = new Map<string, File>();

  for (const file of files) {
    if (!isLikelySidecarImage(file)) {
      continue;
    }

    const directory = fileDirectoryKey(file);
    const baseName = fileBaseName(file.name);
    const existing = map.get(directory);

    if (!existing) {
      map.set(directory, file);
      continue;
    }

    const existingPriority = COVER_FILE_PRIORITY.indexOf(fileBaseName(existing.name));
    const nextPriority = COVER_FILE_PRIORITY.indexOf(baseName);

    if (nextPriority !== -1 && (existingPriority === -1 || nextPriority < existingPriority)) {
      map.set(directory, file);
    }
  }

  return map;
};

export const extractImportedTrackMetadata = async (
  file: File,
  sidecarImages: Map<string, File>,
): Promise<ImportedTrackMetadata> => {
  let metadata:
    | Awaited<ReturnType<ParseBlob>>
    | null = null;

  try {
    const parseBlob = await getParseBlob();
    metadata = await parseBlob(file, { duration: false, skipCovers: false });
  } catch {
    metadata = null;
  }

  const picture = selectEmbeddedPicture(metadata?.common.picture as EmbeddedPicture[] | undefined);
  const sidecarImage = sidecarImages.get(fileDirectoryKey(file));

  let artwork: ImportArtworkResult | undefined;

  if (picture?.data?.length) {
    const mimeType = picture.format || "image/jpeg";
    const bytes = picture.data instanceof Uint8Array ? picture.data : new Uint8Array(picture.data);
    const copy = Uint8Array.from(bytes);
    artwork = await normalizeArtwork(new Blob([copy], { type: mimeType }), mimeType, "embedded");
  } else if (sidecarImage) {
    const mimeType = sidecarImage.type || inferMimeType(sidecarImage.name);
    artwork = await normalizeArtwork(sidecarImage, mimeType, "sidecar");
  }

  return {
    title: metadata?.common.title ?? undefined,
    artist: metadata?.common.artist ?? metadata?.common.albumartist ?? undefined,
    album: metadata?.common.album ?? undefined,
    albumArtist: metadata?.common.albumartist ?? undefined,
    genres: metadata?.common.genre?.filter(Boolean),
    composer: metadata?.common.composer?.filter(Boolean).join("; ") || undefined,
    trackNumber: metadata?.common.track.no ?? undefined,
    discNumber: metadata?.common.disk.no ?? undefined,
    bpm: typeof metadata?.common.bpm === "number" ? metadata.common.bpm : undefined,
    bitrateKbps: Number.isFinite(metadata?.format.bitrate)
      ? Math.round((metadata?.format.bitrate ?? 0) / 1000)
      : undefined,
    sampleRateHz: Number.isFinite(metadata?.format.sampleRate) ? metadata?.format.sampleRate : undefined,
    year: typeof metadata?.common.year === "number" ? metadata.common.year : undefined,
    durationSeconds: Number.isFinite(metadata?.format.duration) ? Math.round(metadata?.format.duration ?? 0) : undefined,
    artwork,
  };
};
