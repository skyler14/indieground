import type { InfiniteJukeboxSettings, LoopBeat, LoopBranch, TrackLoopAnalysis } from "../../../domain/models";

export const DEFAULT_INFINITE_JUKEBOX_SETTINGS: InfiniteJukeboxSettings = {
  baseBranchChance: 0.18,
  branchChanceRamp: 0.018,
  forceLastBranch: false,
  leadSeconds: 0.04,
  maxBranchChance: 0.5,
  maxDestinationsPerPoint: 4,
  minJumpSeconds: 8,
  centralityExclusionRadiusBeats: 2,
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
  centralityExclusionRadiusBeats: Math.max(0, Math.round(settings?.centralityExclusionRadiusBeats ?? DEFAULT_INFINITE_JUKEBOX_SETTINGS.centralityExclusionRadiusBeats)),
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
  const branches = getAllowedBranches(analysis, beat, resolvedSettings);

  return branches
    .map((branch) => analysis.beats[branch.destinationBeatIndex])
    .filter((candidate): candidate is LoopBeat => Boolean(candidate));
};

const buildLegacyBranches = (analysis: TrackLoopAnalysis, beat: LoopBeat): LoopBranch[] =>
  beat.branchIndices
    .map((branchIndex) => analysis.beats[branchIndex])
    .filter((candidate): candidate is LoopBeat => Boolean(candidate))
    .map((candidate) => ({
      destinationBeatIndex: candidate.index,
      destinationStartSeconds: candidate.startSeconds,
      distance: Number.POSITIVE_INFINITY,
      score: 0,
      sourceBeatIndex: beat.index,
      sourceStartSeconds: beat.startSeconds,
    }));

const getAllowedBranches = (
  analysis: TrackLoopAnalysis,
  beat: LoopBeat,
  settings: InfiniteJukeboxSettings,
) =>
  (beat.branches?.length ? beat.branches : buildLegacyBranches(analysis, beat))
    .filter((branch) => {
      const destination = analysis.beats[branch.destinationBeatIndex];

      if (!destination) {
        return false;
      }

      return Math.abs(branch.destinationStartSeconds - branch.sourceStartSeconds) >= settings.minJumpSeconds;
    })
    .sort((left, right) => right.score - left.score || left.distance - right.distance)
    .slice(0, settings.maxDestinationsPerPoint);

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

    const branches = getAllowedBranches(this.analysis, currentBeat, this.settings);

    if (branches.length > 0 && this.shouldBranch(currentBeat.index)) {
      const offset = this.neighborOffsets[currentBeat.index] % branches.length;
      nextIndex = branches[offset].destinationBeatIndex;
      this.neighborOffsets[currentBeat.index] = offset + 1;
    }

    const branch = branches.find((candidate) => candidate.destinationBeatIndex === nextIndex);
    const seekTargetSeconds = nextIndex === nextSequentialIndex ? null : branch?.destinationStartSeconds ?? this.analysis.beats[nextIndex]?.startSeconds ?? 0;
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
