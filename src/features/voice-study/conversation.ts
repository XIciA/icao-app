export type VoiceMessage = { id: string; role: 'teacher' | 'you'; text: string };
/** Partial transcripts replace a turn; streamed teacher deltas append to that turn. */
export function updateConversation(messages: VoiceMessage[], id: string, role: VoiceMessage['role'], text: string, append = false): VoiceMessage[] {
  const index = messages.findIndex(message => message.id === id && message.role === role);
  const previous = index >= 0 ? messages[index] : undefined;
  const next = { id, role, text: append ? (previous?.text ?? '') + text : text };
  if (index < 0) return [...messages, next];
  return messages.map((message, position) => position === index ? next : message);
}
export function pcmLevel(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let squares = 0;
  for (let index = 0; index + 1 < bytes.length; index += 2) squares += (view.getInt16(index, true) / 32768) ** 2;
  return Math.min(1, Math.sqrt(squares / Math.max(1, Math.floor(bytes.length / 2))) * 6);
}
