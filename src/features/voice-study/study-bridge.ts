import type { RecordingAsset } from '@/features/question-bank/recording/types';
export type StudyVoiceAction = { action: 'finish_answer' | 'review' | 'next' | 'add_question' | 'free' | 'resume'; question?: string; category?: string; kind?: 'practice' | 'discussion' };
export type VoiceStudyBridge = {
  key: string; sessionId: string; context: string; audioUri?: string;
  /** Exam answers atomically advance their persisted position when saved. */
  advancesOnSave?: boolean;
  /** A tool may now register a question without another spoken user turn. */
  awaitingQuestion?: boolean;
  saveAnswer(asset: RecordingAsset, transcript: string, capturedAt?:string): Promise<void>;
  onTeacherReply?(text:string):Promise<void>;
  execute(action: StudyVoiceAction): Promise<string>;
};
let listener: ((bridge: VoiceStudyBridge | undefined) => void) | undefined;
export function onVoiceBridgeChange(value: typeof listener) { listener = value; }
let lastContext: string | undefined;
let current: VoiceStudyBridge | undefined;
export function bindVoiceStudyBridge(bridge: VoiceStudyBridge) { const changed = lastContext !== bridge.context; lastContext = bridge.context; current = bridge; if (changed) listener?.(bridge); return () => { if (current === bridge) current = undefined; }; }
export function getVoiceStudyBridge() { return current; }

export function deactivateVoiceStudyBridge(sessionId: string) {
  if (current?.sessionId !== sessionId) return false;
  current = undefined; lastContext = undefined; return true;
}
