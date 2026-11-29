export type VoiceAudio = {
  prepare?: () => Promise<void>;
  start(onPcm: (audio: string) => void): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): void;
  play(audio: string): Promise<void>;
  playReference(uri: string, speed: number): Promise<void>;
  clearOutput(): Promise<void>;
};
