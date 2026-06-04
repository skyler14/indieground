import type { TrackLoopAnalysis } from "../../../domain/models";

const MAX_RANDOM_BRANCH_CHANCE = 0.5;
const MIN_RANDOM_BRANCH_CHANCE = 0.18;
const RANDOM_BRANCH_CHANCE_DELTA = 0.018;

export interface InfiniteBeatAdvance {
  nextIndex: number;
  seekTargetSeconds: number | null;
}

const clampIndex = (value: number, max: number) => Math.min(Math.max(value, 0), max);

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
  private currentRandomBranchChance = MIN_RANDOM_BRANCH_CHANCE;
  private neighborOffsets: number[];

  constructor(
    private readonly analysis: TrackLoopAnalysis,
    private readonly random: () => number = Math.random,
  ) {
    this.neighborOffsets = new Array(analysis.beats.length).fill(0);
  }

  syncToTime(playheadSeconds: number) {
    this.currentBeatIndex = this.analysis.beats.length ? findBeatIndexAtTime(this.analysis, playheadSeconds) : null;
    this.currentRandomBranchChance = MIN_RANDOM_BRANCH_CHANCE;
  }

  advance(playheadSeconds: number, leadSeconds = 0.04): InfiniteBeatAdvance | null {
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

    if (playheadSeconds + leadSeconds < boundarySeconds) {
      return null;
    }

    const nextSequentialIndex = this.currentBeatIndex + 1;
    const seedIndex = nextSequentialIndex < this.analysis.beats.length ? nextSequentialIndex : 0;
    const seedBeat = this.analysis.beats[seedIndex];

    let nextIndex = seedBeat.index;

    if (seedBeat.branchIndices.length > 0 && this.shouldBranch(seedBeat.index)) {
      const offset = this.neighborOffsets[seedBeat.index] % seedBeat.branchIndices.length;
      nextIndex = seedBeat.branchIndices[offset];
      this.neighborOffsets[seedBeat.index] = offset + 1;
    }

    const seekTargetSeconds = nextIndex === nextSequentialIndex ? null : this.analysis.beats[nextIndex]?.startSeconds ?? 0;
    this.currentBeatIndex = clampIndex(nextIndex, this.analysis.beats.length - 1);
    return { nextIndex: this.currentBeatIndex, seekTargetSeconds };
  }

  private shouldBranch(seedIndex: number) {
    if (seedIndex === this.analysis.lastBranchPoint) {
      return true;
    }

    this.currentRandomBranchChance = Math.min(
      MAX_RANDOM_BRANCH_CHANCE,
      this.currentRandomBranchChance + RANDOM_BRANCH_CHANCE_DELTA,
    );

    const shouldBranch = this.random() < this.currentRandomBranchChance;

    if (shouldBranch) {
      this.currentRandomBranchChance = MIN_RANDOM_BRANCH_CHANCE;
    }

    return shouldBranch;
  }
}
