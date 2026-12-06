export type VoiceAudio = {
  prepare?: () => Promise<void>;
  /**
   * Resolve any OS microphone prompt before a call owns the audio session. A
   * system prompt makes the app inactive; it must not happen mid-call.
   */
  requestCapturePermission?: () => Promise<void>;
  start(onPcm: (audio: string) => void, onError?: (error: Error) => void): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): void;
  play(audio: string): Promise<void>;
  clearOutput(): Promise<void>;
};
