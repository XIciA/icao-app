import Storage from '@/platform/storage';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';

export type StudyDisplayPreferences = { autoReveal: boolean; autoPlay: boolean; showTranslation: boolean };
export const DEFAULT_STUDY_DISPLAY_PREFERENCES: StudyDisplayPreferences = { autoReveal: false, autoPlay: true, showTranslation: true };
export function studyDisplayPreferenceOwner() {
  const owner = getNativeCommerceEnvironmentState();
  return owner.status === 'active' && owner.accountId
    ? `icao.study.display.v1.${owner.accountId}.${owner.environment}` : undefined;
}
export async function readStudyDisplayPreferences(owner = studyDisplayPreferenceOwner()): Promise<StudyDisplayPreferences> {
  if (!owner) return { ...DEFAULT_STUDY_DISPLAY_PREFERENCES };
  const raw = await Storage.getItem(owner);
  if (owner !== studyDisplayPreferenceOwner()) throw new Error('learning_owner_or_generation_changed');
  try {
    const value = raw ? JSON.parse(raw) : {};
    return { autoReveal: value.autoReveal === true, autoPlay: value.autoPlay !== false, showTranslation: value.showTranslation !== false };
  } catch { return { ...DEFAULT_STUDY_DISPLAY_PREFERENCES }; }
}
/** Device preferences, not a second learning-data sync owner. Writes keep call order. */
const writes = new Map<string, Promise<void>>();
export async function saveStudyDisplayPreferences(value: StudyDisplayPreferences, owner = studyDisplayPreferenceOwner()) {
  if (owner !== studyDisplayPreferenceOwner()) throw new Error('learning_owner_or_generation_changed');
  if (!owner) return;
  const task = (writes.get(owner) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    if (owner !== studyDisplayPreferenceOwner()) throw new Error('learning_owner_or_generation_changed');
    await Storage.setItem(owner, JSON.stringify(value));
  });
  writes.set(owner, task);
  try { await task; } finally { if (writes.get(owner) === task) writes.delete(owner); }
}
