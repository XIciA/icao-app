export type VoiceAudio = {
  prepare?: () => Promise<void>;
  start(onPcm: (audio: string) => void, onError?: (error: Error) => void): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): void;
  play(audio: string): Promise<void>;
  clearOutput(): Promise<void>;
};
