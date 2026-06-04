export const ANALYSIS_SAMPLE_RATE = 11_025;

export const downmixToMono = (buffer: AudioBuffer) => {
  if (buffer.numberOfChannels === 1) {
    return new Float32Array(buffer.getChannelData(0));
  }

  const mono = new Float32Array(buffer.length);

  for (let channelIndex = 0; channelIndex < buffer.numberOfChannels; channelIndex += 1) {
    const channel = buffer.getChannelData(channelIndex);

    for (let sampleIndex = 0; sampleIndex < buffer.length; sampleIndex += 1) {
      mono[sampleIndex] += channel[sampleIndex] / buffer.numberOfChannels;
    }
  }

  return mono;
};

export const decodeAudioBlobForLoopAnalysis = async (blob: Blob) => {
  // MDN notes that decodeAudioData() consumes complete file data and resamples
  // to the AudioContext sample rate, which lets us keep the analysis path light.
  // Source:
  // https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData
  const audioContext = new OfflineAudioContext(1, 1, ANALYSIS_SAMPLE_RATE);
  const bytes = await blob.arrayBuffer();
  const audioBuffer = await audioContext.decodeAudioData(bytes.slice(0));
  return {
    durationSeconds: audioBuffer.duration,
    sampleRate: audioBuffer.sampleRate,
    samples: downmixToMono(audioBuffer),
  };
};
