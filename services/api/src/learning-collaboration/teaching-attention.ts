import type { TeachingItem, TeachingRole } from '@icao/contracts/learning-collaboration';
export type TeachingItemData = TeachingItem['data'] & {
  attention?: Partial<Record<TeachingRole, { version: number; readVersion: number }>>;
};
export function notifyTeachingRecipient(data: TeachingItemData, recipient: TeachingRole) {
  const previous = data.attention?.[recipient];
  data.attention = { ...data.attention, [recipient]: { version: (previous?.version ?? 0) + 1, readVersion: previous?.readVersion ?? 0 } };
}
export function teachingAttention(data: TeachingItemData, role: TeachingRole) {
  const state = data.attention?.[role];
  return { unread: Boolean(state && state.version > state.readVersion), unreadVersion: state?.version ?? 0 };
}
