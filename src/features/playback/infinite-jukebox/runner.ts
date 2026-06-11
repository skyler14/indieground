import type { InfiniteJukeboxSettings, LoopBeat, TrackLoopAnalysis } from "../../../domain/models";

export const DEFAULT_INFINITE_JUKEBOX_SETTINGS: InfiniteJukeboxSettings = {
  baseBranchChance: 0.18,
  branchChanceRamp: 0.018,
  forceLastBranch: false,
  leadSeconds: 0.04,
  maxBranchChance: 0.5,
  maxDestinationsPerPoint: 4,
  minJumpSeconds: 8,
};

export interface InfiniteBeatAdvance {
  nextIndex: number;
  seekTargetSeconds: number | null;
}

const clampIndex = (value: number, max: number) => Math.min(Math.max(value, 0), max);
const clampProbability = (value: number) => Math.min(Math.max(value, 0), 1);
const normalizeSettings = (settings?: Partial<InfiniteJukeboxSettings>): InfiniteJukeboxSettings => ({
  ...DEFAULT_INFINITE_JUKEBOX_SETTINGS,
  ...settings,
  baseBranchChance: clampProbability(settings?.baseBranchChance ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.baseBranchChance),
  branchChanceRamp: clampProbability(settings?.branchChanceRamp ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.branchChanceRamp),
  maxBranchChance: clampProbability(settings?.maxBranchChance ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.maxBranchChance),
  leadSeconds: Math.max(0.005, settings?.leadSeconds ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.leadSeconds),
  maxDestinationsPerPoint: Math.max(1, Math.round(settings?.maxDestinationsPerPoint ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.maxDestinationsPerPoint)),
  minJumpSeconds: Math.max(0, settings?.minJumpSeconds ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.minJumpSeconds),
});

const resolveSettings = (settings?: Partial<InfiniteJukeboxSettings>) => {
  const normalized = normalizeSettings(settings);
  return {
    ...normalized,
    maxBranchChance: Math.max(normalized.baseBranchChance, normalized.maxBranchChance),
  };
};

export const getAllowedBranchDestinations = (
  analysis: TrackLoopAnalysis,
  beat: LoopBeat,
  settings?: Partial<InfiniteJukeboxSettings>,
) => {
  const resolvedSettings = resolveSettings(settings);

  return beat.branchIndices
    .map((branchIndex) => analysis.beats[branchIndex])
    .filter((candidate): candidate is LoopBeat => {
      if (!candidate) {
        return false;
      }

      return Math.abs(candidate.startSeconds - beat.startSeconds) >= resolvedSettings.minJumpSeconds;
    })
    .slice(0, resolvedSettings.maxDestinationsPerPoint);
};

const findBeatIndexAtTime = (analysis: TrackLoopAnalysis, playheadSeconds: number) => {
  let low = 0;
  let high = analysis.beats.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const beat = analysis.beats[mid];

    if (beat.startSeconds <= playheadSeconds) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return clampIndex(result, analysis.beats.length - 1);
};

export class InfiniteBeatPlanner {
  private currentBeatIndex: number | null = null;
  private currentRandomBranchChance: number;
  private neighborOffsets: number[];
  private settings: InfiniteJukeboxSettings;

  constructor(
    private readonly analysis: TrackLoopAnalysis,
    settings?: Partial<InfiniteJukeboxSettings>,
    private readonly random: () => number = Math.random,
  ) {
    this.settings = resolveSettings(settings);
    this.currentRandomBranchChance = this.settings.baseBranchChance;
    this.neighborOffsets = new Array(analysis.beats.length).fill(0);
  }

  updateSettings(settings?: Partial<InfiniteJukeboxSettings>) {
    this.settings = resolveSettings(settings);
    this.currentRandomBranchChance = Math.min(this.currentRandomBranchChance, this.settings.maxBranchChance);
  }

  syncToTime(playheadSeconds: number) {
    this.currentBeatIndex = this.analysis.beats.length ? findBeatIndexAtTime(this.analysis, playheadSeconds) : null;
    this.currentRandomBranchChance = this.settings.baseBranchChance;
  }

  advance(playheadSeconds: number): InfiniteBeatAdvance | null {
    if (!this.analysis.beats.length) {
      return null;
    }

    if (this.currentBeatIndex === null) {
      this.syncToTime(playheadSeconds);
    }

    if (this.currentBeatIndex === null) {
      return null;
    }

    const currentBeat = this.analysis.beats[this.currentBeatIndex];
    const boundarySeconds = currentBeat.startSeconds + currentBeat.durationSeconds;

    if (playheadSeconds + this.settings.leadSeconds < boundarySeconds) {
      return null;
    }

    const nextSequentialIndex = this.currentBeatIndex + 1 < this.analysis.beats.length ? this.currentBeatIndex + 1 : 0;
    let nextIndex = nextSequentialIndex;

    const destinations = getAllowedBranchDestinations(this.analysis, currentBeat, this.settings);

    if (destinations.length > 0 && this.shouldBranch(currentBeat.index)) {
      const offset = this.neighborOffsets[currentBeat.index] % destinations.length;
      nextIndex = destinations[offset].index;
      this.neighborOffsets[currentBeat.index] = offset + 1;
    }

    const seekTargetSeconds = nextIndex === nextSequentialIndex ? null : this.analysis.beats[nextIndex]?.startSeconds ?? 0;
    this.currentBeatIndex = clampIndex(nextIndex, this.analysis.beats.length - 1);
    return { nextIndex: this.currentBeatIndex, seekTargetSeconds };
  }

  private shouldBranch(seedIndex: number) {
    if (this.settings.forceLastBranch && seedIndex === this.analysis.lastBranchPoint) {
      return true;
    }

    this.currentRandomBranchChance = Math.min(
      this.settings.maxBranchChance,
      this.currentRandomBranchChance + this.settings.branchChanceRamp,
    );

    const shouldBranch = this.random() < this.currentRandomBranchChance;

    if (shouldBranch) {
      this.currentRandomBranchChance = this.settings.baseBranchChance;
    }

    return shouldBranch;
  }
}
