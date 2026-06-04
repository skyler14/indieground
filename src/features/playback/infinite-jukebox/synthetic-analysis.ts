import type { SpotifyLikeAnalysis, SpotifyLikeQuantum, SpotifyLikeSegment } from "./graph-builder";

const DEFAULT_BPM = 120;
const DEFAULT_BEAT_SECONDS = 60 / DEFAULT_BPM;
const MIN_BPM = 72;
const MAX_BPM = 168;
const FRAME_SIZE = 1024;
const HOP_SIZE = 512;
const SECTION_BEAT_SIZE = 16;
const BAR_BEAT_SIZE = 4;

interface FrameMetrics {
  absDiff: number;
  novelty: number;
  rms: number;
  startSample: number;
  zcr: number;
}

const clampIndex = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const toDecibels = (value: number) => 20 * Math.log10(Math.max(value, 1e-4));

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);

const buildFrames = (samples: Float32Array): FrameMetrics[] => {
  if (samples.length === 0) {
    return [];
  }

  const frameCount = Math.max(1, Math.floor(Math.max(samples.length - FRAME_SIZE, 0) / HOP_SIZE) + 1);
  const frames: FrameMetrics[] = [];
  let previousRms = 0;
  let previousAbsDiff = 0;

  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    const startSample = frameIndex * HOP_SIZE;
    const endSample = Math.min(startSample + FRAME_SIZE, samples.length);
    const frameLength = endSample - startSample;

    let sumSquares = 0;
    let absDiff = 0;
    let zeroCrossings = 0;
    let previousSample = samples[startSample] ?? 0;

    for (let sampleIndex = startSample; sampleIndex < endSample; sampleIndex += 1) {
      const sample = samples[sampleIndex] ?? 0;
      sumSquares += sample * sample;
      absDiff += Math.abs(sample - previousSample);

      if ((sample >= 0 && previousSample < 0) || (sample < 0 && previousSample >= 0)) {
        zeroCrossings += 1;
      }

      previousSample = sample;
    }

    const rms = Math.sqrt(sumSquares / Math.max(frameLength, 1));
    const diffMean = absDiff / Math.max(frameLength, 1);
    const zcr = zeroCrossings / Math.max(frameLength, 1);
    const novelty = Math.max(0, rms - previousRms) * 0.7 + Math.max(0, diffMean - previousAbsDiff) * 0.3;

    frames.push({
      absDiff: diffMean,
      novelty,
      rms,
      startSample,
      zcr,
    });

    previousRms = rms;
    previousAbsDiff = diffMean;
  }

  const peakNovelty = Math.max(...frames.map((frame) => frame.novelty), 0);

  if (peakNovelty > 0) {
    frames.forEach((frame) => {
      frame.novelty /= peakNovelty;
    });
  }

  return frames;
};

const estimateBeatLagFrames = (frames: FrameMetrics[], sampleRate: number) => {
  if (frames.length < 8) {
    return Math.max(1, Math.round((DEFAULT_BEAT_SECONDS * sampleRate) / HOP_SIZE));
  }

  const frameDuration = HOP_SIZE / sampleRate;
  const minLag = Math.max(1, Math.round((60 / MAX_BPM) / frameDuration));
  const maxLag = Math.max(minLag + 1, Math.round((60 / MIN_BPM) / frameDuration));

  let bestLag = Math.max(1, Math.round((DEFAULT_BEAT_SECONDS * sampleRate) / HOP_SIZE));
  let bestScore = -1;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let score = 0;

    for (let index = lag; index < frames.length; index += 1) {
      score += frames[index].novelty * frames[index - lag].novelty;
    }

    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  return bestLag;
};

const findLocalPeak = (frames: FrameMetrics[], start: number, end: number) => {
  let bestIndex = clampIndex(start, 0, frames.length - 1);
  let bestNovelty = -1;

  for (let index = clampIndex(start, 0, frames.length - 1); index <= clampIndex(end, 0, frames.length - 1); index += 1) {
    if (frames[index].novelty > bestNovelty) {
      bestNovelty = frames[index].novelty;
      bestIndex = index;
    }
  }

  return bestIndex;
};

const buildBeatFrames = (frames: FrameMetrics[], sampleRate: number) => {
  if (!frames.length) {
    return [0];
  }

  const lagFrames = estimateBeatLagFrames(frames, sampleRate);
  const tolerance = Math.max(2, Math.round(lagFrames * 0.24));
  const beatFrames: number[] = [];
  let cursor = findLocalPeak(frames, 0, lagFrames);

  while (cursor < frames.length) {
    const snapped = findLocalPeak(frames, cursor - tolerance, cursor + tolerance);

    if (!beatFrames.length || snapped - beatFrames[beatFrames.length - 1] >= Math.max(1, Math.round(lagFrames * 0.55))) {
      beatFrames.push(snapped);
    }

    cursor = snapped + lagFrames;
  }

  if (!beatFrames.length) {
    beatFrames.push(0);
  }

  if (beatFrames[0] > tolerance) {
    beatFrames.unshift(0);
  }

  return beatFrames;
};

const buildBeatWindows = (beatFrames: number[], frames: FrameMetrics[], sampleRate: number, samplesLength: number) => {
  const estimatedBeatSeconds = beatFrames.length > 1
    ? average(beatFrames.slice(1).map((frame, index) => (frame - beatFrames[index]) * HOP_SIZE / sampleRate))
    : DEFAULT_BEAT_SECONDS;

  return beatFrames.map((frameIndex, index) => {
    const startSeconds = (frames[frameIndex]?.startSample ?? 0) / sampleRate;
    const nextStartSeconds =
      index < beatFrames.length - 1
        ? (frames[beatFrames[index + 1]]?.startSample ?? samplesLength) / sampleRate
        : Math.min(samplesLength / sampleRate, startSeconds + estimatedBeatSeconds);

    return {
      confidence: frames[frameIndex]?.novelty ?? 0,
      duration: Math.max(0.18, nextStartSeconds - startSeconds),
      start: startSeconds,
    };
  });
};

const buildParentQuanta = (beats: SpotifyLikeQuantum[], beatGroupSize: number) => {
  const quanta: SpotifyLikeQuantum[] = [];

  for (let startIndex = 0; startIndex < beats.length; startIndex += beatGroupSize) {
    const slice = beats.slice(startIndex, startIndex + beatGroupSize);

    if (!slice.length) {
      continue;
    }

    const start = slice[0].start;
    const end = slice[slice.length - 1].start + slice[slice.length - 1].duration;

    quanta.push({
      confidence: average(slice.map((entry) => entry.confidence ?? 0)),
      duration: end - start,
      start,
    });
  }

  return quanta;
};

const buildTatums = (beats: SpotifyLikeQuantum[]) =>
  beats.flatMap((beat) => {
    const halfDuration = beat.duration / 2;
    return [
      {
        confidence: beat.confidence ?? 0,
        duration: halfDuration,
        start: beat.start,
      },
      {
        confidence: beat.confidence ?? 0,
        duration: halfDuration,
        start: beat.start + halfDuration,
      },
    ] satisfies SpotifyLikeQuantum[];
  });

const readWindowSamples = (samples: Float32Array, sampleRate: number, startSeconds: number, durationSeconds: number) => {
  if (!samples.length) {
    return new Float32Array();
  }

  const startIndex = clampIndex(Math.floor(startSeconds * sampleRate), 0, samples.length - 1);
  const endIndex = clampIndex(Math.ceil((startSeconds + durationSeconds) * sampleRate), startIndex + 1, samples.length);
  return samples.subarray(startIndex, endIndex);
};

const measureWindow = (window: Float32Array) => {
  if (!window.length) {
    return { diff: 0, peak: 0, rms: 0, zcr: 0 };
  }

  let sumSquares = 0;
  let absDiff = 0;
  let zeroCrossings = 0;
  let peak = 0;
  let previousSample = window[0] ?? 0;

  for (let index = 0; index < window.length; index += 1) {
    const sample = window[index] ?? 0;
    sumSquares += sample * sample;
    absDiff += Math.abs(sample - previousSample);
    peak = Math.max(peak, Math.abs(sample));

    if ((sample >= 0 && previousSample < 0) || (sample < 0 && previousSample >= 0)) {
      zeroCrossings += 1;
    }

    previousSample = sample;
  }

  return {
    diff: absDiff / window.length,
    peak,
    rms: Math.sqrt(sumSquares / window.length),
    zcr: zeroCrossings / window.length,
  };
};

const buildSegments = (samples: Float32Array, sampleRate: number, beats: SpotifyLikeQuantum[]): SpotifyLikeSegment[] =>
  beats.map((beat) => {
    const window = readWindowSamples(samples, sampleRate, beat.start, beat.duration);
    const metrics = measureWindow(window);
    const pitches = new Array(12).fill(0);

    pitches[0] = metrics.rms;
    pitches[4] = metrics.diff;
    pitches[8] = metrics.zcr;

    return {
      confidence: beat.confidence ?? 0,
      duration: beat.duration,
      loudness_max: toDecibels(Math.max(metrics.peak, metrics.rms)),
      loudness_start: toDecibels(metrics.rms),
      pitches,
      start: beat.start,
      timbre: [metrics.rms * 100, metrics.diff * 100, metrics.zcr * 100],
    };
  });

export const buildSyntheticSpotifyAnalysis = (samples: Float32Array, sampleRate: number): SpotifyLikeAnalysis => {
  if (!samples.length) {
    const beats = [{ confidence: 0, duration: DEFAULT_BEAT_SECONDS, start: 0 }] satisfies SpotifyLikeQuantum[];

    return {
      bars: beats,
      beats,
      sections: beats,
      segments: buildSegments(samples, sampleRate, beats),
      tatums: buildTatums(beats),
    };
  }

  const frames = buildFrames(samples);
  const beatFrames = buildBeatFrames(frames, sampleRate);
  const beats = buildBeatWindows(beatFrames, frames, sampleRate, samples.length);
  const bars = buildParentQuanta(beats, BAR_BEAT_SIZE);
  const sections = buildParentQuanta(beats, SECTION_BEAT_SIZE);
  const tatums = buildTatums(beats);
  const segments = buildSegments(samples, sampleRate, beats);

  return {
    bars,
    beats,
    sections,
    segments,
    tatums,
  };
};
