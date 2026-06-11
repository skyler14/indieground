import type { LoopAnalysisFormat, TrackLoopAnalysis } from "../../../domain/models";
import { buildInfiniteBeatGraph, type GraphBuildOptions, type SpotifyLikeAnalysis } from "./graph-builder";
import { buildSyntheticSpotifyAnalysis } from "./synthetic-analysis";

interface AnalyzeMessage {
  durationSeconds: number;
  format: LoopAnalysisFormat;
  graphOptions?: GraphBuildOptions;
  id: string;
  sampleRate?: number;
  samples?: ArrayBuffer;
  spotifyAnalysis?: SpotifyLikeAnalysis;
  trackKey: string;
}

interface AnalyzeSuccessMessage {
  analysis: TrackLoopAnalysis;
  id: string;
  ok: true;
}

interface AnalyzeFailureMessage {
  error: string;
  id: string;
  ok: false;
}

const buildTrackLoopAnalysis = (
  format: LoopAnalysisFormat,
  trackKey: string,
  durationSeconds: number,
  analysis: SpotifyLikeAnalysis,
  graphOptions?: GraphBuildOptions,
) => {
  const graph = buildInfiniteBeatGraph(analysis, graphOptions);

  return {
    beatCount: graph.beatCount,
    beats: graph.beats,
    branchCount: graph.branchCount,
    durationSeconds: Math.max(durationSeconds, graph.durationSeconds),
    format,
    generatedAt: new Date().toISOString(),
    lastBranchPoint: graph.lastBranchPoint,
    trackKey,
  } satisfies TrackLoopAnalysis;
};

self.onmessage = (event: MessageEvent<AnalyzeMessage>) => {
  const { data } = event;

  try {
    const analysis =
      data.format === "spotify-audio-analysis"
        ? data.spotifyAnalysis
        : buildSyntheticSpotifyAnalysis(new Float32Array(data.samples ?? new ArrayBuffer(0)), data.sampleRate ?? 11_025);

    if (!analysis) {
      throw new Error("Loop analysis input was empty");
    }

    const result = {
      analysis: buildTrackLoopAnalysis(data.format, data.trackKey, data.durationSeconds, analysis, data.graphOptions),
      id: data.id,
      ok: true,
    } satisfies AnalyzeSuccessMessage;

    self.postMessage(result);
  } catch (error) {
    const result = {
      error: error instanceof Error ? error.message : "Loop analysis failed",
      id: data.id,
      ok: false,
    } satisfies AnalyzeFailureMessage;

    self.postMessage(result);
  }
};
