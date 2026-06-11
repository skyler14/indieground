import type { LoopBeat } from "../../../domain/models";

// Derived from rigdern/InfiniteJukeboxAlgorithm (MIT):
// https://github.com/rigdern/InfiniteJukeboxAlgorithm

export interface SpotifyLikeQuantum {
  confidence?: number;
  duration: number;
  start: number;
}

export interface SpotifyLikeSegment extends SpotifyLikeQuantum {
  loudness_max: number;
  loudness_start: number;
  pitches: number[];
  timbre: number[];
}

export interface SpotifyLikeAnalysis {
  bars: SpotifyLikeQuantum[];
  beats: SpotifyLikeQuantum[];
  sections: SpotifyLikeQuantum[];
  segments: SpotifyLikeSegment[];
  tatums: SpotifyLikeQuantum[];
}

interface GraphBuildResult {
  beatCount: number;
  beats: LoopBeat[];
  branchCount: number;
  durationSeconds: number;
  lastBranchPoint: number;
}

export interface GraphBuildOptions {
  centralityExclusionRadiusBeats?: number;
}

const MAX_BRANCH_DISTANCE = 58;

interface Edge {
  dest: BeatQuantum;
  distance: number;
  id: number;
  src: BeatQuantum;
}

interface BaseQuantum {
  children: BaseQuantum[];
  confidence: number;
  duration: number;
  indexInParent: number;
  next: BaseQuantum | null;
  oseg?: SegmentQuantum;
  overlappingSegments: SegmentQuantum[];
  parent: BaseQuantum | null;
  prev: BaseQuantum | null;
  start: number;
  track: TrackContainer | null;
  which: number;
}

interface BeatQuantum extends BaseQuantum {
  all_neighbors?: Edge[];
  neighbors: Edge[];
  reach: number;
}

interface SegmentQuantum extends BaseQuantum {
  loudness_max: number;
  loudness_start: number;
  pitches: number[];
  timbre: number[];
}

interface TrackAnalysis {
  bars: BaseQuantum[];
  beats: BeatQuantum[];
  sections: BaseQuantum[];
  segments: SegmentQuantum[];
  tatums: BaseQuantum[];
}

interface TrackContainer {
  analysis: TrackAnalysis;
}

const cloneAnalysis = (analysis: SpotifyLikeAnalysis): TrackContainer =>
  ({
    analysis: {
      bars: analysis.bars.map((entry) => createQuantum(entry)),
      beats: analysis.beats.map((entry) => createBeat(entry)),
      sections: analysis.sections.map((entry) => createQuantum(entry)),
      segments: analysis.segments.map((entry) => createSegment(entry)),
      tatums: analysis.tatums.map((entry) => createQuantum(entry)),
    },
  }) satisfies TrackContainer;

const createQuantum = (entry: SpotifyLikeQuantum): BaseQuantum => ({
  children: [],
  confidence: entry.confidence ?? 0,
  duration: entry.duration,
  indexInParent: 0,
  neighbors: [],
  next: null,
  overlappingSegments: [],
  parent: null,
  prev: null,
  start: entry.start,
  track: null,
  which: -1,
} as BaseQuantum);

const createBeat = (entry: SpotifyLikeQuantum): BeatQuantum => ({
  ...createQuantum(entry),
  neighbors: [],
  reach: 0,
});

const createSegment = (entry: SpotifyLikeSegment): SegmentQuantum => ({
  ...createQuantum(entry),
  loudness_max: entry.loudness_max,
  loudness_start: entry.loudness_start,
  pitches: [...entry.pitches],
  timbre: [...entry.timbre],
});

const initializeQuanta = (track: TrackContainer) => {
  const analysis = track.analysis;
  const groups: Array<keyof TrackAnalysis> = ["sections", "bars", "beats", "tatums", "segments"];

  for (const group of groups) {
    const quanta = analysis[group];

    quanta.forEach((quantum, index) => {
      quantum.track = track;
      quantum.which = index;
      quantum.prev = index > 0 ? quanta[index - 1] : null;
      quantum.next = index < quanta.length - 1 ? quanta[index + 1] : null;
      quantum.children = [];
      quantum.parent = null;
      quantum.indexInParent = 0;
      quantum.overlappingSegments = [];
    });
  }
};

const connectQuanta = (parents: BaseQuantum[], children: BaseQuantum[]) => {
  let lastChildIndex = 0;

  for (const parent of parents) {
    parent.children = [];

    for (let childIndex = lastChildIndex; childIndex < children.length; childIndex += 1) {
      const child = children[childIndex];
      const parentEnd = parent.start + parent.duration;

      if (child.start >= parent.start && child.start < parentEnd) {
        child.parent = parent;
        child.indexInParent = parent.children.length;
        parent.children.push(child);
        lastChildIndex = childIndex;
        continue;
      }

      if (child.start > parent.start) {
        break;
      }
    }
  }
};

const connectFirstOverlappingSegment = (quanta: BaseQuantum[], segments: SegmentQuantum[]) => {
  let lastSegmentIndex = 0;

  for (const quantum of quanta) {
    for (let segmentIndex = lastSegmentIndex; segmentIndex < segments.length; segmentIndex += 1) {
      const segment = segments[segmentIndex];

      if (segment.start >= quantum.start) {
        quantum.oseg = segment;
        lastSegmentIndex = segmentIndex;
        break;
      }
    }
  }
};

const connectAllOverlappingSegments = (quanta: BaseQuantum[], segments: SegmentQuantum[]) => {
  let lastSegmentIndex = 0;

  for (const quantum of quanta) {
    quantum.overlappingSegments = [];

    for (let segmentIndex = lastSegmentIndex; segmentIndex < segments.length; segmentIndex += 1) {
      const segment = segments[segmentIndex];
      const quantumEnd = quantum.start + quantum.duration;

      if (segment.start + segment.duration < quantum.start) {
        continue;
      }

      if (segment.start > quantumEnd) {
        break;
      }

      lastSegmentIndex = segmentIndex;
      quantum.overlappingSegments.push(segment);
    }
  }
};

const euclideanDistance = (left: number[], right: number[]) => {
  let sum = 0;

  for (let index = 0; index < left.length; index += 1) {
    const delta = (right[index] ?? 0) - (left[index] ?? 0);
    sum += delta * delta;
  }

  return Math.sqrt(sum);
};

const timbralDistance = (left: SegmentQuantum, right: SegmentQuantum) => euclideanDistance(left.timbre, right.timbre);
const pitchDistance = (left: SegmentQuantum, right: SegmentQuantum) => euclideanDistance(left.pitches, right.pitches);

const segmentDistance = (left: SegmentQuantum, right: SegmentQuantum) => {
  const timbreWeight = 1;
  const pitchWeight = 10;
  const loudStartWeight = 1;
  const loudMaxWeight = 1;
  const durationWeight = 100;
  const confidenceWeight = 1;

  const loudnessStartDelta = Math.abs(left.loudness_start - right.loudness_start);
  const loudnessMaxDelta = Math.abs(left.loudness_max - right.loudness_max);
  const durationDelta = Math.abs(left.duration - right.duration);
  const confidenceDelta = Math.abs(left.confidence - right.confidence);

  return (
    timbralDistance(left, right) * timbreWeight +
    pitchDistance(left, right) * pitchWeight +
    loudnessStartDelta * loudStartWeight +
    loudnessMaxDelta * loudMaxWeight +
    durationDelta * durationWeight +
    confidenceDelta * confidenceWeight
  );
};

const preprocessTrack = (track: TrackContainer) => {
  initializeQuanta(track);

  connectQuanta(track.analysis.sections, track.analysis.bars);
  connectQuanta(track.analysis.bars, track.analysis.beats);
  connectQuanta(track.analysis.beats, track.analysis.tatums);
  connectQuanta(track.analysis.tatums, track.analysis.segments);

  connectFirstOverlappingSegment(track.analysis.bars, track.analysis.segments);
  connectFirstOverlappingSegment(track.analysis.beats, track.analysis.segments);
  connectFirstOverlappingSegment(track.analysis.tatums, track.analysis.segments);

  connectAllOverlappingSegments(track.analysis.bars, track.analysis.segments);
  connectAllOverlappingSegments(track.analysis.beats, track.analysis.segments);
  connectAllOverlappingSegments(track.analysis.tatums, track.analysis.segments);
};

const calculateNearestNeighbors = (track: TrackContainer, options: GraphBuildOptions = {}) => {
  const maxBranches = 4;
  const maxBranchThreshold = MAX_BRANCH_DISTANCE;
  const centralityExclusionRadiusBeats = Math.max(0, Math.round(options.centralityExclusionRadiusBeats ?? 2));
  let nextEdgeId = 0;

  const beats = track.analysis.beats;

  const precalculateNearestNeighbors = () => {
    if (beats[0]?.all_neighbors) {
      return;
    }

    for (const sourceBeat of beats) {
      const edges: Edge[] = [];
      let localId = 0;

      for (const candidateBeat of beats) {
        if (candidateBeat.which === sourceBeat.which) {
          continue;
        }

        let distanceSum = 0;

        for (let segmentIndex = 0; segmentIndex < sourceBeat.overlappingSegments.length; segmentIndex += 1) {
          const leftSegment = sourceBeat.overlappingSegments[segmentIndex];
          const rightSegment = candidateBeat.overlappingSegments[segmentIndex];
          let distance = 100;

          if (rightSegment) {
            distance = leftSegment.which === rightSegment.which ? 100 : segmentDistance(leftSegment, rightSegment);
          }

          distanceSum += distance;
        }

        const parentDistance = sourceBeat.indexInParent === candidateBeat.indexInParent ? 0 : 100;
        const normalizedDistance = distanceSum / Math.max(sourceBeat.overlappingSegments.length, 1) + parentDistance;

        if (normalizedDistance < maxBranchThreshold) {
          edges.push({
            dest: candidateBeat,
            distance: normalizedDistance,
            id: localId,
            src: sourceBeat,
          });
          localId += 1;
        }
      }

      edges.sort((left, right) => left.distance - right.distance);

      sourceBeat.all_neighbors = [];

      for (let index = 0; index < maxBranches && index < edges.length; index += 1) {
        const edge = edges[index];
        edge.id = nextEdgeId;
        nextEdgeId += 1;
        sourceBeat.all_neighbors.push(edge);
      }
    }
  };

  const extractNearestNeighbors = (beat: BeatQuantum, threshold: number) =>
    (beat.all_neighbors ?? []).filter((neighbor) => neighbor.distance <= threshold);

  const collectNearestNeighbors = (threshold: number) => {
    let branchableBeats = 0;

    for (const beat of beats) {
      beat.neighbors = extractNearestNeighbors(beat, threshold);

      if (beat.neighbors.length > 0) {
        branchableBeats += 1;
      }
    }

    return branchableBeats;
  };

  const pruneCentralityHubs = () => {
    if (centralityExclusionRadiusBeats <= 0 || beats.length < 16) {
      return;
    }

    const inboundCounts = new Array(beats.length).fill(0);

    for (const beat of beats) {
      for (const neighbor of beat.neighbors) {
        inboundCounts[neighbor.dest.which] += 1;
      }
    }

    const sortedCounts = [...inboundCounts].sort((left, right) => left - right);
    const centralityThreshold = Math.max(
      3,
      sortedCounts[Math.floor(sortedCounts.length * 0.9)] ?? 0,
    );
    const hubIndices = inboundCounts
      .map((count, index) => ({ count, index }))
      .filter(({ count }) => count >= centralityThreshold)
      .map(({ index }) => index);

    if (!hubIndices.length) {
      return;
    }

    const excluded = new Set<number>();

    for (const hubIndex of hubIndices) {
      for (
        let index = Math.max(0, hubIndex - centralityExclusionRadiusBeats);
        index <= Math.min(beats.length - 1, hubIndex + centralityExclusionRadiusBeats);
        index += 1
      ) {
        excluded.add(index);
      }
    }

    for (const beat of beats) {
      beat.neighbors = beat.neighbors.filter(
        (neighbor) => !excluded.has(beat.which) && !excluded.has(neighbor.dest.which),
      );
    }
  };

  const longestBackwardBranchPercent = () => {
    let longestBackwardJump = 0;

    for (const beat of beats) {
      for (const neighbor of beat.neighbors) {
        const delta = beat.which - neighbor.dest.which;

        if (delta > longestBackwardJump) {
          longestBackwardJump = delta;
        }
      }
    }

    return (longestBackwardJump * 100) / Math.max(beats.length, 1);
  };

  const insertBestBackwardBranch = (threshold: number, maxThreshold: number) => {
    const candidates: Array<[number, BeatQuantum, Edge]> = [];

    for (const beat of beats) {
      for (const neighbor of beat.all_neighbors ?? []) {
        const delta = beat.which - neighbor.dest.which;

        if (delta > 0 && neighbor.distance < maxThreshold) {
          candidates.push([(delta * 100) / Math.max(beats.length, 1), beat, neighbor]);
        }
      }
    }

    candidates.sort((left, right) => right[0] - left[0]);
    const candidate = candidates[0];

    if (!candidate) {
      return;
    }

    const [, beat, neighbor] = candidate;

    if (neighbor.distance > threshold && !beat.neighbors.some((entry) => entry.id === neighbor.id)) {
      beat.neighbors.push(neighbor);
    }
  };

  const calculateReachability = () => {
    const maxIterations = 1000;

    for (const beat of beats) {
      beat.reach = beats.length - beat.which;
    }

    for (let iteration = 0; iteration < maxIterations; iteration += 1) {
      let changeCount = 0;

      for (let index = 0; index < beats.length; index += 1) {
        const beat = beats[index];
        let changed = false;

        for (const neighbor of beat.neighbors) {
          if (neighbor.dest.reach > beat.reach) {
            beat.reach = neighbor.dest.reach;
            changed = true;
          }
        }

        const sequentialBeat = beats[index + 1];

        if (sequentialBeat && sequentialBeat.reach > beat.reach) {
          beat.reach = sequentialBeat.reach;
          changed = true;
        }

        if (changed) {
          changeCount += 1;

          for (let priorIndex = 0; priorIndex < beat.which; priorIndex += 1) {
            if (beats[priorIndex].reach < beat.reach) {
              beats[priorIndex].reach = beat.reach;
            }
          }
        }
      }

      if (changeCount === 0) {
        break;
      }
    }
  };

  const findBestLastBeat = () => {
    const reachThreshold = 50;
    let bestIndex = 0;
    let bestReach = 0;

    for (let index = beats.length - 1; index >= 0; index -= 1) {
      const beat = beats[index];
      const distanceToEnd = beats.length - index;
      const reachPercent = ((beat.reach - distanceToEnd) * 100) / Math.max(beats.length, 1);

      if (reachPercent > bestReach && beat.neighbors.length > 0) {
        bestReach = reachPercent;
        bestIndex = index;

        if (reachPercent >= reachThreshold) {
          break;
        }
      }
    }

    return bestIndex;
  };

  const filterOutBadBranches = (lastIndex: number) => {
    for (let index = 0; index < lastIndex; index += 1) {
      beats[index].neighbors = beats[index].neighbors.filter((neighbor) => neighbor.dest.which < lastIndex);
    }
  };

  const dynamicCalculateNearestNeighbors = () => {
    const targetBranchCount = beats.length / 6;
    precalculateNearestNeighbors();

    let threshold = 10;
    let branchCount = 0;

    for (threshold = 10; threshold < maxBranchThreshold; threshold += 5) {
      branchCount = collectNearestNeighbors(threshold);

      if (branchCount >= targetBranchCount) {
        break;
      }
    }

    if (longestBackwardBranchPercent() < 50) {
      insertBestBackwardBranch(threshold, 65);
    } else {
      insertBestBackwardBranch(threshold, 55);
    }

    pruneCentralityHubs();
    calculateReachability();
    const lastBranchPoint = findBestLastBeat();
    filterOutBadBranches(lastBranchPoint);
    return lastBranchPoint;
  };

  return dynamicCalculateNearestNeighbors();
};

export const buildInfiniteBeatGraph = (analysis: SpotifyLikeAnalysis, options: GraphBuildOptions = {}): GraphBuildResult => {
  const track = cloneAnalysis(analysis);
  preprocessTrack(track);
  const lastBranchPoint = calculateNearestNeighbors(track, options);
  const beats = track.analysis.beats.map(
    (beat) =>
      ({
        branches: beat.neighbors.map((neighbor) => ({
          destinationBeatIndex: neighbor.dest.which,
          destinationStartSeconds: neighbor.dest.start,
          distance: neighbor.distance,
          score: Math.max(0, Math.min(1, 1 - neighbor.distance / MAX_BRANCH_DISTANCE)),
          sourceBeatIndex: beat.which,
          sourceStartSeconds: beat.start,
        })),
        branchIndices: beat.neighbors.map((neighbor) => neighbor.dest.which),
        durationSeconds: beat.duration,
        index: beat.which,
        startSeconds: beat.start,
      }) satisfies LoopBeat,
  );

  const durationSeconds = beats.length
    ? beats[beats.length - 1].startSeconds + beats[beats.length - 1].durationSeconds
    : 0;

  return {
    beatCount: beats.length,
    beats,
    branchCount: beats.reduce((sum, beat) => sum + beat.branchIndices.length, 0),
    durationSeconds,
    lastBranchPoint,
  };
};
