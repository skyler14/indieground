let sharedAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

const createSharedAudio = () => {
  const audio = new Audio();
  audio.preload = "metadata";
  return audio;
};

export const getPlaybackAudio = () => {
  if (!sharedAudio) {
    sharedAudio = createSharedAudio();
  }

  return sharedAudio;
};

export const syncResolvedObjectUrl = (nextUrl: string | null) => {
  if (activeObjectUrl && activeObjectUrl !== nextUrl) {
    URL.revokeObjectURL(activeObjectUrl);
  }

  activeObjectUrl = nextUrl;
};

export const clearPlaybackObjectUrl = () => {
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
};
