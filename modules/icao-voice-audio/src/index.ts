import { requireOptionalNativeModule } from 'expo-modules-core';
export const nativeVoiceAudio = requireOptionalNativeModule<{
  requestPermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): void;
  play(audio: string): Promise<void>;
  clearOutput(): Promise<void>;
  diagnostics?(): Promise<Record<string, unknown>>;
  addListener(event: 'onPcm' | 'onError', listener: (event: { audio?: string; code?: string }) => void): { remove(): void };
}>('IcaoVoiceAudio');
