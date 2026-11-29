import { requireOptionalNativeModule } from 'expo-modules-core';
export const nativeVoiceAudio = requireOptionalNativeModule<{
  requestPermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): void;
  play(audio: string): Promise<void>;
  playReference(uri: string, speed: number): Promise<void>;
  clearOutput(): Promise<void>;
  addListener(event: 'onPcm' | 'onError', listener: (event: { audio?: string }) => void): { remove(): void };
}>('IcaoVoiceAudio');
